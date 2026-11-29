import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { Game } from "../../types";
import type { CloudProfile, LiveGamePresence, StatusMode } from "../../types/social";
import { getCoverUrl } from "../../lib/tauri";
import { PLATFORM_COLORS } from "../../lib/platforms";
import { ConsoleIcon } from "../ConsoleIcon";

export interface UserHoverCardSurfaceProps {
  displayName: string;
  subtitleTag?: string | null;
  avatarUrl: string | null;
  bio?: string | null;
  statusMode: StatusMode | "offline";
  statusLabel: string;
  heroSrc: string | null;
  fallbackHeroSrc?: string | null;
  gameTitle: string | null;
  gamePlatform: string | null;
  isPlayingNow?: boolean;
  playTimeSecs?: number | null;
  unlockedAchievementsCount?: number | null;
  emptyGameLabel?: string;
  caretTopPx?: number;
}

interface ProfileHoverCardProps {
  profile: CloudProfile;
  effectiveStatusMode: StatusMode;
  statusLabel: string;
  lastPlayedGame: Game | null;
  activeGame: LiveGamePresence | null;
  totalUnlockedAchievements: number;
  onAvatarClick: () => void;
}

function formatPlayTime(secs?: number | null): string | null {
  if (!secs || secs < 60) return null;
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${mins}m`;
}

export function supportsInterestFor(): boolean {
  return (
    typeof HTMLButtonElement !== "undefined" &&
    "interestForElement" in HTMLButtonElement.prototype
  );
}

export function supportsPopoverApi(): boolean {
  return (
    typeof HTMLElement !== "undefined" &&
    Object.prototype.hasOwnProperty.call(HTMLElement.prototype, "popover")
  );
}

function supportsAnchorPositionArea(): boolean {
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("position-area: inline-start")
  );
}

export function UserHoverCardSurface({
  displayName,
  subtitleTag,
  avatarUrl,
  bio,
  statusMode,
  statusLabel,
  heroSrc,
  fallbackHeroSrc = null,
  gameTitle,
  gamePlatform,
  isPlayingNow = false,
  playTimeSecs,
  unlockedAchievementsCount = null,
  emptyGameLabel = "Sin partidas recientes aún",
  caretTopPx,
}: UserHoverCardSurfaceProps) {
  const [resolvedHero, setResolvedHero] = useState<string | null>(heroSrc || fallbackHeroSrc);

  useEffect(() => {
    setResolvedHero(heroSrc || fallbackHeroSrc);
  }, [heroSrc, fallbackHeroSrc]);

  const playTimeLabel = !isPlayingNow ? formatPlayTime(playTimeSecs) : null;
  const platColor = gamePlatform
    ? PLATFORM_COLORS[gamePlatform] || "var(--accent, #f59e0b)"
    : "var(--accent, #f59e0b)";

  const shellStyle =
    caretTopPx !== undefined
      ? ({ "--hovercard-caret-top": `${caretTopPx}px` } as CSSProperties)
      : undefined;

  return (
    <div className="social-hovercard-shell" style={shellStyle}>
      <div className="social-hovercard-surface">
        {/* Top Hero Artwork from last played game */}
        <div className="social-hovercard-hero">
          {resolvedHero ? (
            <img
              src={resolvedHero}
              alt={gameTitle ? `Arte de ${gameTitle}` : ""}
              className="social-hovercard-hero-img"
              decoding="async"
              onError={() => {
                if (resolvedHero !== fallbackHeroSrc && fallbackHeroSrc) {
                  setResolvedHero(fallbackHeroSrc);
                } else {
                  setResolvedHero(null);
                }
              }}
            />
          ) : (
            <div className="social-hovercard-hero-fallback" aria-hidden="true" />
          )}
          <div className="social-hovercard-hero-fade" aria-hidden="true" />
        </div>

        {/* Main Identity & Last Played Game */}
        <div className="social-hovercard-body">
          <div className="social-hovercard-avatar-col">
            <div className="social-hovercard-avatar-frame">
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="social-hovercard-avatar-img" />
              ) : (
                <div className="social-hovercard-avatar-fallback">
                  {displayName.charAt(0).toUpperCase()}
                </div>
              )}
              {typeof unlockedAchievementsCount === "number" ? (
                <span
                  className="social-hovercard-ach-pill"
                  title={`${unlockedAchievementsCount} logros desbloqueados`}
                >
                  {unlockedAchievementsCount}
                </span>
              ) : (
                <span className="social-hovercard-avatar-gem" aria-hidden="true" />
              )}
            </div>
          </div>

          <div className="social-hovercard-info">
            <div className="social-hovercard-name">{displayName}</div>
            {subtitleTag && <div className="social-hovercard-tag">{subtitleTag}</div>}

            {bio && <p className="social-hovercard-bio">{bio}</p>}

            <div className="social-hovercard-divider" />

            {gameTitle ? (
              <div className="social-hovercard-game">
                <span className={`social-hovercard-game-label ${isPlayingNow ? "playing" : ""}`}>
                  {isPlayingNow ? "Jugando ahora" : "Último juego jugado"}
                </span>
                <div className="social-hovercard-game-title" title={gameTitle}>
                  {gameTitle}
                </div>
                <div className="social-hovercard-game-meta">
                  {gamePlatform && (
                    <span
                      className="social-hovercard-platform-chip"
                      style={{ borderColor: platColor, color: platColor }}
                    >
                      <ConsoleIcon platform={gamePlatform} size={11} />
                      <span>{gamePlatform}</span>
                    </span>
                  )}
                  {playTimeLabel && (
                    <span className="social-hovercard-playtime">{playTimeLabel} jugados</span>
                  )}
                </div>
              </div>
            ) : (
              <div className="social-hovercard-game-empty">{emptyGameLabel}</div>
            )}
          </div>
        </div>

        {/* Bottom Status Bar */}
        <div className="social-hovercard-footer">
          <span className={`social-hovercard-status ${statusMode}`}>
            <span className="social-hovercard-status-dot" aria-hidden="true" />
            <span>{statusLabel}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

export default function ProfileHoverCard({
  profile,
  effectiveStatusMode,
  statusLabel,
  lastPlayedGame,
  activeGame,
  totalUnlockedAchievements,
  onAvatarClick,
}: ProfileHoverCardProps) {
  const reactId = useId().replace(/:/g, "");
  const hovercardId = `social-profile-hovercard-${reactId}`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [fallbackCoords, setFallbackCoords] = useState<{ top: number; right: number } | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const updateFallbackPosition = useCallback(() => {
    if (supportsAnchorPositionArea()) return;
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const top = Math.max(12, Math.min(rect.top - 10, window.innerHeight - 310));
    const right = Math.max(12, window.innerWidth - rect.left + 22);
    setFallbackCoords({ top, right });
  }, []);

  const showCard = useCallback(() => {
    updateFallbackPosition();
    const el = popoverRef.current;
    if (!el) return;
    if (supportsPopoverApi()) {
      try {
        if (!el.matches(":popover-open")) {
          el.showPopover();
        }
      } catch {
        setFallbackOpen(true);
      }
    } else {
      setFallbackOpen(true);
    }
  }, [updateFallbackPosition]);

  const hideCard = useCallback(() => {
    const el = popoverRef.current;
    if (el && supportsPopoverApi()) {
      try {
        if (el.matches(":popover-open")) {
          el.hidePopover();
        }
      } catch {
        // ignore if already hidden
      }
    }
    setFallbackOpen(false);
  }, []);

  const scheduleOpen = useCallback(() => {
    if (supportsInterestFor()) {
      updateFallbackPosition();
      return;
    }
    clearTimers();
    openTimerRef.current = setTimeout(() => {
      showCard();
    }, 150);
  }, [clearTimers, showCard, updateFallbackPosition]);

  const scheduleClose = useCallback(() => {
    if (supportsInterestFor()) return;
    clearTimers();
    closeTimerRef.current = setTimeout(() => {
      hideCard();
    }, 130);
  }, [clearTimers, hideCard]);

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  useEffect(() => {
    if (!fallbackOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        clearTimers();
        hideCard();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fallbackOpen, clearTimers, hideCard]);

  const heroSrc = lastPlayedGame
    ? getCoverUrl(lastPlayedGame.hero_path || lastPlayedGame.cover_path)
    : null;
  const gameTitle = activeGame?.title || lastPlayedGame?.display_name || lastPlayedGame?.name || null;
  const gamePlatform = activeGame?.platform || lastPlayedGame?.platform || null;

  const popoverStyle: CSSProperties | undefined = fallbackCoords
    ? {
        position: "fixed",
        top: `${fallbackCoords.top}px`,
        right: `${fallbackCoords.right}px`,
        left: "auto",
        bottom: "auto",
        margin: 0,
      }
    : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="social-lol-avatar-ring"
        aria-label={`Cuenta y Privacidad de ${profile.display_name}`}
        aria-describedby={hovercardId}
        {...({ interestfor: hovercardId } as Record<string, string>)}
        onClick={() => {
          clearTimers();
          hideCard();
          onAvatarClick();
        }}
        onPointerEnter={scheduleOpen}
        onPointerLeave={scheduleClose}
        onFocus={scheduleOpen}
        onBlur={scheduleClose}
      >
        {profile.avatar_url ? (
          <img src={profile.avatar_url} alt="" />
        ) : (
          <div className="social-avatar-fallback">
            {profile.display_name.charAt(0).toUpperCase()}
          </div>
        )}
        <span
          className="social-lol-badge-pill"
          title={`${totalUnlockedAchievements} logros desbloqueados`}
        >
          {totalUnlockedAchievements}
        </span>
      </button>

      <div
        ref={popoverRef}
        id={hovercardId}
        role="tooltip"
        className={`social-profile-hovercard${fallbackOpen ? " :popover-open" : ""}`}
        style={popoverStyle}
        {...({ popover: "hint" } as Record<string, string>)}
        onPointerEnter={cancelClose}
        onPointerLeave={scheduleClose}
      >
        <UserHoverCardSurface
          displayName={profile.display_name}
          subtitleTag={profile.friend_code ? `#${profile.friend_code}` : `@${profile.handle}`}
          avatarUrl={profile.avatar_url}
          bio={profile.bio}
          statusMode={effectiveStatusMode}
          statusLabel={statusLabel}
          heroSrc={heroSrc}
          gameTitle={gameTitle}
          gamePlatform={gamePlatform}
          isPlayingNow={Boolean(activeGame)}
          playTimeSecs={lastPlayedGame?.play_time_secs}
          unlockedAchievementsCount={totalUnlockedAchievements}
        />
      </div>
    </>
  );
}
