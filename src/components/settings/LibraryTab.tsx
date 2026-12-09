import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { Game, SortKey } from "../../types";
import {
  getGames,
  associatePcExe,
  clearPcExe,
  addManualPcGame,
  type LocalVideoStats,
  type BatchScrapeProgressEvent,
  type SteamGridBatchProgressEvent,
} from "../../lib/tauri";
import { CloseIcon } from "../icons";

export type LibrarySubTab = "general" | "media" | "pcexe";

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

  useEffect(() => {
    getGames()
      .then((g) => setPcGames(g.filter((x) => x.platform === "PC")))
      .catch(() => setPcGames([]));
  }, []);

  const filteredPcGames = useMemo(() => {
    const q = pcFilter.trim().toLowerCase();
    if (!q) return pcGames;
    return pcGames.filter(
      (g) =>
        (g.display_name || g.name).toLowerCase().includes(q) ||
        g.rom_path.toLowerCase().includes(q)
    );
  }, [pcGames, pcFilter]);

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
        title: t("settings.librarySection.addPcGameTitle", "Seleccionar ejecutable del juego de PC"),
        filters: [{ name: "Executable", extensions: ["exe", "lnk", "bat", "cmd"] }],
      });
      if (!picked || Array.isArray(picked)) return;
      setPcBusy("__add__");
      const added = await addManualPcGame(picked);
      setPcGames((prev) =>
        [added, ...prev].sort((a, b) =>
          (a.display_name || a.name).localeCompare(b.display_name || b.name)
        )
      );
    } catch (e) {
      console.error("Failed to add manual PC game:", e);
      window.dispatchEvent(new CustomEvent("app-error", { detail: String(e) }));
    } finally {
      setPcBusy(null);
    }
  }

  return (
    <div className="settings-tab-panel">
      <div className="settings-panel-header">
        <h2>{t("settings.librarySection.header")}</h2>
        <p>{t("settings.librarySection.headerDesc")}</p>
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

          {pcGames.length === 0 ? (
            <p className="settings-empty">{t("settings.emulators.pcexe.empty")}</p>
          ) : filteredPcGames.length === 0 ? (
            <p className="settings-empty">
              {t("settings.librarySection.noPcMatch", "No se encontraron juegos que coincidan.")}
            </p>
          ) : (
            <ul className="settings-folders">
              {filteredPcGames.map((g) => (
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
                  <div className="settings-row">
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
          )}
        </section>
      )}
    </div>
  );
}
