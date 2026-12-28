import { useTranslation } from "react-i18next";
import type { Game, GameMetadata } from "../../types";
import { getPlatformDisplayName, getPlatformLogo } from "../../lib/platforms";
import { isSwitchGame } from "../../lib/edenRooms";
import { ConsoleIcon } from "../ConsoleIcon";
import { TagIcon } from "../icons";

interface WheelMetadataCardProps {
  activeGame: Game;
  metadata: GameMetadata | null;
  globalBg: string | null;
  formattedPlaytime: string;
  activeBrandColor?: string;
  onPlayGame: () => void;
  onToggleFavorite: () => void;
  onNetplay?: () => void;
  onRemoteCoop?: () => void;
  onOpenEditMenu?: () => void;
  saveSlotsCount?: number;
  onOpenSaveSlots?: () => void;
}

export function WheelMetadataCard({
  activeGame,
  metadata,
  globalBg,
  formattedPlaytime,
  activeBrandColor,
  onPlayGame,
  onToggleFavorite,
  onNetplay,
  onRemoteCoop,
  onOpenEditMenu,
  saveSlotsCount = 0,
  onOpenSaveSlots,
}: WheelMetadataCardProps) {
  const { t } = useTranslation();
  const platformLogo = getPlatformLogo(activeGame.platform);
  const platformName = getPlatformDisplayName(activeGame.platform);

  return (
    <div className="osu-top-col-hero">
      {/* Hero Banner with Console Logo at top-left */}
      <div className="osu-hero-banner-wrap">
        {globalBg && (
          <div
            className="osu-hero-banner-img"
            style={{ backgroundImage: `url(${globalBg})` }}
          />
        )}
        <div className="osu-hero-banner-gradient" />

        {/* Console Logo overlaid at top-left of Hero */}
        <div className="osu-hero-console-logo" title={platformName}>
          {platformLogo ? (
            <img
              src={platformLogo}
              alt={platformName}
              className="osu-hero-console-logo-img"
              decoding="async"
            />
          ) : (
            <span
              className="osu-hero-console-logo-fallback"
              style={activeBrandColor ? { color: activeBrandColor } : undefined}
            >
              <ConsoleIcon platform={activeGame.platform} size={18} />
              <span>{activeGame.platform}</span>
            </span>
          )}
        </div>

        {/* Fallback title if game has no hero image */}
        {!activeGame.hero_path && (
          <div className="osu-banner-text-box">
            <h2 className="osu-banner-title">
              {activeGame.display_name || metadata?.display_name || activeGame.name}
            </h2>
          </div>
        )}

        {/* Metadata Chips overlaid at bottom of Hero */}
        <div className="osu-meta-tags-row osu-meta-tags-overlay">
          {(metadata?.release_year || activeGame.release_year) && (
            <span className="osu-meta-pill year">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect width="18" height="18" x="3" y="4" rx="2" ry="2"/>
                <line x1="16" x2="16" y1="2" y2="6"/>
                <line x1="8" x2="8" y1="2" y2="6"/>
                <line x1="3" x2="21" y1="10" y2="10"/>
              </svg>
              <span>{metadata?.release_year || activeGame.release_year}</span>
            </span>
          )}

          {(metadata?.genre || activeGame.genre) && (
            <span className="osu-meta-pill genre">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
              </svg>
              <span>{metadata?.genre || activeGame.genre}</span>
            </span>
          )}

          {(metadata?.developer || activeGame.developer) && (
            <span className="osu-meta-pill dev">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="16 18 22 12 16 6"/>
                <polyline points="8 6 2 12 8 18"/>
              </svg>
              <span>{metadata?.developer || activeGame.developer}</span>
            </span>
          )}

          {metadata?.publisher && metadata.publisher !== (metadata?.developer || activeGame.developer) && (
            <span className="osu-meta-pill pub">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect width="16" height="20" x="4" y="2" rx="2" ry="2"/>
                <path d="M9 22v-4h6v4"/>
                <path d="M8 6h.01"/>
                <path d="M16 6h.01"/>
              </svg>
              <span>{metadata.publisher}</span>
            </span>
          )}

          {metadata?.region && (
            <span className="osu-meta-pill region">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="2" x2="22" y1="12" y2="12"/>
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
              </svg>
              <span>{metadata.region}</span>
            </span>
          )}

          {metadata?.franchise && (
            <span className="osu-meta-pill franchise">
              <TagIcon size={12} />
              <span>{metadata.franchise}</span>
            </span>
          )}

          <span className="osu-meta-pill time">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            <span>{formattedPlaytime}</span>
          </span>
        </div>
      </div>

      {/* Play, Netplay, Favorite & Edit Actions */}
      <div className="osu-showcase-actions">
        <button
          type="button"
          className="osu-btn-play-large"
          onClick={onPlayGame}
          title={t("arcade.playShortcut", "[ Enter / Botón A ]")}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <polygon points="5 3 19 12 5 21 5 3" />
          </svg>
          <span>{t("hero.playNow", "JUGAR AHORA").toUpperCase()}</span>
        </button>

        {onOpenSaveSlots && saveSlotsCount > 0 && (
          <button
            type="button"
            className="osu-btn-load-save"
            onClick={onOpenSaveSlots}
            title={t("arcade.loadSaveTooltip", "Cargar partida guardada")}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
              <polyline points="17 21 17 13 7 13 7 21" />
              <polyline points="7 3 7 8 15 8" />
            </svg>
            <span>{t("arcade.loadSave", "Cargar")}</span>
            <span className="osu-save-count-pill">{saveSlotsCount}</span>
          </button>
        )}

        {onNetplay && (() => {
          const isSwitch = isSwitchGame(activeGame);
          return (
            <button
              type="button"
              className="osu-btn-netplay"
              onClick={onNetplay}
              title={isSwitch ? "Salas Switch (Eden LAN / Online)" : t("netplay.title", "Netplay Multijugador")}
            >
              {isSwitch ? (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="2" y1="12" x2="22" y2="12" />
                  <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                </svg>
              ) : (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              )}
              <span>{isSwitch ? "SALAS LAN" : "NETPLAY"}</span>
            </button>
          );
        })()}

        {onRemoteCoop && !onNetplay && (
          <button
            type="button"
            className="osu-btn-netplay"
            onClick={onRemoteCoop}
            title="Co-op Remoto P2P (comparte pantalla + mando virtual Jugador 2)"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
              <line x1="8" y1="21" x2="16" y2="21" />
              <line x1="12" y1="17" x2="12" y2="21" />
            </svg>
            <span>CO-OP REMOTO</span>
          </button>
        )}

        <button
          type="button"
          className={`osu-btn-favorite ${activeGame.favorite ? "active" : ""}`}
          onClick={onToggleFavorite}
          title={t("arcade.favoriteTooltip", "Alternar favorito (Tecla F / Botón Y)")}
          aria-label={t("arcade.favoriteTooltip", "Alternar favorito")}
        >
          {activeGame.favorite ? (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
            </svg>
          ) : (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
            </svg>
          )}
        </button>

        {onOpenEditMenu && (
          <button
            type="button"
            className="osu-btn-edit-action"
            onClick={onOpenEditMenu}
            title="Opciones de edición del juego (Tecla E)"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
            </svg>
            <span>{t("common.edit", "Editar")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
