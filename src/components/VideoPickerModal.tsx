import { useState, useEffect, useCallback } from "react";
import type { Game } from "../types";
import {
  getScreenscraperConfig,
  searchScreenscraperVideos,
  downloadScreenscraperVideoById,
  onScrapeVideoProgress,
  type SsVideoCandidate,
} from "../lib/tauri";
import "./GameDetailModal.css";
import "./VideoPickerModal.css";

interface Props {
  game: Game;
  isOpen: boolean;
  onClose: () => void;
  onVideoSelected: (videoPath: string | null, logoPath?: string | null) => void;
}

const SEARCH_PLATFORMS: { value: string; label: string }[] = [
  { value: "ALL", label: "Todas las consolas" },
  { value: "PS3", label: "PlayStation 3" },
  { value: "PS2", label: "PlayStation 2" },
  { value: "PS1", label: "PlayStation (PS1)" },
  { value: "PSP", label: "PSP" },
  { value: "PSVITA", label: "PS Vita" },
  { value: "XBOX360", label: "Xbox 360" },
  { value: "XBOX", label: "Xbox" },
  { value: "SWITCH", label: "Nintendo Switch" },
  { value: "WII", label: "Nintendo Wii" },
  { value: "GAMECUBE", label: "GameCube" },
  { value: "3DS", label: "Nintendo 3DS" },
  { value: "NDS", label: "Nintendo DS" },
  { value: "N64", label: "Nintendo 64" },
  { value: "SNES", label: "Super Nintendo" },
  { value: "NES", label: "NES" },
  { value: "GBA", label: "Game Boy Advance" },
  { value: "MEGA_DRIVE", label: "Mega Drive / Genesis" },
  { value: "DREAMCAST", label: "Dreamcast" },
  { value: "MAME", label: "Arcade / MAME" },
  { value: "NEOGEO", label: "Neo Geo" },
  { value: "PC", label: "PC" },
];

function getInitialPlatformFilter(platform: string): string {
  const upper = (platform || "").toUpperCase();
  // Plataformas sin catálogo directo en ScreenScraper (ej. PS4) arrancan buscando en todas
  if (SEARCH_PLATFORMS.some((p) => p.value === upper)) {
    return upper;
  }
  return "ALL";
}

