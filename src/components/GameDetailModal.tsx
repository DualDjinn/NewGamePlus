import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useFocusTrap } from "../hooks/useFocusTrap";
import type { Game, GameMetadata, GameAchievementProgress } from "../types";
import {
  launchGame,
  toggleFavorite,
  getCoverUrl,
  getGameMetadata,
  getGameAchievements,
  refreshGameAchievements,
  getRACredentials,
  onRetroarchExited,
  updateGameTitle,
  findGameVideo,
  scrapeGameVideo,
  getScreenscraperConfig,
  onScrapeVideoProgress,
  loadSlot,
  listSlots,
  deleteSlot,
  autoDownloadHero,
  autoDownloadLogo,
  getSteamGridDBKey,
  type SaveSlot,
} from "../lib/tauri";
import { PLATFORM_COLORS } from "../lib/platforms";
import { getGameAssetUrl, useAssetVersion } from "../lib/gameAssets";
import { useGameEditor } from "../context/GameEditorContext";
import { isSwitchGame } from "../lib/edenRooms";
import NetplayModal from "./NetplayModal";
import DetailSummaryReviews from "./DetailSummaryReviews";
import {
  DetailLeftColumn,
  DetailToolsBar,
  DetailHeroBanner,
  DetailMetadataChips,
  DetailBottomTabs,
} from "./detail";
import "./GameDetailModal.css";

interface Props {
  game: Game;
  initialAction?: "edit" | "hero" | "logo" | "video" | null;
  onClose: () => void;
  onFavoriteChanged?: (gameId: string, isFav: boolean) => void;
  onHeroChanged?: (gameId: string, heroPath: string | null) => void;
  onLogoChanged?: (gameId: string, logoPath: string | null) => void;
  onGameUpdated?: (updatedGame: Game) => void;
}

