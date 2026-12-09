import { useEffect, useMemo, useRef, useState } from "react";
import type { Game } from "../../types";
import type { FriendEntry, FriendProfileDetail } from "../../types/social";
import { ConsoleIcon } from "../ConsoleIcon";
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

function formatElapsed(startedAtIso?: string | null): string {
  if (!startedAtIso) return "00:00";
  const start = Date.parse(startedAtIso);
  if (Number.isNaN(start)) return "00:00";
  const diffSec = Math.max(0, Math.floor((Date.now() - start) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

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
  const [, setTick] = useState(0);

  const name = entry.profile.display_name || entry.profile.handle;
  const currentGame = entry.presence?.current_game ?? null;
  const status = currentGame
    ? "ingame"
    : entry.presence?.status === "online"
      ? "online"
      : entry.presence?.status === "away"
        ? "away"
        : "offline";

  useEffect(() => {
    const cached = profileCache.get(entry.profile.id);
    if (cached) {
      setDetail(cached);
      return;
    }
    let cancelled = false;
    fetchFriendProfile(entry.profile.id)
      .then((res) => {
        if (!cancelled && res.data) {
          profileCache.set(entry.profile.id, res.data);
          setDetail(res.data);
        }
      })
      .catch(() => {});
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

  useEffect(() => {
    if (!currentGame) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [currentGame]);

  const lastPlayed = detail?.recent_games?.[0] ?? null;

  const heroBannerUrl = useMemo(() => {
    if (currentGame) {
      const localHero = findLocalHeroByTitle(currentGame.title, localGames);
      if (localHero) return localHero;
    }
    if (lastPlayed) {
      const localHero = findLocalHeroByTitle(lastPlayed.title, localGames);
      if (localHero) return localHero;
      if (lastPlayed.cover_url) return lastPlayed.cover_url;
    }
    return null;
  }, [currentGame, lastPlayed, localGames]);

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
      className="bento-friend-popover"
      ref={cardRef}
      role="dialog"
      aria-label={`Perfil de ${name}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {/* Discord-style Hero Banner (uses current or last-played game art!) */}
      <div className="bento-fp-banner">
        {heroBannerUrl && (
          <>
            <img src={heroBannerUrl} alt="" className="bento-fp-banner-img" />
            <div className="bento-fp-banner-scrim" />
          </>
        )}
        <div className="bento-fp-banner-actions">
          <button
            type="button"
            className="bento-fp-icon-btn"
            onClick={() => {
              onViewProfile(entry.profile.id);
              onClose();
            }}
            title="Ver perfil completo"
            aria-label="Ver perfil completo"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          </button>
          <button
            type="button"
            className="bento-fp-icon-btn"
            onClick={() => {
              onOpenFullChat(entry.profile.id);
              onClose();
            }}
            title="Abrir chat completo"
            aria-label="Abrir chat completo"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </button>
        </div>
      </div>

      {/* Overlapping Avatar */}
      <div className="bento-fp-avatar-row">
        <div className={`bento-fp-avatar is-${status}`}>
          {entry.profile.avatar_url ? (
            <img src={entry.profile.avatar_url} alt={name} />
          ) : (
            <span>{name.slice(0, 2).toUpperCase()}</span>
          )}
          <span className={`bento-fp-status-dot is-${status}`} />
        </div>
      </div>

      {/* Identity & Bio */}
      <div className="bento-fp-body">
        <div className="bento-fp-identity">
          <h3 className="bento-fp-name">{name}</h3>
          <span className="bento-fp-handle">@{entry.profile.handle}</span>
        </div>

        {entry.profile.bio && <p className="bento-fp-bio">{entry.profile.bio}</p>}

        {/* Playing Now OR Last Played Game Card */}
        {currentGame ? (
          <div className="bento-fp-activity">
            <div className="bento-fp-activity-head">
              <span>Jugando ahora</span>
              <span className="bento-fp-activity-badge">{currentGame.platform}</span>
            </div>
            <div className="bento-fp-activity-body">
              <div className="bento-fp-activity-icon">
                <ConsoleIcon platform={currentGame.platform} size={24} />
              </div>
              <div className="bento-fp-activity-info">
                <strong>{currentGame.title}</strong>
                <span className="bento-fp-timer">
                  🎮 {formatElapsed(currentGame.started_at)}
                </span>
              </div>
            </div>
          </div>
        ) : lastPlayed ? (
          <div className="bento-fp-activity">
            <div className="bento-fp-activity-head">
              <span>Último juego jugado</span>
              <span className="bento-fp-activity-badge">{lastPlayed.platform}</span>
            </div>
            <div className="bento-fp-activity-body">
              <div className="bento-fp-activity-icon">
                {lastPlayed.cover_url ? (
                  <img src={lastPlayed.cover_url} alt={lastPlayed.title} className="bento-fp-activity-cover" />
                ) : (
                  <ConsoleIcon platform={lastPlayed.platform} size={22} />
                )}
              </div>
              <div className="bento-fp-activity-info">
                <strong>{lastPlayed.title}</strong>
                <span className="bento-fp-handle">
                  {status === "online" ? "En línea" : status === "away" ? "Ausente" : "Desconectado"}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="bento-fp-status-pill">
            <span className={`bento-fp-mini-dot is-${status}`} />
            {status === "online"
              ? "En línea en NewGame+"
              : status === "away"
                ? "Ausente"
                : "Desconectado"}
          </div>
        )}

        {/* Quick message input (Discord style) */}
        <form className="bento-fp-msg-form" onSubmit={handleSend}>
          <input
            type="text"
            className="bento-fp-msg-input"
            aria-label={`Enviar mensaje a ${name}`}
            placeholder={sentNotice ? "Mensaje enviado ✓" : `Enviar mensaje a @${name}`}
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            disabled={sending}
          />
          {msg.trim().length > 0 && (
            <button type="submit" className="bento-fp-msg-send" disabled={sending} aria-label="Enviar">
              ➤
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