export default function VideoPickerModal({
  game,
  isOpen,
  onClose,
  onVideoSelected,
}: Props) {
  const [query, setQuery] = useState("");
  const [platformFilter, setPlatformFilter] = useState("ALL");
  const [candidates, setCandidates] = useState<SsVideoCandidate[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadPct, setDownloadPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [hasCreds, setHasCreds] = useState(true);

  const runSearch = useCallback(async (searchQuery: string, plat: string) => {
    if (!searchQuery.trim()) return;
    setLoading(true);
    setHasSearched(true);
    setError(null);
    try {
      const results = await searchScreenscraperVideos(searchQuery.trim(), plat);
      setCandidates(results);
      if (results.length === 0) {
        setError(
          plat !== "ALL"
            ? "No se encontraron resultados en esa consola. Prueba cambiando a 'Todas las consolas'."
            : "No se encontraron juegos en ScreenScraper con ese nombre."
        );
      }
    } catch (e) {
      const msg = typeof e === "string" ? e : e instanceof Error ? e.message : "Error buscando en ScreenScraper";
      setError(msg);
      setCandidates([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const defaultQuery = game.display_name || game.name;
    const defaultPlat = getInitialPlatformFilter(game.platform);
    setQuery(defaultQuery);
    setPlatformFilter(defaultPlat);
    setCandidates([]);
    setHasSearched(false);
    setError(null);
    setDownloadingId(null);
    setDownloadPct(0);

    getScreenscraperConfig()
      .then((cfg) => {
        if (!cfg.has_dev_credentials) {
          setHasCreds(false);
          setError("Configura tus credenciales de ScreenScraper en Configuración > Integraciones.");
        } else {
          setHasCreds(true);
        }
      })
      .catch(() => {
        setHasCreds(false);
        setError("Configura tus credenciales de ScreenScraper en Configuración > Integraciones.");
      });
  }, [isOpen, game]);

  useEffect(() => {
    if (!isOpen) return;
    let unlisten: (() => void) | undefined;
    onScrapeVideoProgress((payload) => {
      if (payload.game_id === game.id) {
        setDownloadPct(payload.percent);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [isOpen, game.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !downloadingId) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, downloadingId, onClose]);

  async function handleSelectCandidate(cand: SsVideoCandidate) {
    if (downloadingId) return;
    setDownloadingId(cand.id);
    setDownloadPct(5);
    setError(null);
    try {
      const res = await downloadScreenscraperVideoById(
        game.id,
        game.rom_path,
        cand.id,
        !game.logo_path
      );
      if (res.success && res.video_path) {
        onVideoSelected(res.video_path, res.logo_path);
        onClose();
      } else {
        setError(res.message || "Esta versión no tiene video disponible.");
      }
    } catch (e) {
      const msg = typeof e === "string" ? e : e instanceof Error ? e.message : "Error al descargar video";
      setError(msg);
    } finally {
      setDownloadingId(null);
    }
  }

  if (!isOpen) return null;

  return (
    <div className="hero-picker-overlay" onClick={() => !downloadingId && onClose()}>
      <div
        className="hero-picker-modal video-picker-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="hero-picker-header">
          <div className="hero-picker-header-text">
            <h3>Descargar Gameplay (ScreenScraper)</h3>
            <p>
              Elige la versión o consola de donde descargar el video (ej. PS3 o PS2 para un juego de PS4).
            </p>
          </div>
          <button
            type="button"
            className="hero-picker-close"
            onClick={onClose}
            disabled={Boolean(downloadingId)}
            title="Cerrar"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {hasCreds ? (
          <>
            <form
              className="hero-picker-search"
              onSubmit={(e) => {
                e.preventDefault();
                runSearch(query, platformFilter);
              }}
            >
              <input
                type="text"
                className="hero-picker-input"
                placeholder="Buscar juego en ScreenScraper..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={Boolean(downloadingId)}
              />
              <select
                className="video-picker-select"
                value={platformFilter}
                onChange={(e) => setPlatformFilter(e.target.value)}
                disabled={loading || Boolean(downloadingId)}
                aria-label="Filtrar por consola"
              >
                {SEARCH_PLATFORMS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="hero-picker-btn-search"
                disabled={loading || Boolean(downloadingId)}
              >
                {loading ? "Buscando..." : "Buscar"}
              </button>
            </form>

            {error && <p className="hero-picker-error">{error}</p>}

            {loading ? (
              <div className="hero-picker-loading">
                <div className="hero-spinner" />
                <span>Buscando versiones en ScreenScraper...</span>
              </div>
            ) : !hasSearched ? (
              <div className="video-picker-empty">
                <p>Ajusta el nombre o elige la consola y presiona <strong>Buscar</strong>.</p>
              </div>
            ) : (
              <div className="video-picker-list">
                {candidates.map((cand) => {
                  const isThisDownloading = downloadingId === cand.id;
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      className={`video-picker-row ${cand.has_video ? "" : "is-muted"}`}
                      onClick={() => handleSelectCandidate(cand)}
                      disabled={Boolean(downloadingId)}
                    >
                      <div className="video-picker-row-info">
                        <span className="video-picker-row-title">{cand.title}</span>
                        <div className="video-picker-row-meta">
                          <span className="video-picker-system-badge">{cand.system_name}</span>
                          {cand.has_video && (
                            <span className="video-picker-ready-badge">Video disponible</span>
                          )}
                        </div>
                      </div>
                      <span className="video-picker-action">
                        {isThisDownloading
                          ? `Descargando ${downloadPct}%`
                          : cand.has_video
                            ? "Descargar"
                            : "Comprobar"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <div className="video-picker-empty">
            <p className="hero-picker-error">{error}</p>
          </div>
        )}
      </div>
    </div>
  );
}
