import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { PLATFORM_CORES } from "../../lib/cores";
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
  stageEdenUpdateFiles,
  openEdenGui,
  type EdenRequirements,
  type EdenDlcStatus,
} from "../../lib/tauri";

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
  const [message, setMessage] = useState("");
  const [autoCheck, setAutoCheck] = useState(true);
  const [lastCheck, setLastCheck] = useState<number | null>(null);
  const [edenReqs, setEdenReqs] = useState<EdenRequirements | null>(null);
  const [dlcStatus, setDlcStatus] = useState<EdenDlcStatus | null>(null);

  useEffect(() => {
    getEmulatorVersions().then(setInfos).catch(() => setInfos([]));
    getSettings()
      .then((s) => {
        setAutoCheck(s.auto_update_check ?? true);
        setLastCheck(s.last_emulator_check_secs ?? null);
      })
      .catch(() => {});
  }, []);

  const refreshEdenReqs = useCallback(() => {
    getEdenRequirements().then(setEdenReqs).catch(() => setEdenReqs(null));
  }, []);

  const refreshDlcStatus = useCallback(() => {
    getEdenDlcStatus().then(setDlcStatus).catch(() => setDlcStatus(null));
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
        setMessage(e instanceof Error ? e.message : String(e));
      }
    },
    [t]
  );

  const handleSelectDlcFiles = useCallback(async () => {
    setMessage("");
    try {
      const picked = await openDialog({
        directory: false,
        multiple: true,
        title: t("settings.emulators.edenDlc.selectFiles"),
        filters: [{ name: "Switch update/DLC", extensions: ["nsp", "xci"] }],
      });
      const files = Array.isArray(picked) ? picked : picked ? [picked] : [];
      if (files.length === 0) return;
      setDlcStatus(await stageEdenUpdateFiles(files));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }, [t]);

  const handleOpenEdenGui = useCallback(async () => {
    setMessage("");
    try {
      setMessage(await openEdenGui());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const handleCheck = useCallback(async () => {
    setChecking(true);
    setMessage("");
    try {
      const res = await checkEmulatorUpdates();
      setInfos(res);
      const s = await getSettings().catch(() => null);
      if (s) setLastCheck(s.last_emulator_check_secs ?? null);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  }, []);

  const handleUpdate = useCallback(async (id: string) => {
    setUpdatingId(id);
    setMessage("");
    try {
      const msg = await updateEmulator(id);
      setMessage(msg);
      setInfos(await getEmulatorVersions());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setUpdatingId(null);
    }
  }, []);

  const handleUpdateCores = useCallback(async () => {
    setUpdatingCores(true);
    setMessage("");
    try {
      const updated = await updateAllCores();
      setMessage(`${updated.length} ${t("settings.emulators.coresUpdated")}`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setUpdatingCores(false);
    }
  }, [t]);

  const handleAutoCheck = useCallback(async (enabled: boolean) => {
    setAutoCheck(enabled);
    try {
      await setAutoUpdateCheck(enabled);
    } catch (e) {
      setAutoCheck(!enabled);
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }, []);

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
        <h2>{t("settings.emulation.panelTitle")}</h2>
        <p>{t("settings.emulation.panelDesc")}</p>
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
                  {info.update_available ? (
                    <span className="settings-badge-warn">
                      {t("settings.emulators.updateAvailable")}
                    </span>
                  ) : (
                    <span className="settings-badge-ok">{t("settings.emulators.upToDate")}</span>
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

        {message && (
          <p className="settings-feedback success" id="settings-emulators-message">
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
                    {t("settings.emulators.edenDlc.installed", {
                      count: dlcStatus.installed_entries,
                    })}
                  </strong>
                  {" • "}
                  {t("settings.emulators.edenDlc.staged", { count: dlcStatus.staging_count })}{" "}
                  <code style={{ userSelect: "text" }}>{dlcStatus.staging_dir}</code>
                </p>
                <ol className="settings-steps-list">
                  <li>{t("settings.emulators.edenDlc.step1")}</li>
                  <li>{t("settings.emulators.edenDlc.step2")}</li>
                  <li>{t("settings.emulators.edenDlc.step3")}</li>
                  <li>{t("settings.emulators.edenDlc.step4")}</li>
                </ol>
                <p className="settings-hint">{t("settings.emulators.edenDlc.mergedNote")}</p>
                <div className="settings-row" style={{ marginTop: "12px" }}>
                  <button
                    type="button"
                    className="settings-btn-secondary"
                    onClick={handleSelectDlcFiles}
                  >
                    {t("settings.emulators.edenDlc.selectFiles")}
                  </button>
                  <button
                    type="button"
                    className="settings-btn-secondary"
                    onClick={handleOpenEdenGui}
                  >
                    {t("settings.emulators.edenDlc.openEden")}
                  </button>
                  <button
                    type="button"
                    className="settings-btn-secondary"
                    onClick={refreshDlcStatus}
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
