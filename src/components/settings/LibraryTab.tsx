import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { CustomPlatform, Game, SortKey } from "../../types";
import { TitleTooltip } from "../TitleTooltip";
import {
  getGames,
  getSettings,
  associatePcExe,
  clearPcExe,
  addManualPcGame,
  updateGamePlatform,
  setPlatformLogo,
  clearPlatformLogo,
  upsertCustomPlatform,
  deleteCustomPlatform,
  backfillMissingMetadata,
  onMetadataBackfillProgress,
  type BackfillMetadataResult,
  type MetadataBackfillProgressEvent,
  type LocalVideoStats,
  type BatchScrapeProgressEvent,
  type SteamGridBatchProgressEvent,
} from "../../lib/tauri";
import {
  PLATFORM_COLORS,
  applyCustomPlatformSettings,
  getAllPlatformOptions,
  getPlatformCompany,
  getPlatformLogo,
} from "../../lib/platforms";
import { CloseIcon } from "../icons";

function guessPlatformFromPath(filePath: string): string {
  const parts = filePath.split(/[\\/]+/).slice(0, -1).reverse();
  for (const seg of parts) {
    const s = seg.trim().toLowerCase();
    if (s === "switch 2" || s === "switch2" || s === "nintendo switch 2" || s === "ns2") return "SWITCH2";
    if (s === "switch" || s === "nintendo switch") return "SWITCH";
    if (s === "xbox 360" || s === "xbox360" || s === "x360") return "XBOX360";
    if (s === "xbox" || s === "xbox classic" || s === "og xbox") return "XBOX";
    if (s === "ps4" || s === "playstation 4") return "PS4";
    if (s === "ps3" || s === "playstation 3") return "PS3";
    if (s === "ps2" || s === "playstation 2") return "PS2";
    if (s === "ps1" || s === "psx" || s === "playstation") return "PS1";
    if (s === "wii" || s === "nintendo wii") return "WII";
    if (s === "gamecube" || s === "ngc" || s === "gc") return "GAMECUBE";
    if (s === "n64" || s === "nintendo 64") return "N64";
    if (s === "3ds" || s === "nintendo 3ds") return "3DS";
    if (s === "pc" || s === "pc games" || s === "juegos pc" || s === "juegos de pc") return "PC";
  }
  return "PC";
}

function guessTitleFromPath(filePath: string): string {
  const parts = filePath.split(/[\\/]+/).filter(Boolean);
  const fileName = parts[parts.length - 1] || "";
  const stem = fileName.replace(/\.[^.]+$/, "").trim();
  const parent = parts.length >= 2 ? parts[parts.length - 2].trim() : "";
  const genericDirs = new Set([
    "pc",
    "pc games",
    "pcgames",
    "juegos pc",
    "juegos de pc",
    "windows",
    "switch 2",
    "switch2",
    "switch",
    "ps4",
    "ps3",
    "xbox 360",
    "xbox360",
    "xbox",
    "bin",
    "binaries",
    "win64",
    "win32",
    "x64",
    "x86",
    "desktop",
    "downloads",
    "escritorio",
    "descargas",
    "program files",
    "program files (x86)",
  ]);
  if (parent && !genericDirs.has(parent.toLowerCase())) {
    return parent.replace(/\[.*?\]|\(.*?\)/g, "").trim() || stem;
  }
  return stem || "PC Game";
}

export type LibrarySubTab = "general" | "media" | "pcexe" | "consoles";

export interface LibraryTabProps {
  folders: string[];
  scanning: boolean;
  scanProgress: number;
  scanMessage?: string;
  scanCores?: { installed: string[]; needed: string[] } | null;
  onScan: (folders: string[]) => void;
  onAddFolder: () => void;
  onRequestRemoveFolder: (folder: string) => void;
  biosFolders: string[];
  onAddBiosFolder: () => void;
  onRequestRemoveBiosFolder: (folder: string) => void;
  videoFolders?: string[];
  onAddVideoFolder?: () => void;
  onRequestRemoveVideoFolder?: (folder: string) => void;
  videoStats?: LocalVideoStats | null;
  onScanLocalVideos?: () => void;
  scanningLocalVideos?: boolean;
  ssLinked?: boolean;
  isBatchScraping?: boolean;
  batchProgress?: BatchScrapeProgressEvent | null;
  onStartBatchScrape?: (onlyMissing: boolean) => void;
  onCancelBatchScrape?: () => void;
  sgdbLinked?: boolean;
  isBatchSteamGridScraping?: boolean;
  batchSteamGridProgress?: SteamGridBatchProgressEvent | null;
  onStartBatchSteamGrid?: (
    scrapeHeroes: boolean,
    scrapeLogos: boolean,
    onlyMissing: boolean
  ) => void;
  onCancelBatchSteamGrid?: () => void;
  onNavigateToIntegrations?: () => void;
  sortBy: SortKey;
  onSortByChange: (sort: SortKey) => void;
  regionPref: string;
  onRegionPrefChange: (pref: string) => void;
  onExport: () => void;
  onImport: (e: ChangeEvent<HTMLInputElement>) => void;
  activeSubTab?: LibrarySubTab;
  onActiveSubTabChange?: (tab: LibrarySubTab) => void;
}

