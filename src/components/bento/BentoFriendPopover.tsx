import { useEffect, useMemo, useRef, useState } from "react";
import type { Game } from "../../types";
import type { FriendEntry, FriendProfileDetail } from "../../types/social";
import { UserHoverCardSurface } from "../social/ProfileHoverCard";
import { MessageCircleIcon, SendIcon, UserIcon } from "../icons";
import { getGameImageUrl, getGameTitle } from "./bentoUtils";

interface BentoFriendPopoverProps {
  entry: FriendEntry;
  localGames: Game[];
  fetchFriendProfile: (userId: string) => Promise<{ data: FriendProfileDetail | null; error: string | null }>;
  onClose: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onSendMessage: (friendId: string, body: string) => Promise<string | null>;
  onOpenFullChat: (friendId: string) => void;
  onViewProfile: (friendId: string) => void;
}

const profileCache = new Map<string, FriendProfileDetail>();

function findLocalHeroByTitle(title: string | null | undefined, localGames: Game[]): string | null {
  if (!title) return null;
  const norm = title.trim().toLowerCase();
  const match = localGames.find(
    (g) => getGameTitle(g).toLowerCase() === norm || g.name.toLowerCase() === norm
  );
  return match ? getGameImageUrl(match, true) : null;
}

export default function BentoFriendPopover({
  entry,
  localGames,
  fetchFriendProfile,
  onClose,
  onMouseEnter,
  onMouseLeave,
  onSendMessage,
  onOpenFullChat,
  onViewProfile,
}: BentoFriendPopoverProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  const [sentNotice, setSentNotice] = useState(false);
  const [detail, setDetail] = useState<FriendProfileDetail | null>(
    () => profileCache.get(entry.profile.id) ?? null
  );
  const [loadingDetail, setLoadingDetail] = useState(!profileCache.has(entry.profile.id));

  const name = entry.profile.display_name || entry.profile.handle;
  const currentGame = entry.presence?.current_game ?? null;
  const statusMode = entry.presence ? entry.presence.status : "offline";
  const statusLabel = currentGame
    ? "Jugando ahora"
    : statusMode === "online"
      ? "En línea"
      : statusMode === "away"
        ? "Ausente"
        : "Desconectado";

  useEffect(() => {
    const cached = profileCache.get(entry.profile.id);
    if (cached) {
      setDetail(cached);
      setLoadingDetail(false);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    fetchFriendProfile(entry.profile.id)
      .then((res) => {
        if (!cancelled) {
          if (res.data) {
            profileCache.set(entry.profile.id, res.data);
            setDetail(res.data);
          }
          setLoadingDetail(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [entry.profile.id, fetchFriendProfile]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onOutside = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (cardRef.current && t && !cardRef.current.contains(t)) {
        const el = t as HTMLElement;
        if (!el.closest?.(".bento-right-rail")) {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onOutside);
    };
  }, [onClose]);

  const recentGame = detail?.recent_games?.[0] ?? null;
  const fallbackLibGame = detail?.library?.[0] ?? null;
  const activeOrRecentTitle =
    currentGame?.title || recentGame?.title || fallbackLibGame?.title || null;
  const activeOrRecentPlatform =
    currentGame?.platform || recentGame?.platform || fallbackLibGame?.platform || null;
  const playTimeSecs = !currentGame
    ? (recentGame?.play_time_secs ?? fallbackLibGame?.play_time_secs ?? null)
    : null;

  const heroSrc = useMemo(() => {
    const localHero = findLocalHeroByTitle(activeOrRecentTitle, localGames);
    if (localHero) return localHero;
    return recentGame?.cover_url || fallbackLibGame?.cover_url || null;
  }, [activeOrRecentTitle, recentGame, fallbackLibGame, localGames]);

  const unlockedAchievementsCount = useMemo(() => {
    if (!detail?.achievements) return null;
    return detail.achievements.reduce((sum, a) => sum + Math.max(0, a.unlocked || 0), 0);
  }, [detail]);

  const emptyGameLabel = loadingDetail
    ? "Cargando actividad..."
    : detail && !detail.privacy.recent_visible
      ? "Actividad reciente privada"
      : "Sin partidas recientes aún";

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = msg.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      const err = await onSendMessage(entry.profile.id, trimmed);
      if (!err) {
        setMsg("");
        setSentNotice(true);
        window.setTimeout(() => setSentNotice(false), 2000);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="bento-friend-popover bento-friend-popover--unified"
      ref={cardRef}
      role="dialog"
      aria-label={`Perfil de ${name}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="bento-fp-quick-actions">
        <button
          type="button"
          className="bento-fp-action-btn"
          title="Ver perfil completo"
          aria-label="Ver perfil completo"
          onClick={() => {
            onClose();
            onViewProfile(entry.profile.id);
          }}
        >
          <UserIcon size={15} />
        </button>
        <button
          type="button"
          className="bento-fp-action-btn"
          title="Abrir chat completo"
          aria-label="Abrir chat completo"
          onClick={() => {
            onClose();
            onOpenFullChat(entry.profile.id);
          }}
        >
          <MessageCircleIcon size={15} />
        </button>
      </div>

      <UserHoverCardSurface
        displayName={name}
        subtitleTag={`@${entry.profile.handle}`}
        avatarUrl={entry.profile.avatar_url}
        bio={entry.profile.bio}
        statusMode={statusMode}
        statusLabel={statusLabel}
        heroSrc={heroSrc}
        fallbackHeroSrc={recentGame?.cover_url || fallbackLibGame?.cover_url || null}
        gameTitle={activeOrRecentTitle}
        gamePlatform={activeOrRecentPlatform}
        isPlayingNow={Boolean(currentGame)}
        playTimeSecs={playTimeSecs}
        unlockedAchievementsCount={unlockedAchievementsCount}
        emptyGameLabel={emptyGameLabel}
      />

      <form className="bento-fp-msg-form bento-fp-msg-form--docked" onSubmit={handleSend}>
        <input
          type="text"
          className="bento-fp-msg-input"
          aria-label={`Enviar mensaje a ${name}`}
          placeholder={sentNotice ? "Mensaje enviado" : `Enviar mensaje a @${name}`}
          value={msg}
          onChange={(e) => setMsg(e.target.value)}
          disabled={sending}
        />
        {msg.trim().length > 0 && (
          <button type="submit" className="bento-fp-msg-send" disabled={sending} aria-label="Enviar">
            <SendIcon size={14} />
          </button>
        )}
      </form>
    </div>
  );
}
