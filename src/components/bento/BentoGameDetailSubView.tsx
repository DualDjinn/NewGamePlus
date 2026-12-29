import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import type { Game, GameAchievementProgress, GameDetailsPayload, PlaySession } from "../../types";
import {
  fetchGameDetails,
  getGameAchievements,
  getPlaySessions,
  getRACredentials,
  installEdenNspFiles,
  refreshGameAchievements,
  saveUserReview,
  type NspInstallProgress,
} from "../../lib/tauri";
import { getFranchiseGames } from "../../lib/franchises";
import {
  getGameAssetUrl,
  getGameFallbackImageUrl,
  resolveSharedGameVideoUrl,
  useAssetVersion,
} from "../../lib/gameAssets";
import { useGameEditor } from "../../context/GameEditorContext";
import { isSwitchGame as checkIsSwitchGame } from "../../lib/edenRooms";
import AchievementList from "../AchievementList";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  EditIcon,
  FilmIcon,
  GearIcon,
  HeartIcon,
  ImageIcon,
  RefreshIcon,
  SaveIcon,
  SearchIcon,
  SparklesIcon,
  ThumbDownIcon,
  ThumbUpIcon,
  VolumeIcon,
  VolumeOffIcon,
} from "../icons";
import NetplayModal from "../NetplayModal";
import RemoteCoopModal from "../RemoteCoopModal";
import {
  formatPlatformName,
  formatPlayTimeHours,
  formatRelativeDay,
  gameDedupeKey,
  getBentoMultiplayerInfo,
  getGameImageUrl,
  getGameTitle,
  localizeGenre,
} from "./bentoUtils";

interface BentoGameDetailSubViewProps {
  game: Game;
  allGames: Game[];
  onBack: () => void;
  onPlay: (game: Game) => void;
  onSelectGame: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
  onOpenClassicModal: (game: Game) => void;
  onOpenEdenRooms?: (game: Game) => void;
}