export default function GameDetailModal({
  game,
  initialAction,
  onClose,
  onFavoriteChanged,
  onHeroChanged,
  onLogoChanged,
  onGameUpdated,
}: Props) {
  const { t } = useTranslation();
  const trapRef = useFocusTrap<HTMLDivElement>();
  const {
    isEditorOpen,
    openFixMatch,
    openHeroPicker,
    openLogoPicker,
    openEdenRooms,
    closeEditor,
  } = useGameEditor();
  const assetVersion = useAssetVersion(game.id);
  const [currentGame, setCurrentGame] = useState<Game>(game);
  const [showNetplay, setShowNetplay] = useState(false);
  const [netplayCoreName, setNetplayCoreName] = useState("");

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState("");
  const [titleSaving, setTitleSaving] = useState(false);

  const [hasVideo, setHasVideo] = useState(false);
  const [scrapingVideo, setScrapingVideo] = useState(false);
  const [scrapingHero, setScrapingHero] = useState(false);
  const [scrapingLogo, setScrapingLogo] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const color = PLATFORM_COLORS[currentGame.platform] ?? "#333";
  const [coverSrc, setCoverSrc] = useState("");
  const [heroSrc, setHeroSrc] = useState("");
  const [logoSrc, setLogoSrc] = useState("");
  const [metadata, setMetadata] = useState<GameMetadata | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [achievements, setAchievements] = useState<GameAchievementProgress | null>(null);
  const [achievementsLoading, setAchievementsLoading] = useState(false);
  const [hasRACredentials, setHasRACredentials] = useState(false);

  // Save States
  const [bottomTab, setBottomTab] = useState<"saves" | "achievements">("achievements");
  const [saveSlots, setSaveSlots] = useState<SaveSlot[]>([]);

  useEffect(() => {
    setCurrentGame(game);
    findGameVideo(game.rom_path, game.id)
      .then((v) => setHasVideo(!!v))
      .catch(() => setHasVideo(false));
  }, [game]);

  useEffect(() => {
    const unlisten = onScrapeVideoProgress((payload) => {
      if (payload.game_id === currentGame.id) {
        setDownloadProgress(payload.percent);
      }
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [currentGame.id]);

  function handleStartEditTitle() {
    setEditedTitle(currentGame.display_name || metadata?.display_name || currentGame.name);
    setIsEditingTitle(true);
  }

  async function handleSaveTitle() {
    if (!editedTitle.trim()) return;
    setTitleSaving(true);
    try {
      const updated = await updateGameTitle(currentGame.id, editedTitle.trim());
      setCurrentGame(updated);
      onGameUpdated?.(updated);
      setIsEditingTitle(false);
    } catch (err) {
      console.error("Error al actualizar título:", err);
    } finally {
      setTitleSaving(false);
    }
  }

  async function handleRestoreTitle() {
    setTitleSaving(true);
    try {
      const updated = await updateGameTitle(currentGame.id, "");
      setCurrentGame(updated);
      onGameUpdated?.(updated);
      setIsEditingTitle(false);
    } catch (err) {
      console.error("Error al restaurar título:", err);
    } finally {
      setTitleSaving(false);
    }
  }

  // Keep modal assets in sync when updated via shared GameEditorContext
  useEffect(() => {
    let cancelled = false;
    setCurrentGame(game);
    setCoverSrc(getGameAssetUrl(game, "cover", false) || "");
    setHeroSrc(getGameAssetUrl(game, "hero", false) || "");
    setLogoSrc(getGameAssetUrl(game, "logo", false) || "");
    getGameMetadata(game.rom_path)
      .then((meta) => {
        if (!cancelled) setMetadata(meta ?? null);
      })
      .catch(() => {
        if (!cancelled) setMetadata(null);
      });
    return () => {
      cancelled = true;
    };
  }, [game, assetVersion]);

  const fetchSaveSlots = useCallback(async () => {
    try {
      const s = await listSlots(currentGame.id);
      setSaveSlots(s);
    } catch (err) {
      console.error("Error listing save slots:", err);
    }
  }, [currentGame.id]);

  useEffect(() => {
    fetchSaveSlots();
  }, [fetchSaveSlots]);

  const handleColdLoad = async (file: string) => {
    try {
      const res = await loadSlot(currentGame.id, file);
      if (res === "staged") {
        onClose();
        await launchGame(currentGame.rom_path);
      }
    } catch (err) {
      console.error("Cold load failed:", err);
    }
  };

  const handleDeleteSlot = async (file: string) => {
    try {
      await deleteSlot(currentGame.id, file);
      await fetchSaveSlots();
    } catch (err) {
      console.error("Delete slot failed:", err);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setCoverSrc(getCoverUrl(game.cover_path));
    setHeroSrc(getCoverUrl(game.hero_path));
    setLogoSrc(getCoverUrl(game.logo_path));

    setMetaLoading(true);
    getGameMetadata(game.rom_path)
      .then((meta) => {
        if (!cancelled) {
          setMetadata(meta);
          setMetaLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setMetaLoading(false);
      });

    getRACredentials().then((creds) => {
      if (!cancelled && creds) {
        setHasRACredentials(true);
        setAchievementsLoading(true);
        getGameAchievements(game.rom_path)
          .then((progress) => {
            if (!cancelled) {
              setAchievements(progress);
              setAchievementsLoading(false);
            }
          })
          .catch(() => {
            if (!cancelled) setAchievementsLoading(false);
          });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [game.cover_path, game.hero_path, game.rom_path]);

  async function handleRefreshAchievements() {
    setAchievementsLoading(true);
    try {
      const progress = await refreshGameAchievements(game.rom_path);
      setAchievements(progress);
    } catch (e) {
      console.error("Achievement refresh failed:", e);
    }
    setAchievementsLoading(false);
  }

  // Auto-refresh achievements whenever RetroArch exits this game
  useEffect(() => {
    const unlisten = onRetroarchExited((exitedRomPath) => {
      if (exitedRomPath === game.rom_path) {
        setTimeout(() => {
          handleRefreshAchievements();
          fetchSaveSlots();
        }, 500);
      }
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [game.rom_path, fetchSaveSlots]);

  type ModalFocusTarget = "play" | "fav" | "netplay" | "fix-match" | "hero-auto" | "hero-picker" | "logo-auto" | "logo-picker" | "video-downloader" | "close";
  const [modalFocus, setModalFocus] = useState<ModalFocusTarget>("play");

  async function handleLaunch() {
    try {
      await launchGame(game.rom_path);
      handleRefreshAchievements();
    } catch (e) {
      console.error("Launch failed:", e);
      const msg = e instanceof Error ? e.message : String(e);
      window.dispatchEvent(
        new CustomEvent("app-error", {
          detail: `Error al lanzar el juego: ${msg}`,
        })
      );
    }
  }

  async function handleNetplay() {
    if (isSwitchGame(currentGame)) {
      openEdenRooms(currentGame);
      return;
    }
    try {
      const coreName = currentGame.core_name;
      if (!coreName) {
        throw new Error("Core no configurado para este juego");
      }
      setNetplayCoreName(coreName);
      setShowNetplay(true);
    } catch (e) {
      console.error("Netplay failed:", e);
      const msg = e instanceof Error ? e.message : String(e);
      window.dispatchEvent(
        new CustomEvent("app-error", {
          detail: `Error al iniciar netplay: ${msg}`,
        })
      );
    }
  }

  async function handleFavorite() {
    try {
      const isFav = await toggleFavorite(game.id);
      onFavoriteChanged?.(game.id, isFav);
    } catch (e) {
      console.error("Favorite failed:", e);
      window.dispatchEvent(
        new CustomEvent("app-error", { detail: "Error al actualizar favorito" })
      );
    }
  }

  async function handleDownloadVideo() {
    setScrapingVideo(true);
    setDownloadProgress(3);
    try {
      const cfg = await getScreenscraperConfig();
      if (!cfg.has_dev_credentials) {
        window.dispatchEvent(
          new CustomEvent("app-error", {
            detail: t("gameDetail.configureSsToast"),
          })
        );
        return;
      }

      const res = await scrapeGameVideo(
        currentGame.id,
        currentGame.rom_path,
        currentGame.platform,
        currentGame.display_name || metadata?.display_name || currentGame.name,
        !currentGame.logo_path
      );

      if (res.success) {
        setDownloadProgress(100);
        if (res.video_path) {
          setHasVideo(true);
        }
        let updatedGame = { ...currentGame };
        if (res.logo_path) {
          setLogoSrc(getCoverUrl(res.logo_path));
          updatedGame = { ...updatedGame, logo_path: res.logo_path };
          setCurrentGame(updatedGame);
          onLogoChanged?.(currentGame.id, res.logo_path);
        }
        onGameUpdated?.(updatedGame);
        window.dispatchEvent(
          new CustomEvent("game-video-updated", {
            detail: {
              gameId: currentGame.id,
              videoPath: res.video_path,
              logoPath: res.logo_path,
            },
          })
        );
      } else {
        window.dispatchEvent(
          new CustomEvent("app-error", {
            detail: res.message || t("gameDetail.videoDownloadFailed"),
          })
        );
      }
    } catch (err) {
      const msg = typeof err === "string" ? err : err instanceof Error ? err.message : t("gameDetail.videoDownloadError");
      window.dispatchEvent(
        new CustomEvent("app-error", {
          detail: msg,
        })
      );
    } finally {
      setScrapingVideo(false);
    }
  }

  async function handleAutoDownloadHero() {
    setScrapingHero(true);
    try {
      const hasKey = await getSteamGridDBKey();
      if (!hasKey) {
        window.dispatchEvent(
          new CustomEvent("app-error", {
            detail: t("gameDetail.configureSgdbToast"),
          })
        );
        return;
      }

      const query = currentGame.display_name || metadata?.display_name || currentGame.name;
      const heroPath = await autoDownloadHero(currentGame.id, query);
      setHeroSrc(getCoverUrl(heroPath));
      const updatedGame = { ...currentGame, hero_path: heroPath };
      setCurrentGame(updatedGame);
      onHeroChanged?.(currentGame.id, heroPath);
      onGameUpdated?.(updatedGame);
      window.dispatchEvent(
        new CustomEvent("game-hero-updated", {
          detail: { gameId: currentGame.id, heroPath },
        })
      );
    } catch (err) {
      const msg = typeof err === "string" ? err : err instanceof Error ? err.message : "Error al descargar Hero";
      window.dispatchEvent(
        new CustomEvent("app-error", {
          detail: msg,
        })
      );
    } finally {
      setScrapingHero(false);
    }
  }

  async function handleAutoDownloadLogo() {
    setScrapingLogo(true);
    try {
      const query = currentGame.display_name || metadata?.display_name || currentGame.name;
      const logoPath = await autoDownloadLogo(currentGame.id, query);
      setLogoSrc(getCoverUrl(logoPath));
      const updatedGame = { ...currentGame, logo_path: logoPath };
      setCurrentGame(updatedGame);
      onLogoChanged?.(currentGame.id, logoPath);
      onGameUpdated?.(updatedGame);
      window.dispatchEvent(
        new CustomEvent("game-logo-updated", {
          detail: { gameId: currentGame.id, logoPath },
        })
      );
    } catch (err) {
      const msg = typeof err === "string" ? err : err instanceof Error ? err.message : "Error al descargar Logo";
      window.dispatchEvent(
        new CustomEvent("app-error", {
          detail: msg,
        })
      );
    } finally {
      setScrapingLogo(false);
    }
  }

  // Keyboard navigation
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isEditorOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeEditor();
        }
        return;
      }

      if (isEditingTitle) {
        if (e.key === "Escape") {
          e.preventDefault();
          setIsEditingTitle(false);
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setModalFocus((prev) => {
          if (prev === "play") return "fav";
          if (prev === "fav") return "netplay";
          if (prev === "netplay") return "play";
          if (prev === "hero-auto") return "fix-match";
          if (prev === "hero-picker") return "hero-auto";
          if (prev === "logo-auto") return "hero-picker";
          if (prev === "logo-picker") return "logo-auto";
          if (prev === "video-downloader") return "logo-picker";
          if (prev === "close") return "video-downloader";
          return "play";
        });
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setModalFocus((prev) => {
          if (prev === "play") return "fav";
          if (prev === "fav") return "netplay";
          if (prev === "netplay") return "play";
          if (prev === "fix-match") return "hero-auto";
          if (prev === "hero-auto") return "hero-picker";
          if (prev === "hero-picker") return "logo-auto";
          if (prev === "logo-auto") return "logo-picker";
          if (prev === "logo-picker") return "video-downloader";
          if (prev === "video-downloader") return "close";
          return "play";
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setModalFocus((prev) => {
          if (prev === "play" || prev === "fav" || prev === "netplay") return "fix-match";
          return prev;
        });
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setModalFocus((prev) => {
          if (prev !== "play" && prev !== "fav" && prev !== "netplay") return "play";
          return prev;
        });
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (modalFocus === "play") handleLaunch();
        else if (modalFocus === "fav") handleFavorite();
        else if (modalFocus === "netplay") handleNetplay();
        else if (modalFocus === "fix-match") openFixMatch(currentGame);
        else if (modalFocus === "hero-auto") handleAutoDownloadHero();
        else if (modalFocus === "hero-picker") openHeroPicker(currentGame);
        else if (modalFocus === "logo-auto") handleAutoDownloadLogo();
        else if (modalFocus === "logo-picker") openLogoPicker(currentGame);
        else if (modalFocus === "video-downloader") handleDownloadVideo();
        else if (modalFocus === "close") onClose();
      } else if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalFocus, isEditorOpen, closeEditor, openFixMatch, openHeroPicker, openLogoPicker, currentGame, isEditingTitle, game.rom_path, game.id, game.favorite]);

  useEffect(() => {
    if (!initialAction) return;
    if (initialAction === "hero") openHeroPicker(currentGame);
    else if (initialAction === "logo") openLogoPicker(currentGame);
    else if (initialAction === "edit") openFixMatch(currentGame);
    else if (initialAction === "video") handleDownloadVideo();
  }, [initialAction]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal modal-widescreen"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={currentGame.display_name || game.name}
        tabIndex={-1}
        ref={trapRef}
      >
        {/* Columna Izquierda: Cover, Jugar, Favorito y Tiempo */}
        <DetailLeftColumn
          game={currentGame}
          coverSrc={coverSrc}
          color={color}
          modalFocus={modalFocus}
          onFavorite={handleFavorite}
          onLaunch={handleLaunch}
          onNetplay={handleNetplay}
        />

        {/* Columna Derecha */}
        <div className="modal-right-column">
          <button className={`modal-close ${modalFocus === "close" ? "focused" : ""}`} onClick={onClose} aria-label={t("common.close")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>

          {/* Fila 1: Tags de consola + Herramientas */}
          <DetailToolsBar
            game={game}
            color={color}
            modalFocus={modalFocus}
            currentGame={currentGame}
            heroSrc={heroSrc}
            logoSrc={logoSrc}
            hasVideo={hasVideo}
            scrapingHero={scrapingHero}
            scrapingLogo={scrapingLogo}
            scrapingVideo={scrapingVideo}
            downloadProgress={downloadProgress}
            onOpenFixMatch={() => openFixMatch(currentGame)}
            onOpenHeroPicker={() => openHeroPicker(currentGame)}
            onOpenLogoPicker={() => openLogoPicker(currentGame)}
            onAutoDownloadHero={handleAutoDownloadHero}
            onAutoDownloadLogo={handleAutoDownloadLogo}
            onDownloadVideo={handleDownloadVideo}
          />

          {/* Fila 2: Hero con difuminación + Título / Logo editable */}
          <DetailHeroBanner
            heroSrc={heroSrc}
            color={color}
            logoSrc={logoSrc}
            currentGame={currentGame}
            metadata={metadata}
            isEditingTitle={isEditingTitle}
            editedTitle={editedTitle}
            setEditedTitle={setEditedTitle}
            titleSaving={titleSaving}
            onStartEditTitle={handleStartEditTitle}
            onSaveTitle={handleSaveTitle}
            onCancelEditTitle={() => setIsEditingTitle(false)}
            onRestoreTitle={handleRestoreTitle}
          />

          {/* Fila 3: Información de año, compañía, región, etc. */}
          <DetailMetadataChips
            game={currentGame}
            metadata={metadata}
            metaLoading={metaLoading}
          />

          {/* Fila 3.5: Sinopsis, puntaje/reseñas de Steam/Wikipedia y reseña personal */}
          <DetailSummaryReviews gameId={currentGame.id} />

          {/* Fila 4: Pestañas de Partidas Guardadas y Logros */}
          <DetailBottomTabs
            bottomTab={bottomTab}
            setBottomTab={setBottomTab}
            hasRACredentials={
              hasRACredentials &&
              !["pc", "native", "windows"].includes((currentGame.core_name || "").toLowerCase()) &&
              !["PC", "WINDOWS", "NATIVE", "SWITCH", "SWITCH2", "PS3", "PS4", "WII", "3DS", "XBOX", "XBOX360"].includes(
                (currentGame.platform || "").toUpperCase()
              )
            }
            saveSlots={saveSlots}
            onLoadSlot={handleColdLoad}
            onDeleteSlot={handleDeleteSlot}
            achievements={achievements}
            achievementsLoading={achievementsLoading}
            onRefreshAchievements={handleRefreshAchievements}
          />
        </div>

        {/* Netplay Modal */}
        <NetplayModal
          isOpen={showNetplay}
          onClose={() => setShowNetplay(false)}
          game={currentGame}
          coreName={netplayCoreName}
        />
      </div>
    </div>
  );
}