export default function LibraryTab({
  folders,
  scanning,
  scanProgress,
  scanMessage,
  scanCores,
  onScan,
  onAddFolder,
  onRequestRemoveFolder,
  biosFolders,
  onAddBiosFolder,
  onRequestRemoveBiosFolder,
  videoFolders = [],
  onAddVideoFolder,
  onRequestRemoveVideoFolder,
  videoStats,
  onScanLocalVideos,
  scanningLocalVideos = false,
  ssLinked = false,
  isBatchScraping = false,
  batchProgress,
  onStartBatchScrape,
  onCancelBatchScrape,
  sgdbLinked = false,
  isBatchSteamGridScraping = false,
  batchSteamGridProgress,
  onStartBatchSteamGrid,
  onCancelBatchSteamGrid,
  onNavigateToIntegrations,
  sortBy,
  onSortByChange,
  regionPref,
  onRegionPrefChange,
  onExport,
  onImport,
  activeSubTab: propSubTab,
  onActiveSubTabChange,
}: LibraryTabProps) {
  const { t } = useTranslation();
  const [internalSubTab, setInternalSubTab] = useState<LibrarySubTab>("general");
  const subTab = propSubTab ?? internalSubTab;
  const setSubTab = (next: LibrarySubTab) => {
    setInternalSubTab(next);
    onActiveSubTabChange?.(next);
  };

  const [batchOnlyMissing, setBatchOnlyMissing] = useState(true);
  const [sgdbOnlyMissing, setSgdbOnlyMissing] = useState(true);
  const [sgdbHeroes, setSgdbHeroes] = useState(true);
  const [sgdbLogos, setSgdbLogos] = useState(true);

  // PC Executables state (dedicated sub-tab inside Library)
  const [pcGames, setPcGames] = useState<Game[]>([]);
  const [pcBusy, setPcBusy] = useState<string | null>(null);
  const [pcFilter, setPcFilter] = useState("");
  const [pcPage, setPcPage] = useState(1);
  const PC_EXE_PAGE_SIZE = 10;
  const [pendingManualExe, setPendingManualExe] = useState<string | null>(null);
  const [pendingManualName, setPendingManualName] = useState("");
  const [pendingManualPlatform, setPendingManualPlatform] = useState("PC");

  // Consoles & custom logos state
  const [customPlatforms, setCustomPlatforms] = useState<CustomPlatform[]>([]);
  const [customLogos, setCustomLogos] = useState<Record<string, string>>({});
  const [platformsVersion, setPlatformsVersion] = useState(0);
  const [consoleFilter, setConsoleFilter] = useState("");
  const [consoleBusy, setConsoleBusy] = useState<string | null>(null);
  const [backfillingMeta, setBackfillingMeta] = useState(false);
  const [metaBackfillProgress, setMetaBackfillProgress] =
    useState<MetadataBackfillProgressEvent | null>(null);
  const [metaBackfillResult, setMetaBackfillResult] =
    useState<BackfillMetadataResult | null>(null);

  const [missingMetadataCount, setMissingMetadataCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    getGames()
      .then((list) => {
        if (!active) return;
        setMissingMetadataCount(
          list.filter((g) => !g.release_year || !g.genre || !g.developer).length
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [subTab, metaBackfillResult]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    onMetadataBackfillProgress((ev) => {
      setMetaBackfillProgress(ev);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  async function handleBackfillMetadata() {
    if (backfillingMeta) return;
    setBackfillingMeta(true);
    setMetaBackfillResult(null);
    setMetaBackfillProgress(null);
    try {
      const res = await backfillMissingMetadata();
      setMetaBackfillResult(res);
    } catch (e) {
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setBackfillingMeta(false);
    }
  }
  const [newConsoleName, setNewConsoleName] = useState("");
  const [newConsoleCompany, setNewConsoleCompany] = useState("");
  const [newConsoleColor, setNewConsoleColor] = useState("#6366f1");
  const [newConsoleExts, setNewConsoleExts] = useState("");
  const [newConsoleCore, setNewConsoleCore] = useState("");

  useEffect(() => {
    getGames()
      .then((g) =>
        setPcGames(
          g.filter((x) => x.platform === "PC" || x.core_name === "pc" || x.manual_exe)
        )
      )
      .catch(() => setPcGames([]));
    getSettings()
      .then((s) => {
        const cps = s.custom_platforms || [];
        const logos = s.custom_platform_logos || {};
        setCustomPlatforms(cps);
        setCustomLogos(logos);
        applyCustomPlatformSettings(cps, logos);
        setPlatformsVersion((v) => v + 1);
      })
      .catch(() => {});
  }, []);

  const allPlatformOptions = useMemo(
    () => getAllPlatformOptions(),
    [platformsVersion]
  );

  const filteredConsoles = useMemo(() => {
    const q = consoleFilter.trim().toLowerCase();
    if (!q) return allPlatformOptions;
    return allPlatformOptions.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        getPlatformCompany(c.id).toLowerCase().includes(q)
    );
  }, [allPlatformOptions, consoleFilter]);

  const filteredPcGames = useMemo(() => {
    const q = pcFilter.trim().toLowerCase();
    if (!q) return pcGames;
    return pcGames.filter(
      (g) =>
        (g.display_name || g.name).toLowerCase().includes(q) ||
        g.rom_path.toLowerCase().includes(q)
    );
  }, [pcGames, pcFilter]);

  useEffect(() => {
    setPcPage(1);
  }, [pcFilter]);

  const pcTotalPages = Math.max(1, Math.ceil(filteredPcGames.length / PC_EXE_PAGE_SIZE));
  const safePcPage = Math.min(pcPage, pcTotalPages);
  const pagedPcGames = useMemo(
    () =>
      filteredPcGames.slice(
        (safePcPage - 1) * PC_EXE_PAGE_SIZE,
        safePcPage * PC_EXE_PAGE_SIZE
      ),
    [filteredPcGames, safePcPage]
  );

  async function handleChangePcExe(game: Game) {
    try {
      const picked = await openDialog({
        multiple: false,
        filters: [{ name: "Executable", extensions: ["exe", "lnk", "bat", "cmd"] }],
      });
      if (!picked || Array.isArray(picked)) return;
      setPcBusy(game.id);
      const updated = await associatePcExe(game.id, picked);
      setPcGames((prev) => prev.map((g) => (g.id === game.id ? updated : g)));
    } catch (e) {
      console.error("Failed to associate PC executable:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setPcBusy(null);
    }
  }

  async function handleResetPcExe(game: Game) {
    setPcBusy(game.id);
    try {
      const updated = await clearPcExe(game.id);
      setPcGames((prev) => prev.map((g) => (g.id === game.id ? updated : g)));
    } catch (e) {
      console.error("Failed to reset PC executable:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setPcBusy(null);
    }
  }

  async function handleAddManualPcGame() {
    try {
      const picked = await openDialog({
        multiple: false,
        title: t("settings.librarySection.addPcGameTitle", "Seleccionar ejecutable del juego"),
        filters: [{ name: "Executable", extensions: ["exe", "lnk", "bat", "cmd"] }],
      });
      if (!picked || Array.isArray(picked)) return;
      setPendingManualExe(picked);
      setPendingManualName(guessTitleFromPath(picked));
      setPendingManualPlatform(guessPlatformFromPath(picked));
    } catch (e) {
      console.error("Failed to pick manual game executable:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    }
  }

  async function handleConfirmAddManualPcGame() {
    if (!pendingManualExe) return;
    setPcBusy("__add__");
    try {
      const added = await addManualPcGame(
        pendingManualExe,
        pendingManualName.trim() || undefined,
        pendingManualPlatform
      );
      setPcGames((prev) =>
        [added, ...prev].sort((a, b) =>
          (a.display_name || a.name).localeCompare(b.display_name || b.name)
        )
      );
      setPendingManualExe(null);
      setPendingManualName("");
      setPendingManualPlatform("PC");
    } catch (e) {
      console.error("Failed to add manual PC game:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setPcBusy(null);
    }
  }

  async function handleChangePlatform(game: Game, newPlatform: string) {
    if (!newPlatform || newPlatform === game.platform) return;
    setPcBusy(game.id);
    try {
      const updated = await updateGamePlatform(game.id, newPlatform);
      setPcGames((prev) => prev.map((g) => (g.id === game.id ? updated : g)));
    } catch (e) {
      console.error("Failed to update game platform:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setPcBusy(null);
    }
  }

  async function handlePickConsoleLogo(platformId: string) {
    try {
      const picked = await openDialog({
        multiple: false,
        title: `Seleccionar logo para ${platformId}`,
        filters: [{ name: "Imagen", extensions: ["png", "jpg", "jpeg", "webp", "svg", "gif"] }],
      });
      if (!picked || Array.isArray(picked)) return;
      setConsoleBusy(platformId);
      const savedPath = await setPlatformLogo(platformId, picked);
      const nextLogos = { ...customLogos, [platformId]: savedPath };
      setCustomLogos(nextLogos);
      applyCustomPlatformSettings(customPlatforms, nextLogos);
      setPlatformsVersion((v) => v + 1);
    } catch (e) {
      console.error("Failed to set console logo:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setConsoleBusy(null);
    }
  }

  async function handleClearConsoleLogo(platformId: string) {
    setConsoleBusy(platformId);
    try {
      await clearPlatformLogo(platformId);
      const nextLogos = { ...customLogos };
      delete nextLogos[platformId];
      setCustomLogos(nextLogos);
      applyCustomPlatformSettings(customPlatforms, nextLogos);
      setPlatformsVersion((v) => v + 1);
    } catch (e) {
      console.error("Failed to clear console logo:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setConsoleBusy(null);
    }
  }

  async function handleAddCustomConsole() {
    const trimmedName = newConsoleName.trim();
    if (!trimmedName) return;
    setConsoleBusy("__new_console__");
    try {
      const exts = newConsoleExts
        .split(/[,;\s]+/)
        .map((e) => e.trim().replace(/^\./, "").toLowerCase())
        .filter(Boolean);
      const updatedList = await upsertCustomPlatform({
        id: "",
        name: trimmedName,
        company: newConsoleCompany.trim() || null,
        color: newConsoleColor || "#6366f1",
        extensions: exts,
        core_name: newConsoleCore.trim() || null,
      });
      setCustomPlatforms(updatedList);
      applyCustomPlatformSettings(updatedList, customLogos);
      setPlatformsVersion((v) => v + 1);
      setNewConsoleName("");
      setNewConsoleCompany("");
      setNewConsoleExts("");
      setNewConsoleCore("");
    } catch (e) {
      console.error("Failed to add custom console:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setConsoleBusy(null);
    }
  }

  async function handleDeleteCustomConsole(platformId: string) {
    setConsoleBusy(platformId);
    try {
      const updatedList = await deleteCustomPlatform(platformId);
      const nextLogos = { ...customLogos };
      delete nextLogos[platformId];
      setCustomPlatforms(updatedList);
      setCustomLogos(nextLogos);
      applyCustomPlatformSettings(updatedList, nextLogos);
      setPlatformsVersion((v) => v + 1);
    } catch (e) {
      console.error("Failed to delete custom console:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setConsoleBusy(null);
    }
  }

  return (
    <div className="settings-tab-panel">
      <div className="settings-panel-header">
        <h2 className="title-with-tooltip">
          <span>{t("settings.librarySection.header")}</span>
          <TitleTooltip text={t("settings.librarySection.headerDesc")} />
        </h2>
      </div>

      {/* Sub-pestañas internas de Biblioteca para evitar scroll excesivo */}
      <div
        className="settings-console-tabs settings-card--wide"
        role="tablist"
        aria-label={t("settings.librarySection.header")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "general"}
          className={`settings-console-pill ${subTab === "general" ? "active" : ""}`}
          onClick={() => setSubTab("general")}
        >
          <span>{t("settings.librarySection.subTabGeneral", "General y Carpetas")}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === "media"}
          className={`settings-console-pill ${subTab === "media" ? "active" : ""}`}
          onClick={() => setSubTab("media")}
        >
          <span>{t("settings.librarySection.subTabMedia", "Descarga Multimedia")}</span>
          {(isBatchScraping || isBatchSteamGridScraping) && (
            <span className="settings-console-owned-dot" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === "pcexe"}
          className={`settings-console-pill ${subTab === "pcexe" ? "active" : ""}`}
          onClick={() => setSubTab("pcexe")}
        >
          <span>{t("settings.tabs.pcexe")}</span>
          {pcGames.length > 0 && (
            <span className="settings-pill-count">{pcGames.length}</span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === "consoles"}
          className={`settings-console-pill ${subTab === "consoles" ? "active" : ""}`}
          onClick={() => setSubTab("consoles")}
        >
          <span>{t("settings.librarySection.subTabConsoles", "Consolas y Logos")}</span>
          {customPlatforms.length > 0 && (
            <span className="settings-pill-count">{customPlatforms.length}</span>
          )}
        </button>
      </div>

      {/* ================= SUB-TAB: GENERAL Y CARPETAS ================= */}
      {subTab === "general" && (
        <>
          {/* Escaneo Principal */}
          <section className="settings-card highlight settings-card--wide" id="settings-scan">
            <div className="settings-card-header" style={{ marginBottom: 0 }}>
              <div>
                <h3>{t("settings.librarySection.scanTitle")}</h3>
                <p>{t("settings.librarySection.scanDesc")}</p>
              </div>
              <button
                type="button"
                className="settings-btn-primary"
                onClick={() => onScan(folders)}
                disabled={scanning || folders.length === 0}
              >
                {scanning ? t("common.scanning") : t("settings.librarySection.scanNow")}
              </button>
            </div>

            {scanning && (
              <div className="settings-scan-progress-box">
                <div className="settings-progress">
                  <div className="settings-progress-bar" style={{ width: `${scanProgress}%` }} />
                </div>
                {scanMessage && <p className="settings-progress-msg">{scanMessage}</p>}
              </div>
            )}

            {scanCores && (scanCores.installed.length > 0 || scanCores.needed.length > 0) && (
              <div className="settings-scan-cores-box">
                {scanCores.installed.length > 0 && (
                  <span className="settings-badge-ok">
                    {t("settings.librarySection.coresReady", {
                      cores: scanCores.installed.join(", "),
                    })}
                  </span>
                )}
                {scanCores.needed.length > 0 && (
                  <span className="settings-badge-warn">
                    {t("settings.librarySection.coresPending", {
                      cores: scanCores.needed.join(", "),
                    })}
                  </span>
                )}
              </div>
            )}
          </section>

          {/* Carpetas de ROMs */}
          <section className="settings-card" id="settings-rom-folders">
            <div className="settings-card-header">
              <div>
                <h3>{t("settings.librarySection.romTitle")}</h3>
                <p>{t("settings.librarySection.romDesc")}</p>
              </div>
              <button type="button" onClick={onAddFolder} className="settings-btn-add">
                {t("settings.librarySection.addFolderBtn")}
              </button>
            </div>

            <ul className="settings-folders">
              {folders.map((f) => (
                <li key={f} className="settings-folder-item">
                  <span className="settings-folder-path" title={f}>
                    {f}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRequestRemoveFolder(f)}
                    className="settings-btn-delete"
                    title={t("common.remove")}
                    aria-label={`${t("common.remove")}: ${f}`}
                  >
                    <CloseIcon size={14} />
                  </button>
                </li>
              ))}
              {folders.length === 0 && (
                <li className="settings-empty">{t("settings.librarySection.noFoldersYet")}</li>
              )}
            </ul>
          </section>

          {/* Carpetas de Videos / Snaps Locales */}
          <section className="settings-card" id="settings-video-folders">
            <div className="settings-card-header">
              <div>
                <h3>{t("settings.librarySection.videoFolders", "Carpetas de Videos / Snaps")}</h3>
                <p>
                  {t(
                    "settings.librarySection.videoFoldersSubtitle",
                    "Directorios externos donde guardas videos de gameplay (.mp4) de tus juegos."
                  )}
                </p>
              </div>
              <button type="button" onClick={onAddVideoFolder} className="settings-btn-add">
                + {t("settings.librarySection.addVideoFolder", "Agregar Carpeta de Videos")}
              </button>
            </div>

            <ul className="settings-folders">
              {(videoFolders || []).map((vf) => (
                <li key={vf} className="settings-folder-item">
                  <span className="settings-folder-path" title={vf}>
                    {vf}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRequestRemoveVideoFolder?.(vf)}
                    className="settings-btn-delete"
                    title={t("common.removeFolder")}
                    aria-label={`${t("common.removeFolder")}: ${vf}`}
                  >
                    <CloseIcon size={14} />
                  </button>
                </li>
              ))}
              {(!videoFolders || videoFolders.length === 0) && (
                <li className="settings-empty">
                  {t(
                    "settings.librarySection.noVideoFolders",
                    "No has configurado carpetas de videos externas aún. (Buscando en carpetas de ROMs por defecto)"
                  )}
                </li>
              )}
            </ul>

            <div className="settings-subbar">
              <button
                type="button"
                className="settings-btn-secondary"
                onClick={onScanLocalVideos}
                disabled={scanningLocalVideos}
              >
                {scanningLocalVideos
                  ? t("settings.librarySection.scanningLocalVideos", "Verificando videos...")
                  : t("settings.librarySection.scanLocalVideos", "Escanear Videos Locales")}
              </button>
              {videoStats && (
                <span className="settings-badge-ok">
                  {t("settings.librarySection.videoStats", {
                    withVideo: videoStats.games_with_video,
                    total: videoStats.total_games,
                    percent: Math.round(
                      (videoStats.games_with_video / (videoStats.total_games || 1)) * 100
                    ),
                    defaultValue: `${videoStats.games_with_video} de ${videoStats.total_games} juegos con video (${Math.round((videoStats.games_with_video / (videoStats.total_games || 1)) * 100)}%)`,
                  })}
                </span>
              )}
            </div>
          </section>

          {/* Preferencias de Biblioteca */}
          <section className="settings-card" id="settings-library-prefs">
            <h3>{t("settings.librarySection.prefsTitle")}</h3>

            <div className="settings-row-option" style={{ marginTop: "12px" }}>
              <div>
                <span className="settings-option-title">
                  {t("settings.librarySection.sortDefault")}
                </span>
                <p className="settings-option-desc">
                  {t("settings.librarySection.sortDefaultDesc")}
                </p>
              </div>
              <div className="settings-sort-group">
                {(
                  [
                    ["name", t("settings.librarySection.sortName")],
                    ["platform", t("settings.librarySection.sortPlatform")],
                    ["last_played", t("settings.librarySection.sortLast")],
                  ] as [SortKey, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`settings-sort-btn ${sortBy === key ? "active" : ""}`}
                    onClick={() => onSortByChange(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-divider" />

            <div className="settings-row-option">
              <div>
                <span className="settings-option-title">
                  {t("settings.librarySection.regionTitle")}
                </span>
                <p className="settings-option-desc">{t("settings.librarySection.regionDesc")}</p>
              </div>
              <div className="settings-sort-group">
                <button
                  type="button"
                  className={`settings-sort-btn ${regionPref === "usa" ? "active" : ""}`}
                  onClick={() => onRegionPrefChange("usa")}
                >
                  USA
                </button>
                <button
                  type="button"
                  className={`settings-sort-btn ${regionPref === "eur" ? "active" : ""}`}
                  onClick={() => onRegionPrefChange("eur")}
                >
                  {t("settings.librarySection.regionEu")}
                </button>
                <button
                  type="button"
                  className={`settings-sort-btn ${regionPref === "jp" ? "active" : ""}`}
                  onClick={() => onRegionPrefChange("jp")}
                >
                  {t("settings.librarySection.regionJp")}
                </button>
              </div>
            </div>
          </section>

          {/* Copias de Seguridad */}
          <section className="settings-card" id="settings-backup">
            <h3>{t("settings.librarySection.backupTitle")}</h3>
            <p className="settings-hint settings-card-intro">
              {t("settings.librarySection.backupDesc")}
            </p>
            <div className="settings-row">
              <button type="button" className="settings-btn-secondary" onClick={onExport}>
                {t("settings.librarySection.exportBtn")}
              </button>
              <label className="settings-btn-secondary" style={{ cursor: "pointer" }}>
                {t("settings.librarySection.importBtn")}
                <input type="file" accept=".json" onChange={onImport} hidden />
              </label>
            </div>
          </section>

          {/* Avanzado: Carpetas de BIOS */}
          <details
            className="settings-card settings-card--wide settings-advanced-details"
            id="settings-bios-folders"
            open={biosFolders.length > 0}
          >
            <summary className="settings-advanced-summary">
              <div>
                <h3>{t("settings.librarySection.biosTitle")}</h3>
                <p className="settings-option-desc">{t("settings.librarySection.biosDesc")}</p>
              </div>
              <span className="settings-advanced-chip">
                {t("settings.advancedBadge", "Avanzado")}
              </span>
            </summary>

            <div className="settings-advanced-body">
              <div className="settings-card-header">
                <span className="settings-hint">
                  {biosFolders.length === 0 ? (
                    <>
                      {t("settings.librarySection.noBiosCustom")}{" "}
                      <code>binaries/RetroArch/system</code>
                    </>
                  ) : (
                    `${biosFolders.length} directorio(s)`
                  )}
                </span>
                <button type="button" onClick={onAddBiosFolder} className="settings-btn-add">
                  {t("settings.librarySection.addBiosBtn")}
                </button>
              </div>

              {biosFolders.length > 0 && (
                <ul className="settings-folders">
                  {biosFolders.map((bf) => (
                    <li key={bf} className="settings-folder-item">
                      <span className="settings-folder-path" title={bf}>
                        {bf}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRequestRemoveBiosFolder(bf)}
                        className="settings-btn-delete"
                        title={t("common.removeFolder")}
                        aria-label={`${t("common.removeFolder")}: ${bf}`}
                      >
                        <CloseIcon size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </>
      )}

      {/* ================= SUB-TAB: DESCARGA MULTIMEDIA ================= */}
      {subTab === "media" && (
        <>
          {/* Completar Metadatos Faltantes (Año, Género, Desarrollador) */}
          <section className="settings-card settings-card--wide" id="settings-backfill-metadata">
            <div className="settings-card-header">
              <div>
                <h3>Completar metadatos faltantes</h3>
                <p>
                  Completa año de lanzamiento, género, desarrollador y publisher usando
                  libretrodb, ScreenScraper, Steam y Wikipedia sin sobrescribir datos existentes.
                </p>
              </div>
              <button
                type="button"
                className="settings-btn-primary"
                disabled={backfillingMeta || missingMetadataCount === 0}
                onClick={handleBackfillMetadata}
              >
                {backfillingMeta
                  ? "Completando..."
                  : missingMetadataCount === 0
                    ? "Biblioteca completa"
                    : `Completar (${missingMetadataCount})`}
              </button>
            </div>

            {backfillingMeta && metaBackfillProgress && (
              <div style={{ marginTop: "12px" }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "12px",
                    color: "var(--text-muted)",
                    marginBottom: "6px",
                  }}
                >
                  <span>{metaBackfillProgress.game_name}</span>
                  <span>
                    {metaBackfillProgress.current} / {metaBackfillProgress.total} ({metaBackfillProgress.updated} actualizados)
                  </span>
                </div>
                <div className="settings-progress-track">
                  <div
                    className="settings-progress-fill"
                    style={{
                      width: `${Math.round(
                        (metaBackfillProgress.current / Math.max(1, metaBackfillProgress.total)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {!backfillingMeta && metaBackfillResult && (
              <p className="settings-hint" style={{ marginTop: "10px" }}>
                Revisados: <strong>{metaBackfillResult.checked}</strong> · Actualizados:{" "}
                <strong>{metaBackfillResult.updated}</strong>
                {metaBackfillResult.remaining > 0
                  ? ` · Pendientes sin match: ${metaBackfillResult.remaining}`
                  : " · ¡Todos los metadatos completos!"}
              </p>
            )}
          </section>

          {/* Descarga Masiva de Gameplays (ScreenScraper) */}
          <section className="settings-card" id="settings-batch-screenscraper">
            <div className="settings-card-header">
              <div>
                <h3>
                  {t(
                    "settings.librarySection.batchScrapeTitle",
                    "Descarga Masiva de Gameplays (ScreenScraper)"
                  )}
                </h3>
                <p>
                  {t(
                    "settings.librarySection.batchScrapeSubtitle",
                    "Descarga automáticamente los videos y logos de toda tu biblioteca en segundo plano."
                  )}
                </p>
              </div>
              {ssLinked ? (
                <div className="settings-row">
                  {isBatchScraping ? (
                    <button
                      type="button"
                      className="settings-btn-delete"
                      onClick={onCancelBatchScrape}
                    >
                      {t("settings.librarySection.batchScrapeCancel", "Cancelar")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="settings-btn-primary"
                      onClick={() => onStartBatchScrape?.(batchOnlyMissing)}
                    >
                      {t("settings.librarySection.batchScrapeStart", "Iniciar Descarga Masiva")}
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  className="settings-btn-secondary"
                  onClick={onNavigateToIntegrations}
                >
                  {t("settings.librarySection.configureSs")}
                </button>
              )}
            </div>

            {ssLinked && (
              <div className="settings-batch-body">
                {!isBatchScraping && (
                  <label className="settings-checkbox-label">
                    <input
                      type="checkbox"
                      checked={batchOnlyMissing}
                      onChange={(e) => setBatchOnlyMissing(e.target.checked)}
                    />
                    <span>
                      {t("settings.librarySection.batchScrapeOnlyMissing", "Solo juegos sin video")}
                    </span>
                  </label>
                )}

                {isBatchScraping && batchProgress && (
                  <div className="settings-scan-progress-box">
                    <div className="settings-progress">
                      <div
                        className="settings-progress-bar"
                        style={{ width: `${batchProgress.percent}%` }}
                      />
                    </div>
                    <div className="settings-progress-header">
                      <span className="settings-progress-title">
                        {batchProgress.status === "downloading"
                          ? t("settings.librarySection.statusDownloading")
                          : t("settings.librarySection.statusProcessing")}{" "}
                        {batchProgress.game_name} ({batchProgress.current_index}/
                        {batchProgress.total})
                      </span>
                      <span>{batchProgress.percent}%</span>
                    </div>
                    <p className="settings-progress-msg">
                      {t("settings.librarySection.progressLine", {
                        done: batchProgress.downloaded_count,
                        skipped: batchProgress.skipped_count,
                        failed: batchProgress.failed_count,
                      })}
                    </p>
                  </div>
                )}

                {!isBatchScraping &&
                  batchProgress &&
                  (batchProgress.status === "completed" || batchProgress.status === "cancelled") && (
                    <div className="settings-feedback success">
                      <span>
                        {batchProgress.status === "completed"
                          ? t("settings.librarySection.batchScrapeCompleted", {
                              downloaded: batchProgress.downloaded_count,
                              skipped: batchProgress.skipped_count,
                              failed: batchProgress.failed_count,
                              defaultValue: `¡Descarga masiva completada! ${batchProgress.downloaded_count} descargados, ${batchProgress.skipped_count} omitidos, ${batchProgress.failed_count} fallidos.`,
                            })
                          : t("settings.librarySection.batchScrapeCancelled", "Descarga cancelada")}
                      </span>
                    </div>
                  )}
              </div>
            )}
          </section>

          {/* Descarga Masiva de Heroes y Logos (SteamGridDB) */}
          <section className="settings-card" id="settings-batch-steamgrid">
            <div className="settings-card-header">
              <div>
                <h3>
                  {t(
                    "settings.librarySection.batchSteamGridTitle",
                    "Descarga Masiva de Heroes y Logos (SteamGridDB)"
                  )}
                </h3>
                <p>
                  {t(
                    "settings.librarySection.batchSteamGridSubtitle",
                    "Descarga automáticamente los banners panorámicos HD y logos transparentes de toda tu biblioteca en segundo plano."
                  )}
                </p>
              </div>
              {sgdbLinked ? (
                <div className="settings-row">
                  {isBatchSteamGridScraping ? (
                    <button
                      type="button"
                      className="settings-btn-delete"
                      onClick={onCancelBatchSteamGrid}
                    >
                      {t("settings.librarySection.cancelBtn")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="settings-btn-primary"
                      onClick={() => onStartBatchSteamGrid?.(sgdbHeroes, sgdbLogos, sgdbOnlyMissing)}
                      disabled={!sgdbHeroes && !sgdbLogos}
                    >
                      {t("settings.librarySection.startBtn")}
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  className="settings-btn-secondary"
                  onClick={onNavigateToIntegrations}
                >
                  {t("settings.librarySection.configureSgdb")}
                </button>
              )}
            </div>

            {sgdbLinked && (
              <div className="settings-batch-body">
                {!isBatchSteamGridScraping && (
                  <div className="settings-checkbox-group">
                    <label className="settings-checkbox-label">
                      <input
                        type="checkbox"
                        checked={sgdbHeroes}
                        onChange={(e) => setSgdbHeroes(e.target.checked)}
                      />
                      <span>{t("settings.librarySection.heroesOpt")}</span>
                    </label>
                    <label className="settings-checkbox-label">
                      <input
                        type="checkbox"
                        checked={sgdbLogos}
                        onChange={(e) => setSgdbLogos(e.target.checked)}
                      />
                      <span>{t("settings.librarySection.logosOpt")}</span>
                    </label>
                    <label className="settings-checkbox-label">
                      <input
                        type="checkbox"
                        checked={sgdbOnlyMissing}
                        onChange={(e) => setSgdbOnlyMissing(e.target.checked)}
                      />
                      <span>{t("settings.librarySection.missingOnlyArt")}</span>
                    </label>
                  </div>
                )}

                {isBatchSteamGridScraping && batchSteamGridProgress && (
                  <div className="settings-scan-progress-box">
                    <div className="settings-progress">
                      <div
                        className="settings-progress-bar"
                        style={{ width: `${batchSteamGridProgress.percent}%` }}
                      />
                    </div>
                    <div className="settings-progress-header">
                      <span className="settings-progress-title">
                        {batchSteamGridProgress.status === "downloading"
                          ? t("settings.librarySection.statusDownloading")
                          : t("settings.librarySection.statusProcessing")}{" "}
                        {batchSteamGridProgress.game_name} ({batchSteamGridProgress.current_index}/
                        {batchSteamGridProgress.total})
                      </span>
                      <span>{batchSteamGridProgress.percent}%</span>
                    </div>
                    <p className="settings-progress-msg">
                      {t("settings.librarySection.sgdbProgressLine", {
                        heroes: batchSteamGridProgress.downloaded_heroes,
                        logos: batchSteamGridProgress.downloaded_logos,
                        skipped: batchSteamGridProgress.skipped_count,
                        failed: batchSteamGridProgress.failed_count,
                      })}
                    </p>
                  </div>
                )}

                {!isBatchSteamGridScraping &&
                  batchSteamGridProgress &&
                  (batchSteamGridProgress.status === "complete" ||
                    batchSteamGridProgress.status === "cancelled") && (
                    <div className="settings-feedback success">
                      <span>
                        {batchSteamGridProgress.status === "complete"
                          ? t("settings.librarySection.sgdbCompleted", {
                              heroes: batchSteamGridProgress.downloaded_heroes,
                              logos: batchSteamGridProgress.downloaded_logos,
                              skipped: batchSteamGridProgress.skipped_count,
                            })
                          : t("settings.librarySection.sgdbCancelled")}
                      </span>
                    </div>
                  )}
              </div>
            )}
          </section>
        </>
      )}

      {/* ================= SUB-TAB: EJECUTABLES PC ================= */}
      {subTab === "pcexe" && (
        <section className="settings-card settings-card--wide" id="settings-pcexe">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.tabs.pcexe")}</h3>
              <p>{t("settings.emulators.pcexe.hint")}</p>
            </div>
            <div className="settings-row" style={{ alignItems: "center" }}>
              {pcGames.length > 0 && (
                <input
                  type="search"
                  className="settings-input settings-pcexe-search"
                  value={pcFilter}
                  onChange={(e) => setPcFilter(e.target.value)}
                  placeholder={t("settings.librarySection.filterPcGames", "Filtrar juegos de PC...")}
                  aria-label={t("settings.librarySection.filterPcGames", "Filtrar juegos de PC...")}
                />
              )}
              <button
                type="button"
                className="settings-btn-add"
                disabled={pcBusy === "__add__"}
                onClick={handleAddManualPcGame}
              >
                {t("settings.librarySection.addPcGameBtn", "+ Agregar juego")}
              </button>
            </div>
          </div>

          {pendingManualExe && (
            <div
              className="settings-card"
              style={{
                marginBottom: "14px",
                padding: "14px",
                border: "1px solid rgba(255, 255, 255, 0.14)",
                background: "rgba(255, 255, 255, 0.04)",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ fontSize: "12px", opacity: 0.78, wordBreak: "break-all" }}>
                  <strong>Ruta:</strong> {pendingManualExe}
                </div>
                <div className="settings-row" style={{ gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                  <input
                    type="text"
                    className="settings-input"
                    style={{ flex: "1 1 220px" }}
                    value={pendingManualName}
                    onChange={(e) => setPendingManualName(e.target.value)}
                    placeholder="Nombre del juego"
                    aria-label="Nombre del juego"
                  />
                  <select
                    className="settings-select"
                    style={{ flex: "0 1 220px" }}
                    value={pendingManualPlatform}
                    onChange={(e) => setPendingManualPlatform(e.target.value)}
                    aria-label="Consola"
                  >
                    {allPlatformOptions.map(({ id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="settings-btn-primary"
                    disabled={pcBusy === "__add__"}
                    onClick={handleConfirmAddManualPcGame}
                  >
                    {pcBusy === "__add__" ? "Agregando..." : "Agregar"}
                  </button>
                  <button
                    type="button"
                    className="settings-btn-secondary"
                    disabled={pcBusy === "__add__"}
                    onClick={() => setPendingManualExe(null)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}

          {pcGames.length === 0 ? (
            <p className="settings-empty">{t("settings.emulators.pcexe.empty")}</p>
          ) : filteredPcGames.length === 0 ? (
            <p className="settings-empty">
              {t("settings.librarySection.noPcMatch", "No se encontraron juegos que coincidan.")}
            </p>
          ) : (
            <>
              <ul className="settings-folders">
                {pagedPcGames.map((g) => (
                <li key={g.id} className="settings-folder-item settings-pcexe-item">
                  <div className="settings-pcexe-info">
                    <span className="settings-option-title">
                      {g.display_name || g.name}
                      {g.manual_exe && (
                        <span className="settings-badge-ok" style={{ marginLeft: "8px" }}>
                          Manual
                        </span>
                      )}
                    </span>
                    <span className="settings-folder-path" title={g.rom_path}>
                      {g.rom_path}
                    </span>
                  </div>
                  <div className="settings-row" style={{ alignItems: "center", gap: "8px" }}>
                    <select
                      className="settings-select"
                      style={{ maxWidth: "170px", padding: "6px 10px", fontSize: "12px" }}
                      value={g.platform}
                      disabled={pcBusy === g.id}
                      onChange={(e) => handleChangePlatform(g, e.target.value)}
                      aria-label={`Consola para ${g.display_name || g.name}`}
                    >
                      {!allPlatformOptions.some((o) => o.id === g.platform) && (
                        <option value={g.platform}>{g.platform}</option>
                      )}
                      {allPlatformOptions.map(({ id, label }) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="settings-btn-secondary"
                      disabled={pcBusy === g.id}
                      onClick={() => handleChangePcExe(g)}
                    >
                      {t("settings.emulators.pcexe.change")}
                    </button>
                    {g.manual_exe && (
                      <button
                        type="button"
                        className="settings-btn-delete"
                        disabled={pcBusy === g.id}
                        onClick={() => handleResetPcExe(g)}
                      >
                        {t("settings.emulators.pcexe.reset")}
                      </button>
                    )}
                  </div>
                </li>
              ))}
              </ul>
              {pcTotalPages > 1 && (
                <div
                  className="settings-row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: "12px",
                    paddingTop: "10px",
                    borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                  }}
                >
                  <button
                    type="button"
                    className="settings-btn-secondary"
                    disabled={safePcPage <= 1}
                    onClick={() => setPcPage((p) => Math.max(1, p - 1))}
                  >
                    Anterior
                  </button>
                  <span style={{ fontSize: "12px", opacity: 0.78 }}>
                    Página {safePcPage} de {pcTotalPages} · {filteredPcGames.length} juegos
                  </span>
                  <button
                    type="button"
                    className="settings-btn-secondary"
                    disabled={safePcPage >= pcTotalPages}
                    onClick={() => setPcPage((p) => Math.min(pcTotalPages, p + 1))}
                  >
                    Siguiente
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* ================= SUB-TAB: CONSOLAS Y LOGOS ================= */}
      {subTab === "consoles" && (
        <>
          <section className="settings-card settings-card--wide" id="settings-add-console">
            <div className="settings-card-header">
              <div>
                <h3>Agregar consola personalizada</h3>
                <p>
                  Creá una consola nueva para sistemas de nicho o ROMs que RetroArch no detecte automáticamente.
                  Si ponés extensiones y un core de RetroArch, también se escaneará por nombre de carpeta.
                </p>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div className="settings-row" style={{ gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="text"
                  className="settings-input"
                  style={{ flex: "1 1 200px" }}
                  value={newConsoleName}
                  onChange={(e) => setNewConsoleName(e.target.value)}
                  placeholder="Nombre (ej. Nintendo Wii U, Atari 2600)"
                  aria-label="Nombre de la consola"
                />
                <input
                  type="text"
                  className="settings-input"
                  style={{ flex: "0 1 160px" }}
                  value={newConsoleCompany}
                  onChange={(e) => setNewConsoleCompany(e.target.value)}
                  placeholder="Compañía (ej. Nintendo)"
                  aria-label="Compañía"
                />
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "12px",
                    opacity: 0.85,
                  }}
                >
                  <span>Color</span>
                  <input
                    type="color"
                    value={newConsoleColor}
                    onChange={(e) => setNewConsoleColor(e.target.value)}
                    style={{
                      width: "34px",
                      height: "34px",
                      padding: "2px",
                      borderRadius: "6px",
                      border: "1px solid rgba(255,255,255,0.15)",
                      background: "transparent",
                      cursor: "pointer",
                    }}
                    aria-label="Color de la consola"
                  />
                </label>
              </div>

              <div className="settings-row" style={{ gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="text"
                  className="settings-input"
                  style={{ flex: "1 1 220px" }}
                  value={newConsoleExts}
                  onChange={(e) => setNewConsoleExts(e.target.value)}
                  placeholder="Extensiones ROM opcionales (ej. a26, wua, d88 — vacío = .exe/.lnk)"
                  aria-label="Extensiones de ROM"
                />
                <input
                  type="text"
                  className="settings-input"
                  style={{ flex: "0 1 220px" }}
                  value={newConsoleCore}
                  onChange={(e) => setNewConsoleCore(e.target.value)}
                  placeholder="Core RetroArch opcional (ej. stella — vacío = ejecutable)"
                  aria-label="Core de RetroArch"
                />
                <button
                  type="button"
                  className="settings-btn-primary"
                  disabled={!newConsoleName.trim() || consoleBusy === "__new_console__"}
                  onClick={handleAddCustomConsole}
                >
                  {consoleBusy === "__new_console__" ? "Guardando..." : "+ Agregar consola"}
                </button>
              </div>
            </div>
          </section>

          <section className="settings-card settings-card--wide" id="settings-console-logos">
            <div className="settings-card-header">
              <div>
                <h3>Logos y consolas</h3>
                <p>
                  Cambiá el logo de cualquier consola (como Nintendo Switch 2) eligiendo una imagen PNG, WEBP, JPG o SVG.
                </p>
              </div>
              <input
                type="search"
                className="settings-input settings-pcexe-search"
                value={consoleFilter}
                onChange={(e) => setConsoleFilter(e.target.value)}
                placeholder="Filtrar consolas..."
                aria-label="Filtrar consolas"
              />
            </div>

            <ul className="settings-folders">
              {filteredConsoles.map((c) => {
                const logoUrl = getPlatformLogo(c.id);
                const hasCustomLogo = Boolean(customLogos[c.id]);
                const customMeta = customPlatforms.find((cp) => cp.id === c.id);
                const accent = PLATFORM_COLORS[c.id] || "#6366f1";
                return (
                  <li key={c.id} className="settings-folder-item settings-pcexe-item">
                    <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                      <div
                        style={{
                          width: "52px",
                          height: "34px",
                          borderRadius: "6px",
                          background: "rgba(255,255,255,0.06)",
                          border: `1px solid ${accent}55`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          overflow: "hidden",
                          padding: "3px",
                        }}
                      >
                        {logoUrl ? (
                          <img
                            src={logoUrl}
                            alt={c.label}
                            style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                          />
                        ) : (
                          <span style={{ fontSize: "10px", fontWeight: 700, color: accent }}>
                            {c.id.slice(0, 6)}
                          </span>
                        )}
                      </div>
                      <div className="settings-pcexe-info">
                        <span className="settings-option-title">
                          {c.label}
                          {c.isCustom && (
                            <span className="settings-badge-ok" style={{ marginLeft: "8px" }}>
                              Personalizada
                            </span>
                          )}
                          {hasCustomLogo && (
                            <span className="settings-badge-ok" style={{ marginLeft: "6px", opacity: 0.85 }}>
                              Logo propio
                            </span>
                          )}
                        </span>
                        <span className="settings-folder-path">
                          {c.id} · {getPlatformCompany(c.id)}
                          {customMeta
                            ? ` · ${
                                customMeta.extensions.length > 0
                                  ? customMeta.extensions.map((e) => `.${e}`).join(", ")
                                  : ".exe / .lnk"
                              } · core: ${customMeta.core_name || "pc"}`
                            : ""}
                        </span>
                      </div>
                    </div>

                    <div className="settings-row" style={{ gap: "8px", alignItems: "center" }}>
                      <button
                        type="button"
                        className="settings-btn-secondary"
                        disabled={consoleBusy === c.id}
                        onClick={() => handlePickConsoleLogo(c.id)}
                      >
                        Cambiar logo
                      </button>
                      {hasCustomLogo && (
                        <button
                          type="button"
                          className="settings-btn-secondary"
                          disabled={consoleBusy === c.id}
                          onClick={() => handleClearConsoleLogo(c.id)}
                        >
                          Restaurar
                        </button>
                      )}
                      {c.isCustom && (
                        <button
                          type="button"
                          className="settings-btn-delete"
                          disabled={consoleBusy === c.id}
                          onClick={() => handleDeleteCustomConsole(c.id)}
                        >
                          Eliminar
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