export default function BentoGameDetailSubView({
  game,
  allGames,
  onBack,
  onPlay,
  onSelectGame,
  onToggleFavorite,
  onOpenClassicModal,
  onOpenEdenRooms,
}: BentoGameDetailSubViewProps) {
  const [details, setDetails] = useState<GameDetailsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingDetails, setRefreshingDetails] = useState(false);
  const [reviewText, setReviewText] = useState("");
  const [recommended, setRecommended] = useState(true);
  const [savingReview, setSavingReview] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [nspStatus, setNspStatus] = useState<{ kind: "update" | "dlc"; text: string } | null>(null);
  const [installingNspKind, setInstallingNspKind] = useState<"update" | "dlc" | null>(null);
  const installingNspKindRef = useRef<"update" | "dlc" | null>(null);
  const [showNetplay, setShowNetplay] = useState(false);
  const [showRemoteCoop, setShowRemoteCoop] = useState(false);
  const multiplayerInfo = useMemo(
    () => getBentoMultiplayerInfo(game, details?.players),
    [game, details?.players]
  );

  useEffect(() => {
    setShowNetplay(false);
    setShowRemoteCoop(false);
  }, [game.id]);

  const { openFixMatch, openHeroPicker, openLogoPicker, openVideoPicker } = useGameEditor();
  const assetVersion = useAssetVersion(game.id);

  // Gameplay video state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoChecked, setVideoChecked] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);

  // Compact options dropdown state
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsMenuRef = useRef<HTMLDivElement | null>(null);

  // RetroAchievements
  const [achievements, setAchievements] = useState<GameAchievementProgress | null>(null);
  const [achLoading, setAchLoading] = useState(false);

  // Personal sessions for this game
  const [gameSessions, setGameSessions] = useState<PlaySession[]>([]);

  const isSwitchGame = checkIsSwitchGame(game);

  useEffect(() => {
    if (!isSwitchGame) return;
    let unlisten: (() => void) | undefined;
    listen<NspInstallProgress>("eden-nsp-install-progress", (e) => {
      const activeKind = installingNspKindRef.current;
      if (!activeKind) return;
      if (e.payload.stage === "done") {
        setNspStatus(null);
      } else {
        setNspStatus({ kind: activeKind, text: `Instalando ${e.payload.percent}%...` });
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [isSwitchGame]);

  useEffect(() => {
    if (!optionsOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (optionsMenuRef.current && !optionsMenuRef.current.contains(e.target as Node)) {
        setOptionsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOptionsOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [optionsOpen]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSavedNotice(false);
    setOptionsOpen(false);
    setVideoUrl(null);
    setVideoChecked(false);
    setVideoMuted(true);
    setAchievements(null);
    setGameSessions([]);

    fetchGameDetails(game.id)
      .then((res) => {
        if (!cancelled) {
          setDetails(res);
          setReviewText(res.user_review ?? "");
          setRecommended(res.user_recommended ?? true);
        }
      })
      .catch(() => {
        if (!cancelled) setDetails(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    getPlaySessions(365)
      .then((sessions) => {
        if (!cancelled) {
          setGameSessions(sessions.filter((s) => s.game_id === game.id && s.secs > 0));
        }
      })
      .catch(() => {});

    getRACredentials()
      .then((creds) => {
        if (cancelled) return;
        const ok = Boolean(creds && creds.trim());
        if (!ok) return;
        setAchLoading(true);
        getGameAchievements(game.rom_path)
          .then((progress) => {
            if (!cancelled) {
              setAchievements(progress && progress.total > 0 ? progress : null);
            }
          })
          .catch(() => {
            if (!cancelled) setAchievements(null);
          })
          .finally(() => {
            if (!cancelled) setAchLoading(false);
          });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [game.id, game.rom_path]);

  // Resolve gameplay video whenever game or shared assetVersion changes
  useEffect(() => {
    let cancelled = false;
    resolveSharedGameVideoUrl(game)
      .then((url) => {
        if (!cancelled) {
          setVideoUrl(url);
          setVideoChecked(true);
        }
      })
      .catch(() => {
        if (!cancelled) setVideoChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [game, assetVersion]);

  const handleInstallSwitchNsp = async (kind: "update" | "dlc") => {
    try {
      const picked = await openDialog({
        directory: false,
        multiple: kind === "dlc",
        title:
          kind === "update"
            ? "Instalar actualización de Switch (.nsp)"
            : "Instalar DLC de Switch (.nsp)",
        filters: [{ name: "Switch NSP", extensions: ["nsp"] }],
      });
      const files = Array.isArray(picked) ? picked : picked ? [picked] : [];
      if (files.length === 0) return;

      installingNspKindRef.current = kind;
      setInstallingNspKind(kind);
      setNspStatus({ kind, text: "Instalando..." });
      const res = await installEdenNspFiles(files);
      setNspStatus({
        kind,
        text:
          res.warnings.length > 0
            ? `Instalado (${res.total_ncas} NCA, con avisos)`
            : `Instalado (${res.total_ncas} NCA)`,
      });
      window.setTimeout(() => setNspStatus((cur) => (cur?.kind === kind ? null : cur)), 4000);
    } catch (err) {
      setNspStatus({ kind, text: err instanceof Error ? err.message : String(err) });
      window.setTimeout(() => setNspStatus((cur) => (cur?.kind === kind ? null : cur)), 5000);
    } finally {
      installingNspKindRef.current = null;
      setInstallingNspKind(null);
    }
  };

  const handleToggleMute = () => {
    const el = videoRef.current;
    if (!el) return;
    const next = !videoMuted;
    el.muted = next;
    setVideoMuted(next);
  };

  const handleRefreshAchievements = useCallback(async () => {
    setAchLoading(true);
    try {
      const progress = await refreshGameAchievements(game.rom_path);
      setAchievements(progress && progress.total > 0 ? progress : null);
    } catch {
      // ignore
    } finally {
      setAchLoading(false);
    }
  }, [game.rom_path]);

  const relatedData = useMemo(() => {
    if (allGames.length === 0) return null;
    return getFranchiseGames(game, allGames, 3);
  }, [game, allGames]);

  const sameGenreData = useMemo(() => {
    if (!game.genre || allGames.length === 0) return null;
    const primaryParts = game.genre
      .split(/[,/|]/)
      .map((p) => localizeGenre(p))
      .filter((p): p is string => Boolean(p));
    if (primaryParts.length === 0) return null;

    const targetGenres = new Set(primaryParts.map((g) => g.toLowerCase()));
    const excludedKeys = new Set<string>([gameDedupeKey(game)]);
    for (const rg of relatedData?.games ?? []) {
      excludedKeys.add(gameDedupeKey(rg));
    }

    const limit = relatedData && relatedData.games.length > 0 ? 3 : 5;
    const matches: Game[] = [];
    for (const candidate of allGames) {
      if (candidate.id === game.id || !candidate.genre) continue;
      const cKey = gameDedupeKey(candidate);
      if (excludedKeys.has(cKey)) continue;
      const cParts = candidate.genre
        .split(/[,/|]/)
        .map((p) => localizeGenre(p)?.toLowerCase())
        .filter((p): p is string => Boolean(p));
      if (!cParts.some((g) => targetGenres.has(g))) continue;
      excludedKeys.add(cKey);
      matches.push(candidate);
    }

    matches.sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) ||
        (b.play_time_secs ?? 0) - (a.play_time_secs ?? 0)
    );

    const sliced = matches.slice(0, limit);
    if (sliced.length === 0) return null;
    return {
      genre: primaryParts[0],
      games: sliced,
    };
  }, [game, allGames, relatedData]);

  const handleRefreshDetails = async () => {
    if (refreshingDetails) return;
    setRefreshingDetails(true);
    try {
      const updated = await fetchGameDetails(game.id, true);
      setDetails(updated);
    } catch {
      // ignore
    } finally {
      setRefreshingDetails(false);
    }
  };

  const handleSaveReview = async () => {
    setSavingReview(true);
    setSavedNotice(false);
    try {
      const updated = await saveUserReview(game.id, reviewText, recommended);
      setDetails(updated);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2400);
    } catch {
      // ignore
    } finally {
      setSavingReview(false);
    }
  };

  const bgUrl = getGameAssetUrl(game, "hero", true);
  const coverUrl = getGameAssetUrl(game, "cover", false);
  const coverFallbackUrl = getGameFallbackImageUrl(game, "cover");
  const logoUrl = getGameAssetUrl(game, "logo", false);
  const title = getGameTitle(game);

  const sourceLabel =
    details?.source === "steam"
      ? "Steam"
      : details?.source === "wikipedia_es"
        ? "Wikipedia ES"
        : details?.source === "wikipedia_en"
          ? "Wikipedia EN"
          : details?.source === "screenscraper"
            ? "ScreenScraper"
            : null;

  const avgSessionSecs = useMemo(() => {
    if (gameSessions.length === 0) return 0;
    const total = gameSessions.reduce((acc, s) => acc + s.secs, 0);
    return Math.round(total / gameSessions.length);
  }, [gameSessions]);

  const lastPlayedLabel = useMemo(() => {
    const rel = formatRelativeDay(game.last_played);
    return rel || "Nunca";
  }, [game.last_played]);

  return (
    <div className="bento-detail-page">
      {/* Compact Hero Header with Box Art */}
      <section className="bento-detail-hero">
        {bgUrl ? (
          <img src={bgUrl} alt={title} className="bento-detail-hero-bg" />
        ) : (
          <div className="bento-detail-hero-bg bento-hero-bg--fallback" />
        )}
        <div className="bento-detail-hero-scrim" />

        <div className="bento-detail-hero-inner">
          <div className="bento-detail-top-row">
            <button type="button" className="bento-btn-glass" onClick={onBack}>
              <ArrowLeftIcon size={15} /> Volver
            </button>
            <div className="bento-detail-options-wrap" ref={optionsMenuRef}>
              <button
                type="button"
                className="bento-btn-glass"
                onClick={() => setOptionsOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={optionsOpen}
              >
                <GearIcon size={15} /> Opciones <ChevronDownIcon size={14} />
              </button>
              {optionsOpen && (
                <div className="bento-detail-options-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="bento-detail-options-item"
                    onClick={() => {
                      setOptionsOpen(false);
                      openVideoPicker(game);
                    }}
                  >
                    <FilmIcon size={15} /> Buscar gameplay
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="bento-detail-options-item"
                    onClick={() => {
                      setOptionsOpen(false);
                      openFixMatch(game);
                    }}
                  >
                    <EditIcon size={15} /> Editar datos y carátula
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="bento-detail-options-item"
                    onClick={() => {
                      setOptionsOpen(false);
                      openHeroPicker(game);
                    }}
                  >
                    <ImageIcon size={15} /> Cambiar fondo (Hero)
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="bento-detail-options-item"
                    onClick={() => {
                      setOptionsOpen(false);
                      openLogoPicker(game);
                    }}
                  >
                    <SparklesIcon size={15} /> Cambiar logo
                  </button>
                  <div className="bento-detail-options-sep" />
                  <button
                    type="button"
                    role="menuitem"
                    className="bento-detail-options-item"
                    onClick={() => {
                      setOptionsOpen(false);
                      onOpenClassicModal(game);
                    }}
                  >
                    <SaveIcon size={15} /> Partidas guardadas
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="bento-detail-hero-bottom">
            <div className="bento-detail-identity">
              {(coverUrl || coverFallbackUrl) && (
                <div className="bento-detail-cover">
                  <img
                    src={coverUrl || coverFallbackUrl || ""}
                    alt={`Carátula de ${title}`}
                    onError={(e) => {
                      if (coverFallbackUrl && e.currentTarget.src !== coverFallbackUrl) {
                        e.currentTarget.src = coverFallbackUrl;
                      }
                    }}
                  />
                </div>
              )}

              <div className="bento-detail-identity-text">
                <div className="bento-detail-title-row">
                  {logoUrl ? (
                    <img src={logoUrl} alt={title} className="bento-detail-logo" />
                  ) : (
                    <h1 className="bento-detail-title">{title}</h1>
                  )}

                  <div className="bento-hero-actions">
                    <button type="button" className="bento-btn-primary" onClick={() => onPlay(game)}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                      Jugar Ahora
                    </button>

                    <button
                      type="button"
                      className={`bento-btn-glass ${game.favorite ? "bento-btn-fav-active" : ""}`}
                      onClick={() => onToggleFavorite(game)}
                    >
                      <HeartIcon size={14} filled={game.favorite} /> Favorito
                    </button>

                    {multiplayerInfo.confirmedMultiplayer && multiplayerInfo.mode === "eden" && onOpenEdenRooms && (
                      <button
                        type="button"
                        className="bento-btn-glass"
                        onClick={() => onOpenEdenRooms(game)}
                        title={multiplayerInfo.title}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="12" cy="12" r="10" />
                          <line x1="2" y1="12" x2="22" y2="12" />
                          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                        </svg>
                        {multiplayerInfo.label}
                      </button>
                    )}

                    {multiplayerInfo.confirmedMultiplayer && multiplayerInfo.mode === "netplay" && (
                      <button
                        type="button"
                        className="bento-btn-glass"
                        onClick={() => setShowNetplay(true)}
                        title={multiplayerInfo.title}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                        </svg>
                        {multiplayerInfo.label}
                      </button>
                    )}

                    {multiplayerInfo.confirmedMultiplayer && multiplayerInfo.mode === "remote_coop" && (
                      <button
                        type="button"
                        className="bento-btn-glass"
                        onClick={() => setShowRemoteCoop(true)}
                        title={multiplayerInfo.title}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                        </svg>
                        {multiplayerInfo.label}
                      </button>
                    )}

                    {isSwitchGame && (
                      <>
                        <button
                          type="button"
                          className="bento-btn-glass"
                          onClick={() => handleInstallSwitchNsp("update")}
                          disabled={installingNspKind !== null}
                          title="Instalar actualización (.nsp) directo en la NAND sin abrir Eden"
                        >
                          {nspStatus?.kind === "update" ? nspStatus.text : "+ Update (.nsp)"}
                        </button>
                        <button
                          type="button"
                          className="bento-btn-glass"
                          onClick={() => handleInstallSwitchNsp("dlc")}
                          disabled={installingNspKind !== null}
                          title="Instalar contenido descargable DLC (.nsp) directo en la NAND sin abrir Eden"
                        >
                          {nspStatus?.kind === "dlc" ? nspStatus.text : "+ DLC (.nsp)"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2-Column Single-Screen Body */}
      <div className="bento-detail-columns">
        <div
          className={`bento-detail-main ${
            achievements && achievements.total > 0 ? "has-achievements" : ""
          }`}
        >
          {/* 1. Top Row: Gameplay Video | Acerca de + Tu reseña */}
          <div className="bento-detail-top-grid">
            <section className="bento-detail-panel bento-detail-panel--video">
              <div className="bento-detail-panel-head">
                <h2>Gameplay</h2>
                {videoChecked && !videoUrl && (
                  <button
                    type="button"
                    className="bento-btn-glass bento-btn-xs"
                    onClick={() => openVideoPicker(game)}
                    title="Buscar video de gameplay en ScreenScraper"
                  >
                    <SearchIcon size={13} /> Buscar gameplay
                  </button>
                )}
              </div>

              <div className="bento-detail-video-stage">
                {videoUrl ? (
                  <>
                    <video
                      ref={videoRef}
                      key={videoUrl}
                      src={videoUrl}
                      className="bento-detail-video"
                      autoPlay
                      muted={videoMuted}
                      loop
                      playsInline
                    />
                    <div className="bento-detail-video-controls">
                      <button
                        type="button"
                        className="bento-video-ctrl-btn"
                        onClick={handleToggleMute}
                        aria-label={videoMuted ? "Activar sonido" : "Silenciar"}
                        title={videoMuted ? "Activar sonido" : "Silenciar"}
                      >
                        {videoMuted ? (
                          <>
                            <VolumeOffIcon size={13} /> Sin sonido
                          </>
                        ) : (
                          <>
                            <VolumeIcon size={13} /> Con sonido
                          </>
                        )}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="bento-detail-cover-fallback">
                    {coverUrl || bgUrl ? (
                      <img
                        src={coverUrl || bgUrl || ""}
                        alt={title}
                        className={coverUrl ? "bento-detail-fallback-contain" : "bento-detail-fallback-cover"}
                        onError={(e) => {
                          if (coverFallbackUrl && e.currentTarget.src !== coverFallbackUrl) {
                            e.currentTarget.src = coverFallbackUrl;
                          }
                        }}
                      />
                    ) : (
                      <span className="bento-detail-muted">{title}</span>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Right side of Top Row: Acerca de */}
            <section className="bento-detail-panel bento-detail-panel--about">
              <div className="bento-detail-panel-head">
                <h2>Acerca de</h2>
                <div className="bento-detail-about-head-right">
                  {sourceLabel && <span className="bento-detail-source">{sourceLabel}</span>}
                  <button
                    type="button"
                    className={`bento-detail-refresh-btn ${refreshingDetails ? "is-spinning" : ""}`}
                    onClick={handleRefreshDetails}
                    disabled={refreshingDetails || loading}
                    title="Actualizar información desde Wikipedia / Steam / ScreenScraper"
                    aria-label="Actualizar información del juego"
                  >
                    <RefreshIcon size={14} />
                  </button>
                </div>
              </div>
              <div className="bento-detail-about-scroll">
                {loading || refreshingDetails ? (
                  <p className="bento-detail-muted">Buscando sinopsis y detalles...</p>
                ) : details?.summary ? (
                  <div className="bento-detail-about-content">
                    <p className="bento-detail-summary">{details.summary}</p>
                    {details.sections && details.sections.length > 0 && (
                      <div className="bento-detail-about-sections">
                        {details.sections.map((sec) => (
                          <div key={sec.title} className="bento-detail-about-section">
                            <h3>{sec.title}</h3>
                            <p>{sec.body}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="bento-detail-muted">
                    No se encontró sinopsis automática para este título. Podés dejar tus notas personales en Tu reseña.
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* 2. Bottom Row: RetroAchievements (no duplicate outer header, internal scroll) */}
          {achievements && achievements.total > 0 && (
            <section className="bento-detail-panel bento-detail-panel--progress">
              <div className="bento-detail-ach-wrap">
                <AchievementList
                  progress={achievements}
                  onRefresh={handleRefreshAchievements}
                  refreshing={achLoading}
                />
              </div>
            </section>
          )}
        </div>

        {/* Right Sidebar: Personal Activity + Technical Sheet + Related Games */}
        <aside className="bento-detail-sidebar">
          <div className="bento-detail-panel bento-detail-activity-card">
            <div className="bento-detail-panel-head">
              <h2>Tu actividad</h2>
              {game.favorite && (
                <span className="bento-detail-source">
                  <HeartIcon size={11} filled /> Favorito
                </span>
              )}
            </div>
            <div className="bento-meta-rows">
              <div className="bento-meta-row">
                <span className="bento-meta-label">Tiempo total</span>
                <span className="bento-meta-val">{formatPlayTimeHours(game.play_time_secs)}</span>
              </div>
              <div className="bento-meta-row">
                <span className="bento-meta-label">Última vez</span>
                <span className="bento-meta-val">{lastPlayedLabel}</span>
              </div>
              {gameSessions.length > 0 && (
                <div className="bento-meta-row">
                  <span className="bento-meta-label">Sesiones registradas</span>
                  <span className="bento-meta-val">{gameSessions.length}</span>
                </div>
              )}
              {avgSessionSecs > 0 && (
                <div className="bento-meta-row">
                  <span className="bento-meta-label">Promedio por sesión</span>
                  <span className="bento-meta-val">{formatPlayTimeHours(avgSessionSecs)}</span>
                </div>
              )}
            </div>
          </div>

          <div className="bento-detail-meta-card">
            <div className="bento-detail-meta-top">
              {details?.rating != null ? (
                <div className="bento-meta-score-row">
                  <div>
                    <span className="bento-meta-label">Valoración</span>
                    {details.review_summary && (
                      <div className="bento-meta-sub">{details.review_summary}</div>
                    )}
                  </div>
                  <span className="bento-meta-score-badge">{details.rating}%</span>
                </div>
              ) : (
                <div className="bento-meta-score-row">
                  <span className="bento-meta-label">Ficha Técnica</span>
                  <span className="bento-detail-source">{game.platform}</span>
                </div>
              )}

              <div className="bento-meta-rows">
                {details?.reviews_count != null && (
                  <div className="bento-meta-row">
                    <span className="bento-meta-label">Reseñas</span>
                    <span className="bento-meta-val">
                      {details.reviews_count.toLocaleString()}
                    </span>
                  </div>
                )}

                <div className="bento-meta-row">
                  <span className="bento-meta-label">Plataforma</span>
                  <span className="bento-meta-val">{formatPlatformName(game.platform)}</span>
                </div>

                {localizeGenre(game.genre) && (
                  <div className="bento-meta-row">
                    <span className="bento-meta-label">Género</span>
                    <span className="bento-meta-val">{localizeGenre(game.genre)}</span>
                  </div>
                )}

                {game.developer && (
                  <div className="bento-meta-row">
                    <span className="bento-meta-label">Desarrollador</span>
                    <span className="bento-meta-val">{game.developer}</span>
                  </div>
                )}

                {game.publisher && (
                  <div className="bento-meta-row">
                    <span className="bento-meta-label">Distribuidor</span>
                    <span className="bento-meta-val">{game.publisher}</span>
                  </div>
                )}

                {game.release_year && (
                  <div className="bento-meta-row">
                    <span className="bento-meta-label">Lanzamiento</span>
                    <span className="bento-meta-val">{game.release_year}</span>
                  </div>
                )}

                {game.region && (
                  <div className="bento-meta-row">
                    <span className="bento-meta-label">Región</span>
                    <span className="bento-meta-val">{game.region}</span>
                  </div>
                )}

                <div className="bento-meta-row">
                  <span className="bento-meta-label">Core / Motor</span>
                  <span className="bento-meta-val">{game.core_name}</span>
                </div>

                {multiplayerInfo.playersLabel && (
                  <div className="bento-meta-row">
                    <span className="bento-meta-label">Jugadores</span>
                    <span className="bento-meta-val">{multiplayerInfo.playersLabel}</span>
                  </div>
                )}
              </div>
            </div>

            {relatedData && relatedData.games.length > 0 && (
              <div className="bento-meta-related">
                <span className="bento-meta-related-title">
                  {relatedData.label} <strong>{relatedData.title}</strong>
                </span>
                <div className="bento-meta-related-list">
                  {relatedData.games.map((rg) => {
                    const rThumb = getGameImageUrl(rg, false);
                    const rTitle = getGameTitle(rg);
                    return (
                      <button
                        key={rg.id}
                        type="button"
                        className="bento-meta-related-item"
                        onClick={() => onSelectGame(rg)}
                      >
                        <div className="bento-meta-related-thumb">
                          {rThumb ? (
                            <img src={rThumb} alt={rTitle} loading="lazy" />
                          ) : (
                            <span>{rTitle.slice(0, 2).toUpperCase()}</span>
                          )}
                        </div>
                        <div className="bento-meta-related-info">
                          <span className="bento-meta-related-name">{rTitle}</span>
                          <span className="bento-meta-related-plat">{formatPlatformName(rg.platform)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {sameGenreData && sameGenreData.games.length > 0 && (
              <div className="bento-meta-related">
                <span className="bento-meta-related-title">
                  Más de <strong>{sameGenreData.genre}</strong>
                </span>
                <div className="bento-meta-related-list">
                  {sameGenreData.games.map((rg) => {
                    const rThumb = getGameImageUrl(rg, false);
                    const rTitle = getGameTitle(rg);
                    return (
                      <button
                        key={rg.id}
                        type="button"
                        className="bento-meta-related-item"
                        onClick={() => onSelectGame(rg)}
                      >
                        <div className="bento-meta-related-thumb">
                          {rThumb ? (
                            <img src={rThumb} alt={rTitle} loading="lazy" />
                          ) : (
                            <span>{rTitle.slice(0, 2).toUpperCase()}</span>
                          )}
                        </div>
                        <div className="bento-meta-related-info">
                          <span className="bento-meta-related-name">{rTitle}</span>
                          <span className="bento-meta-related-plat">{formatPlatformName(rg.platform)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Personal Review right below Technical Sheet */}
          <section className="bento-detail-panel bento-detail-panel--review">
            <div className="bento-detail-panel-head">
              <h2>Tu reseña</h2>
              <div className="bento-detail-rec-group">
                <button
                  type="button"
                  className={`bento-rec-pill ${recommended ? "active-yes" : ""}`}
                  onClick={() => setRecommended(true)}
                >
                  <ThumbUpIcon size={13} /> Recomiendo
                </button>
                <button
                  type="button"
                  className={`bento-rec-pill ${!recommended ? "active-no" : ""}`}
                  onClick={() => setRecommended(false)}
                >
                  <ThumbDownIcon size={13} /> No recomiendo
                </button>
              </div>
            </div>

            <div className="bento-detail-review-row">
              <div className="bento-detail-textarea-wrap">
                <textarea
                  className="bento-detail-textarea"
                  rows={2}
                  maxLength={255}
                  aria-label="Tu reseña personal"
                  placeholder="Escribí una reseña o notas personales sobre este juego..."
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value.slice(0, 255))}
                />
                {reviewText.length >= 205 && (
                  <span
                    className={`bento-review-char-count ${
                      reviewText.length >= 255 ? "is-limit" : ""
                    }`}
                    aria-live="polite"
                  >
                    {reviewText.length} / 255
                  </span>
                )}
              </div>
              <button
                type="button"
                className="bento-btn-primary bento-detail-save-btn"
                onClick={handleSaveReview}
                disabled={savingReview}
              >
                {savingReview ? (
                  "..."
                ) : savedNotice ? (
                  <>
                    Guardado <CheckIcon size={13} />
                  </>
                ) : (
                  "Guardar"
                )}
              </button>
            </div>
          </section>
        </aside>
      </div>

      {showNetplay && (
        <NetplayModal
          isOpen={showNetplay}
          onClose={() => setShowNetplay(false)}
          game={game}
          coreName={game.core_name}
        />
      )}

      {showRemoteCoop && (
        <RemoteCoopModal
          mode="host"
          isOpen={showRemoteCoop}
          onClose={() => setShowRemoteCoop(false)}
          game={game}
          onLaunchGame={() => onPlay(game)}
        />
      )}
    </div>
  );
}
