import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { PLATFORM_CORES } from "../../lib/cores";
import { TitleTooltip } from "../TitleTooltip";
import { GamepadIcon } from "../icons";
import ControllerMappingModal from "../ControllerMappingModal";
import type { EmulatorInfo } from "../../types";
import {
  getEmulatorVersions,
  checkEmulatorUpdates,
  updateEmulator,
  updateAllCores,
  getSettings,
  setAutoUpdateCheck,
  getEdenRequirements,
  openEdenKeysFolder,
  openEdenFirmwareFolder,
  importEdenKeysFrom,
  importEdenFirmwareFrom,
  getEdenDlcStatus,
  openEdenGui,
  installEdenNspFiles,
  listEdenInstalledNsp,
  uninstallEdenNsp,
  getEmulatorsDir,
  setEmulatorsDir,
  openEmulatorsDir,
  type EdenRequirements,
  type EdenDlcStatus,
  type InstalledNspRecord,
  type NspInstallProgress,
  type EmulatorsDirInfo,
} from "../../lib/tauri";

interface EmulatorUpdateProgress {
  id: string;
  stage: "checking" | "downloading" | "extracting" | "installing" | "done" | "error" | string;
  message: string;
  downloaded_bytes: number;
  total_bytes: number | null;
  percent: number | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface EmulationTabProps {
  connectedGamepads: string[];
  uniquePlatforms: string[];
  platformCores: Record<string, string>;
  onPlatformCoreChange: (platform: string, core: string) => void;
  getDefaultCore: (platform: string) => string;
}

export default function EmulationTab({
  connectedGamepads,
  uniquePlatforms,
  platformCores,
  onPlatformCoreChange,
  getDefaultCore,
}: EmulationTabProps) {
  const [mappingModalOpen, setMappingModalOpen] = useState(false);
  const { t } = useTranslation();

  // Emulator updates & Eden management (merged from EmulatorsTab)
  const [infos, setInfos] = useState<EmulatorInfo[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [updatingCores, setUpdatingCores] = useState(false);
  const [progress, setProgress] = useState<EmulatorUpdateProgress | null>(null);
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const autoCheckedOnceRef = useRef(false);
  const showOk = useCallback((msg: string) => {
    setMessageIsError(false);
    setMessage(msg);
  }, []);
  const showErr = useCallback((err: unknown) => {
    setMessageIsError(true);
    setMessage(err instanceof Error ? err.message : String(err));
  }, []);
  const [autoCheck, setAutoCheck] = useState(true);
  const [lastCheck, setLastCheck] = useState<number | null>(null);
  const [edenReqs, setEdenReqs] = useState<EdenRequirements | null>(null);
  const [dlcStatus, setDlcStatus] = useState<EdenDlcStatus | null>(null);
  const [installedNsps, setInstalledNsps] = useState<InstalledNspRecord[]>([]);
  const [nspProgress, setNspProgress] = useState<NspInstallProgress | null>(null);
  const [installingNsp, setInstallingNsp] = useState(false);
  const [emulatorsDir, setEmulatorsDirState] = useState<EmulatorsDirInfo | null>(null);
  const [changingEmuDir, setChangingEmuDir] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<EmulatorUpdateProgress>("emulator-update-progress", (event) => {
      const p = event.payload;
      if (p.stage === "done" || p.stage === "error") {
        setProgress(null);
      } else {
        setProgress(p);
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<NspInstallProgress>("eden-nsp-install-progress", (event) => {
      const p = event.payload;
      if (p.stage === "done") {
        setNspProgress(null);
      } else {
        setNspProgress(p);
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    getEmulatorVersions()
      .then((list) => {
        setInfos(list);
        const missingLatest = list.some((i) => i.installed && !i.latest_version);
        if (missingLatest && !autoCheckedOnceRef.current) {
          autoCheckedOnceRef.current = true;
          setChecking(true);
          checkEmulatorUpdates()
            .then((fresh) => {
              setInfos(fresh);
              return getSettings().catch(() => null);
            })
            .then((s) => {
              if (s) setLastCheck(s.last_emulator_check_secs ?? null);
            })
            .catch(() => {})
            .finally(() => setChecking(false));
        }
      })
      .catch(() => setInfos([]));
    getSettings()
      .then((s) => {
        setAutoCheck(s.auto_update_check ?? true);
        setLastCheck(s.last_emulator_check_secs ?? null);
      })
      .catch(() => {});
    getEmulatorsDir()
      .then(setEmulatorsDirState)
      .catch(() => setEmulatorsDirState(null));
  }, []);

  const refreshEdenReqs = useCallback(() => {
    getEdenRequirements().then(setEdenReqs).catch(() => setEdenReqs(null));
  }, []);

  const refreshDlcStatus = useCallback(() => {
    getEdenDlcStatus().then(setDlcStatus).catch(() => setDlcStatus(null));
    listEdenInstalledNsp().then(setInstalledNsps).catch(() => setInstalledNsps([]));
  }, []);

  const edenInstalled = Boolean(infos?.some((i) => i.id === "eden" && i.installed));
  const edenInfo = infos?.find((i) => i.id === "eden");

  useEffect(() => {
    if (edenInstalled) {
      refreshEdenReqs();
      refreshDlcStatus();
    } else {
      setEdenReqs(null);
      setDlcStatus(null);
    }
  }, [edenInstalled, refreshEdenReqs, refreshDlcStatus]);

  const handleSelectEdenFolder = useCallback(
    async (kind: "keys" | "firmware") => {
      setMessage("");
      try {
        const dir = await openDialog({
          directory: true,
          multiple: false,
          title: t("settings.emulators.edenKeys.selectFolder"),
        });
        if (typeof dir !== "string" || !dir) return;
        const reqs =
          kind === "keys" ? await importEdenKeysFrom(dir) : await importEdenFirmwareFrom(dir);
        setEdenReqs(reqs);
      } catch (e) {
        showErr(e);
      }
    },
    [t, showErr]
  );

  const handleInstallNspFiles = useCallback(
    async (kind: "update" | "dlc") => {
      setMessage("");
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

        setInstallingNsp(true);
        const res = await installEdenNspFiles(files);
        refreshDlcStatus();
        const label = kind === "update" ? "actualización" : "DLC";
        const summary = `Instalado${res.installed.length > 1 ? "s" : ""} ${res.installed.length} paquete${res.installed.length > 1 ? "s" : ""} de ${label} (${res.total_ncas} NCA · ${formatBytes(res.total_bytes)}) directo en la NAND.`;
        if (res.warnings.length > 0) {
          showOk(`${summary} Aviso: ${res.warnings[0]}`);
        } else {
          showOk(summary);
        }
      } catch (e) {
        showErr(e);
      } finally {
        setInstallingNsp(false);
        setNspProgress(null);
      }
    },
    [refreshDlcStatus, showOk, showErr]
  );

  const handleUninstallNsp = useCallback(
    async (record: InstalledNspRecord) => {
      setMessage("");
      try {
        const remaining = await uninstallEdenNsp(record.id);
        setInstalledNsps(remaining);
        getEdenDlcStatus().then(setDlcStatus).catch(() => {});
        showOk(`Desinstalado: ${record.file_name}`);
      } catch (e) {
        showErr(e);
      }
    },
    [showOk, showErr]
  );

  const handleOpenEdenGui = useCallback(async () => {
    setMessage("");
    try {
      showOk(await openEdenGui());
    } catch (e) {
      showErr(e);
    }
  }, [showOk, showErr]);

  const handleChangeEmulatorsDir = useCallback(async () => {
    setMessage("");
    try {
      const picked = await openDialog({
        directory: true,
        multiple: false,
        title: "Seleccionar carpeta de emuladores",
      });
      if (typeof picked !== "string" || !picked) return;
      setChangingEmuDir(true);
      const updated = await setEmulatorsDir(picked, true);
      setEmulatorsDirState(updated);
      const fresh = await getEmulatorVersions().catch(() => null);
      if (fresh) setInfos(fresh);
      refreshEdenReqs();
      refreshDlcStatus();
      showOk(`Carpeta de emuladores actualizada a: ${updated.path}`);
    } catch (e) {
      showErr(e);
    } finally {
      setChangingEmuDir(false);
    }
  }, [refreshEdenReqs, refreshDlcStatus, showOk, showErr]);

  const handleResetEmulatorsDir = useCallback(async () => {
    setMessage("");
    try {
      setChangingEmuDir(true);
      const updated = await setEmulatorsDir(null, true);
      setEmulatorsDirState(updated);
      const fresh = await getEmulatorVersions().catch(() => null);
      if (fresh) setInfos(fresh);
      refreshEdenReqs();
      refreshDlcStatus();
      showOk(`Carpeta de emuladores restablecida a: ${updated.path}`);
    } catch (e) {
      showErr(e);
    } finally {
      setChangingEmuDir(false);
    }
  }, [refreshEdenReqs, refreshDlcStatus, showOk, showErr]);

  const handleCheck = useCallback(async () => {
    setChecking(true);
    setMessage("");
    try {
      const res = await checkEmulatorUpdates();
      setInfos(res);
      const s = await getSettings().catch(() => null);
      if (s) setLastCheck(s.last_emulator_check_secs ?? null);
    } catch (e) {
      showErr(e);
    } finally {
      setChecking(false);
    }
  }, [showErr]);

  const handleUpdate = useCallback(async (id: string) => {
    setUpdatingId(id);
    setMessage("");
    setProgress({
      id,
      stage: "checking",
      message: "Preparando actualización...",
      downloaded_bytes: 0,
      total_bytes: null,
      percent: null,
    });
    try {
      const msg = await updateEmulator(id);
      showOk(msg);
      setInfos(await getEmulatorVersions());
    } catch (e) {
      showErr(e);
    } finally {
      setUpdatingId(null);
      setProgress(null);
    }
  }, [showOk, showErr]);

  const handleUpdateCores = useCallback(async () => {
    setUpdatingCores(true);
    setMessage("");
    setProgress({
      id: "cores",
      stage: "downloading",
      message: "Preparando actualización de cores...",
      downloaded_bytes: 0,
      total_bytes: null,
      percent: null,
    });
    try {
      const updated = await updateAllCores();
      showOk(`${updated.length} ${t("settings.emulators.coresUpdated")}`);
    } catch (e) {
      showErr(e);
    } finally {
      setUpdatingCores(false);
      setProgress(null);
    }
  }, [t, showOk, showErr]);

  const handleAutoCheck = useCallback(async (enabled: boolean) => {
    setAutoCheck(enabled);
    try {
      await setAutoUpdateCheck(enabled);
    } catch (e) {
      setAutoCheck(!enabled);
      showErr(e);
    }
  }, [showErr]);

  const lastCheckLabel =
    lastCheck && lastCheck > 0
      ? new Date(lastCheck * 1000).toLocaleString()
      : t("settings.emulators.neverChecked");

  const edenNeedsAttention = Boolean(
    edenReqs && (!edenReqs.has_prod_keys || !edenReqs.has_firmware)
  );

  return (
    <div className="settings-tab-panel">
      <div className="settings-panel-header">
        <h2 className="title-with-tooltip">
          <span>{t("settings.emulation.panelTitle")}</span>
          <TitleTooltip text={t("settings.emulation.panelDesc")} />
        </h2>
      </div>

      {/* Mandos y Gamepads Conectados */}
      <section className="settings-card highlight settings-card--wide" id="settings-gamepads">
        <div className="settings-card-header">
          <div>
            <h3>{t("settings.emulation.padsTitle")}</h3>
            <p>{t("settings.emulation.padHint")}</p>
          </div>
          <button
            type="button"
            className="settings-btn-primary"
            onClick={() => setMappingModalOpen(true)}
          >
            {t("settings.emulation.customizeMapping")}
          </button>
        </div>

        <div className="settings-gamepad-box">
          {connectedGamepads.length > 0 ? (
            <div className="settings-gamepad-list">
              {connectedGamepads.map((name, i) => (
                <div key={i} className="settings-gamepad-item">
                  <span className="settings-gamepad-icon">
                    <GamepadIcon />
                  </span>
                  <div>
                    <span className="settings-gamepad-name">{name}</span>
                    <span className="settings-badge-ok">{t("settings.emulation.padActive")}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="settings-gamepad-empty">
              <span className="settings-gamepad-icon-muted">
                <GamepadIcon />
              </span>
              <p>{t("settings.emulation.padEmpty")}</p>
            </div>
          )}
        </div>
      </section>

      {/* Emuladores y Actualizaciones (fusionado desde EmulatorsTab) */}
      <section className="settings-card settings-card--wide" id="settings-emulators-list">
        <div className="settings-card-header" id="settings-emulators-check">
          <div>
            <h3>{t("settings.tabs.emulators")}</h3>
            <p>
              {t("settings.emulators.lastCheck")}: {lastCheckLabel}
            </p>
          </div>
          <div className="settings-row" id="settings-emulators-cores">
            <button
              type="button"
              className="settings-btn-secondary"
              onClick={handleCheck}
              disabled={checking}
            >
              {checking ? t("settings.emulators.checking") : t("settings.emulators.checkNow")}
            </button>
            <button
              type="button"
              className="settings-btn-secondary"
              onClick={handleUpdateCores}
              disabled={updatingCores || updatingId !== null}
            >
              {updatingCores
                ? t("settings.emulators.updatingCores")
                : t("settings.emulators.updateCores")}
            </button>
          </div>
        </div>

        <div className="settings-row-option" id="settings-emulators-dir">
          <div>
            <span className="settings-option-title">Carpeta de emuladores</span>
            <p className="settings-option-desc">
              Dónde se guardan RetroArch, Eden, RPCS3, Azahar y la NAND de Switch. Al cambiarla se
              copian automáticamente los emuladores ya instalados.
            </p>
            {emulatorsDir && (
              <p className="settings-hint" style={{ marginTop: "4px" }}>
                <code style={{ userSelect: "text" }}>{emulatorsDir.path}</code>
              </p>
            )}
          </div>
          <div className="settings-row">
            <button
              type="button"
              className="settings-btn-secondary"
              onClick={handleChangeEmulatorsDir}
              disabled={changingEmuDir || updatingId !== null || updatingCores}
            >
              {changingEmuDir ? "Moviendo..." : "Cambiar carpeta"}
            </button>
            <button
              type="button"
              className="settings-btn-secondary"
              onClick={() => openEmulatorsDir().catch(showErr)}
              disabled={changingEmuDir}
            >
              Abrir carpeta
            </button>
            {emulatorsDir?.is_custom && (
              <button
                type="button"
                className="settings-btn-secondary"
                onClick={handleResetEmulatorsDir}
                disabled={changingEmuDir || updatingId !== null || updatingCores}
              >
                Restablecer
              </button>
            )}
          </div>
        </div>

        <div className="settings-divider" />

        <div className="settings-row-option">
          <div>
            <span className="settings-option-title">{t("settings.emulators.autoCheck")}</span>
            <p className="settings-option-desc">{t("settings.emulators.autoCheckDesc")}</p>
          </div>
          <label className="settings-toggle">
            <input
              type="checkbox"
              checked={autoCheck}
              onChange={(e) => handleAutoCheck(e.target.checked)}
              aria-label={t("settings.emulators.autoCheck")}
            />
            <span className="settings-toggle-slider" />
          </label>
        </div>

        <div className="settings-divider" />

        {infos === null ? (
          <p className="settings-hint">{t("common.loading")}</p>
        ) : (
          <div className="settings-emulator-list">
            {infos.map((info) => (
              <div className="settings-emulator-row" key={info.id}>
                <div>
                  <span className="settings-option-title">{info.display_name}</span>
                  <p className="settings-option-desc">
                    {t("settings.emulators.installed")}:{" "}
                    {info.installed
                      ? (info.installed_version ?? t("settings.emulators.unknownVersion"))
                      : t("settings.emulators.notInstalled")}
                    {" • "}
                    {t("settings.emulators.latest")}:{" "}
                    {info.latest_version ?? t("settings.emulators.unknownVersion")}
                  </p>
                </div>
                <div className="settings-row" style={{ alignItems: "center" }}>
                  {!info.installed ? (
                    <span className="settings-badge-muted">
                      {t("settings.emulators.notInstalled", { defaultValue: "No instalado" })}
                    </span>
                  ) : info.update_available ? (
                    <span className="settings-badge-warn">
                      {t("settings.emulators.updateAvailable")}
                    </span>
                  ) : info.installed_version && info.latest_version ? (
                    <span className="settings-badge-ok">{t("settings.emulators.upToDate")}</span>
                  ) : !info.latest_version ? (
                    <span className="settings-badge-muted">Sin comprobar</span>
                  ) : (
                    <span className="settings-badge-muted">Versión local desconocida</span>
                  )}
                  {info.installed && (
                    <button
                      type="button"
                      className={info.update_available ? "settings-btn-primary" : "settings-btn-secondary"}
                      onClick={() => handleUpdate(info.id)}
                      disabled={updatingId !== null || updatingCores}
                    >
                      {updatingId === info.id
                        ? t("settings.emulators.updating")
                        : t("settings.emulators.update")}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {progress && (
          <div className="settings-update-progress" role="status" aria-live="polite">
            <div className="settings-update-progress-header">
              <span className="settings-update-progress-label">{progress.message}</span>
              <span className="settings-update-progress-meta">
                {progress.id === "cores" && progress.total_bytes
                  ? `${progress.downloaded_bytes} / ${progress.total_bytes}${
                      progress.percent != null ? ` • ${Math.round(progress.percent)}%` : ""
                    }`
                  : progress.stage === "downloading" && progress.downloaded_bytes > 0
                    ? progress.total_bytes
                      ? `${formatBytes(progress.downloaded_bytes)} / ${formatBytes(progress.total_bytes)} • ${Math.round(progress.percent ?? 0)}%`
                      : formatBytes(progress.downloaded_bytes)
                    : progress.percent != null
                      ? `${Math.round(progress.percent)}%`
                      : "Procesando..."}
              </span>
            </div>
            <div className="settings-update-progress-track">
              <div
                className={`settings-update-progress-fill${
                  progress.percent == null ? " indeterminate" : ""
                }`}
                style={
                  progress.percent != null
                    ? { width: `${Math.min(100, Math.max(2, progress.percent))}%` }
                    : undefined
                }
              />
            </div>
          </div>
        )}

        {message && (
          <p
            className={`settings-feedback ${messageIsError ? "error" : "success"}`}
            id="settings-emulators-message"
          >
            {message}
          </p>
        )}
      </section>

      {/* Eden (Switch): Keys, Firmware y DLC en bloque colapsable */}
      {edenInstalled && (
        <details
          className="settings-card settings-card--wide settings-advanced-details"
          id="settings-emulators-eden-dlc"
          open={edenNeedsAttention}
        >
          <summary className="settings-advanced-summary">
            <div>
              <h3>Eden (Nintendo Switch) — Keys, Firmware & DLC</h3>
              <p className="settings-option-desc">{t("settings.emulators.edenDlc.subtitle")}</p>
            </div>
            {edenNeedsAttention ? (
              <span className="settings-badge-warn">{t("settings.emulators.edenKeys.missing")}</span>
            ) : (
              <span className="settings-badge-ok">{t("settings.emulators.edenKeys.ready")}</span>
            )}
          </summary>

          <div className="settings-advanced-body">
            {edenInfo?.exe_path && (
              <p className="settings-hint">
                {t("settings.emulators.edenKeys.inUse")}:{" "}
                <code style={{ userSelect: "text" }}>{edenInfo.exe_path}</code>
              </p>
            )}
            <p className="settings-hint" style={{ marginTop: "6px" }}>
              {t("settings.emulators.edenKeys.inUseDesc")}
            </p>
            <p className="settings-hint" style={{ marginTop: "4px" }}>
              {t("settings.emulators.edenKeys.miiNote")}
            </p>

            {edenReqs && (
              <>
                <div className="settings-divider" />
                <div className="settings-row-option">
                  <div>
                    <span className="settings-option-title">
                      {t("settings.emulators.edenKeys.prodKeys")}{" "}
                      {edenReqs.has_prod_keys ? (
                        <span className="settings-badge-ok">{t("settings.emulators.edenKeys.ready")}</span>
                      ) : (
                        <span className="settings-badge-warn">{t("settings.emulators.edenKeys.missing")}</span>
                      )}
                    </span>
                    <p className="settings-option-desc">
                      <code style={{ userSelect: "text" }}>{edenReqs.keys_dir}</code>
                    </p>
                  </div>
                  <div className="settings-row">
                    <button
                      type="button"
                      className="settings-btn-secondary"
                      onClick={() => handleSelectEdenFolder("keys")}
                    >
                      {t("settings.emulators.edenKeys.selectFolder")}
                    </button>
                    <button
                      type="button"
                      className="settings-btn-secondary"
                      onClick={() => openEdenKeysFolder().then(refreshEdenReqs).catch(() => {})}
                    >
                      {t("settings.emulators.edenKeys.openFolder")}
                    </button>
                  </div>
                </div>

                <div className="settings-divider" />

                <div className="settings-row-option">
                  <div>
                    <span className="settings-option-title">
                      {t("settings.emulators.edenKeys.firmware")}{" "}
                      {edenReqs.has_firmware ? (
                        <span className="settings-badge-ok">{t("settings.emulators.edenKeys.ready")}</span>
                      ) : (
                        <span className="settings-badge-warn">{t("settings.emulators.edenKeys.missing")}</span>
                      )}
                    </span>
                    <p className="settings-option-desc">
                      <code style={{ userSelect: "text" }}>{edenReqs.firmware_dir}</code>
                    </p>
                  </div>
                  <div className="settings-row">
                    <button
                      type="button"
                      className="settings-btn-secondary"
                      onClick={() => handleSelectEdenFolder("firmware")}
                    >
                      {t("settings.emulators.edenKeys.selectFolder")}
                    </button>
                    <button
                      type="button"
                      className="settings-btn-secondary"
                      onClick={() =>
                        openEdenFirmwareFolder().then(refreshEdenReqs).catch(() => {})
                      }
                    >
                      {t("settings.emulators.edenKeys.openFolderFirmware")}
                    </button>
                  </div>
                </div>
              </>
            )}

            <div className="settings-divider" />

            <h4>{t("settings.emulators.edenDlc.title")}</h4>
            {dlcStatus === null ? (
              <p className="settings-hint">{t("common.loading")}</p>
            ) : (
              <>
                <p className="settings-option-desc" style={{ marginTop: "6px" }}>
                  <strong>
                    {dlcStatus.installed_entries} archivos NCA en NAND
                  </strong>
                  {" • "}
                  {installedNsps.length} paquete{installedNsps.length === 1 ? "" : "s"} instalado
                  {installedNsps.length === 1 ? "" : "s"} desde NewGame+
                </p>
                <p className="settings-hint">
                  Instalación directa de archivos <code>.nsp</code> (updates y DLC) sin abrir Eden:
                  extrae los NCA en la NAND y registra las claves usando tu <code>prod.keys</code>.
                  Para formatos comprimidos (<code>.nsz</code>/<code>.xci</code>) podés usar el
                  botón de Eden.
                </p>

                {nspProgress && (
                  <div className="settings-progress-box" role="status" aria-live="polite">
                    <div className="settings-progress-header">
                      <span>
                        Instalando ({nspProgress.file_index + 1}/{nspProgress.total_files}):{" "}
                        {nspProgress.file_name}
                      </span>
                      <span>
                        {formatBytes(nspProgress.bytes_done)} / {formatBytes(nspProgress.bytes_total)}{" "}
                        ({nspProgress.percent}%)
                      </span>
                    </div>
                    <div className="settings-progress-track">
                      <div
                        className="settings-progress-fill"
                        style={{ width: `${nspProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {(() => {
                  const installedUpdates = installedNsps.filter((r) => r.kind === "update");
                  const installedDlcs = installedNsps.filter((r) => r.kind !== "update");
                  const renderNspRows = (items: InstalledNspRecord[], emptyText: string) =>
                    items.length === 0 ? (
                      <p className="settings-hint" style={{ marginTop: "6px" }}>
                        {emptyText}
                      </p>
                    ) : (
                      <div className="settings-nsp-list">
                        {items.map((rec) => (
                          <div key={rec.id} className="settings-nsp-row">
                            <span className={`settings-nsp-badge settings-nsp-badge--${rec.kind}`}>
                              {rec.kind === "update"
                                ? "UPDATE"
                                : rec.kind === "dlc"
                                  ? "DLC"
                                  : rec.kind === "base"
                                    ? "BASE"
                                    : "NSP"}
                            </span>
                            <div className="settings-nsp-info">
                              <span className="settings-nsp-name" title={rec.file_name}>
                                {rec.file_name}
                              </span>
                              <span className="settings-nsp-meta">
                                {rec.title_id ? `${rec.title_id} • ` : ""}
                                {rec.nca_count} NCA • {formatBytes(rec.total_bytes)}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="settings-btn-secondary"
                              onClick={() => handleUninstallNsp(rec)}
                              disabled={installingNsp}
                            >
                              Desinstalar
                            </button>
                          </div>
                        ))}
                      </div>
                    );

                  return (
                    <>
                      <div className="settings-nsp-section">
                        <div className="settings-nsp-section-head">
                          <div>
                            <span className="settings-option-title">
                              Actualizaciones (Updates){" "}
                              <span className="settings-nsp-count">{installedUpdates.length}</span>
                            </span>
                            <p className="settings-option-desc">
                              Parches de versión para tus juegos de Nintendo Switch.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="settings-btn-primary"
                            onClick={() => handleInstallNspFiles("update")}
                            disabled={installingNsp}
                          >
                            {installingNsp ? "Instalando..." : "Instalar Update (.nsp)"}
                          </button>
                        </div>
                        {renderNspRows(
                          installedUpdates,
                          "No hay actualizaciones instaladas desde NewGame+."
                        )}
                      </div>

                      <div className="settings-divider" />

                      <div className="settings-nsp-section">
                        <div className="settings-nsp-section-head">
                          <div>
                            <span className="settings-option-title">
                              Contenido descargable (DLC){" "}
                              <span className="settings-nsp-count">{installedDlcs.length}</span>
                            </span>
                            <p className="settings-option-desc">
                              Expansiones y paquetes adicionales (.nsp). Podés seleccionar varios a
                              la vez.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="settings-btn-primary"
                            onClick={() => handleInstallNspFiles("dlc")}
                            disabled={installingNsp}
                          >
                            {installingNsp ? "Instalando..." : "Instalar DLC (.nsp)"}
                          </button>
                        </div>
                        {renderNspRows(installedDlcs, "No hay DLCs instalados desde NewGame+.")}
                      </div>
                    </>
                  );
                })()}

                <div className="settings-row" style={{ marginTop: "14px" }}>
                  <button
                    type="button"
                    className="settings-btn-secondary"
                    onClick={handleOpenEdenGui}
                    disabled={installingNsp}
                  >
                    Abrir Eden (.nsz / .xci)
                  </button>
                  <button
                    type="button"
                    className="settings-btn-secondary"
                    onClick={refreshDlcStatus}
                    disabled={installingNsp}
                  >
                    {t("settings.emulators.edenKeys.recheck")}
                  </button>
                </div>
              </>
            )}
          </div>
        </details>
      )}

      {/* Asignación de Cores por Plataforma */}
      <section className="settings-card settings-card--wide" id="settings-platform-cores">
        <h3>{t("settings.emulation.coresTitle")}</h3>
        {uniquePlatforms.length > 0 ? (
          <>
            <p className="settings-hint settings-card-intro">
              {t("settings.emulation.coresDesc")}
            </p>
            <div className="settings-platform-cores">
              {uniquePlatforms.map((platform) => {
                const options = PLATFORM_CORES[platform] || [getDefaultCore(platform)];
                return (
                  <div key={platform} className="settings-platform-row">
                    <span className="settings-platform-name">{platform}</span>
                    <select
                      className="settings-platform-select"
                      aria-label={`${t("settings.emulation.coresTitle")}: ${platform}`}
                      value={platformCores[platform] || getDefaultCore(platform)}
                      onChange={(e) => onPlatformCoreChange(platform, e.target.value)}
                    >
                      {options.map((core) => (
                        <option key={core} value={core}>
                          {core}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <p className="settings-hint">{t("settings.emulation.coresEmpty")}</p>
        )}
      </section>

      <ControllerMappingModal
        isOpen={mappingModalOpen}
        onClose={() => setMappingModalOpen(false)}
      />
    </div>
  );
}
