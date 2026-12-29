import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Game } from "../../types";
import { TitleTooltip } from "../TitleTooltip";
import pkg from "../../../package.json";
import { useAppUpdater } from "../../hooks/useAppUpdater";

function formatUpdateBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface SystemTabProps {
  currentProfile: string;
  profiles: string[];
  handleSwitchProfile: (name: string) => void;
  requestDeleteProfile: (name: string) => void;
  handleRenameProfile?: (oldName: string, newName: string) => void;
  newProfileName: string;
  setNewProfileName: (name: string) => void;
  handleCreateProfile: () => void;
  games: Game[];
  uniquePlatforms: string[];
  folders: string[];
  errorLogs: string | null;
  copiedLog: boolean;
  handleToggleLogs: () => void;
  handleCopyLogs: () => void;
  onOpenOnboarding?: () => void;
}

export default function SystemTab({
  currentProfile,
  profiles,
  handleSwitchProfile,
  requestDeleteProfile,
  handleRenameProfile,
  newProfileName,
  setNewProfileName,
  handleCreateProfile,
  games,
  uniquePlatforms,
  folders,
  errorLogs,
  copiedLog,
  handleToggleLogs,
  handleCopyLogs,
  onOpenOnboarding,
}: SystemTabProps) {
  const { t } = useTranslation();
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const appUpdater = useAppUpdater();

  const startRenaming = () => {
    setRenameValue(currentProfile);
    setIsRenaming(true);
  };

  const confirmRename = () => {
    if (renameValue.trim() && renameValue.trim() !== currentProfile) {
      handleRenameProfile?.(currentProfile, renameValue.trim());
    }
    setIsRenaming(false);
  };

  return (
    <div className="settings-tab-panel">
      <div className="settings-panel-header">
        <h2 className="title-with-tooltip">
          <span>{t("settings.systemPanel.panelTitle")}</span>
          <TitleTooltip text={t("settings.systemPanel.panelDesc")} />
        </h2>
      </div>

      {/* Perfil Actual y Gestión (fusionado desde ProfilesTab) */}
      <section className="settings-card" id="settings-profiles">
        <h3>{t("settings.profiles.activeProfile")}</h3>
        {isRenaming ? (
          <div className="settings-profile-row">
            <input
              type="text"
              className="settings-input"
              aria-label={t("settings.profiles.renameProfilePh")}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") confirmRename();
                if (e.key === "Escape") setIsRenaming(false);
              }}
              autoFocus
            />
            <button type="button" className="settings-btn-add" onClick={confirmRename}>
              {t("settings.profiles.saveName", "Guardar")}
            </button>
            <button
              type="button"
              className="settings-btn-secondary"
              onClick={() => setIsRenaming(false)}
            >
              {t("settings.profiles.cancel", "Cancelar")}
            </button>
          </div>
        ) : (
          <div className="settings-profile-row">
            <select
              className="settings-profile-select"
              aria-label={t("settings.profiles.activeProfile")}
              value={currentProfile}
              onChange={(e) => handleSwitchProfile(e.target.value)}
            >
              {profiles.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            {handleRenameProfile && (
              <button
                type="button"
                className="settings-btn-secondary"
                onClick={startRenaming}
                title={t("settings.profiles.renameProfile", "Renombrar Perfil")}
              >
                {t("settings.profiles.renameProfile", "Renombrar")}
              </button>
            )}
            {profiles.length > 1 && (
              <button
                type="button"
                className="settings-btn-delete"
                onClick={() => requestDeleteProfile(currentProfile)}
                title={t("settings.profiles.deleteProfileTitle")}
              >
                {t("settings.profiles.deleteProfile")}
              </button>
            )}
          </div>
        )}

        <div className="settings-divider" />

        <h3>{t("settings.profiles.createProfile")}</h3>
        <div className="settings-input-row" style={{ marginTop: "12px" }}>
          <input
            type="text"
            aria-label={t("settings.profiles.newProfilePh")}
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreateProfile();
            }}
            placeholder={t("settings.profiles.newProfilePh")}
            className="settings-input"
          />
          <button type="button" onClick={handleCreateProfile} className="settings-btn-add">
            {t("settings.profiles.createBtn")}
          </button>
        </div>
      </section>

      {/* Estadísticas del Perfil */}
      <section className="settings-card" id="settings-stats">
        <h3>{t("settings.profiles.statsTitle")}</h3>
        <div className="settings-stats-grid">
          <div className="settings-stat-item">
            <span className="settings-stat-val">{games.length}</span>
            <span className="settings-stat-label">{t("settings.profiles.statGames")}</span>
          </div>
          <div className="settings-stat-item">
            <span className="settings-stat-val">
              {games.filter((g) => g.favorite).length}
            </span>
            <span className="settings-stat-label">{t("settings.profiles.statFavs")}</span>
          </div>
          <div className="settings-stat-item">
            <span className="settings-stat-val">{uniquePlatforms.length}</span>
            <span className="settings-stat-label">{t("settings.profiles.statConsoles")}</span>
          </div>
          <div className="settings-stat-item">
            <span className="settings-stat-val">{folders.length}</span>
            <span className="settings-stat-label">{t("settings.profiles.statDirs")}</span>
          </div>
        </div>
      </section>

      {/* Asistente de Bienvenida */}
      <section className="settings-card" id="settings-onboarding">
        <div className="settings-card-header">
          <div>
            <h3>{t("settings.systemPanel.onboardTitle")}</h3>
            <p>{t("settings.systemPanel.onboardDesc")}</p>
          </div>
          {onOpenOnboarding && (
            <button
              type="button"
              className="settings-btn-primary"
              onClick={onOpenOnboarding}
            >
              {t("settings.systemPanel.onboardBtn")}
            </button>
          )}
        </div>
      </section>

      {/* Actualizaciones de NewGame+ */}
      <section className="settings-card" id="settings-app-updates">
        <div className="settings-card-header">
          <div>
            <h3>Actualizaciones de NewGame+</h3>
            <p>
              Versión instalada: <strong>v{pkg.version}</strong>
              {appUpdater.status === "up-to-date" && (
                <>
                  {" · "}
                  <span className="settings-badge-ok">Al día</span>
                </>
              )}
              {appUpdater.status === "available" && appUpdater.availableVersion && (
                <>
                  {" · "}
                  <span className="settings-badge">Nueva v{appUpdater.availableVersion}</span>
                </>
              )}
            </p>
          </div>
          <div className="settings-row">
            {appUpdater.status === "available" ? (
              <button
                type="button"
                className="settings-btn-primary"
                onClick={appUpdater.downloadAndInstall}
              >
                Descargar e instalar v{appUpdater.availableVersion}
              </button>
            ) : (
              <button
                type="button"
                className="settings-btn-secondary"
                onClick={() => appUpdater.checkForUpdate(false)}
                disabled={
                  appUpdater.status === "checking" ||
                  appUpdater.status === "downloading" ||
                  appUpdater.status === "installing"
                }
              >
                {appUpdater.status === "checking"
                  ? "Buscando..."
                  : appUpdater.status === "downloading"
                    ? "Descargando..."
                    : appUpdater.status === "installing"
                      ? "Instalando..."
                      : "Buscar actualizaciones"}
              </button>
            )}
          </div>
        </div>

        {(appUpdater.status === "downloading" || appUpdater.status === "installing") &&
          appUpdater.progress && (
            <div className="settings-progress-box" role="status" aria-live="polite">
              <div className="settings-progress-header">
                <span>
                  {appUpdater.status === "installing"
                    ? "Instalando actualización y reiniciando..."
                    : `Descargando NewGame+ v${appUpdater.availableVersion ?? ""}...`}
                </span>
                <span>
                  {appUpdater.progress.total
                    ? `${formatUpdateBytes(appUpdater.progress.downloaded)} / ${formatUpdateBytes(appUpdater.progress.total)}`
                    : formatUpdateBytes(appUpdater.progress.downloaded)}
                  {appUpdater.progress.percent != null ? ` (${appUpdater.progress.percent}%)` : ""}
                </span>
              </div>
              <div className="settings-progress-track">
                <div
                  className="settings-progress-fill"
                  style={{ width: `${Math.max(4, appUpdater.progress.percent ?? 15)}%` }}
                />
              </div>
            </div>
          )}

        {appUpdater.status === "available" && appUpdater.releaseNotes && (
          <p className="settings-hint settings-app-update-notes">{appUpdater.releaseNotes}</p>
        )}

        {appUpdater.status === "error" && appUpdater.error && (
          <p className="settings-feedback error" style={{ marginTop: "10px" }}>
            {appUpdater.error}
          </p>
        )}
      </section>

      {/* Acerca de */}
      <section className="settings-card settings-about" id="settings-about">
        <h3>{t("settings.systemPanel.aboutTitle")}</h3>
        <div className="settings-about-box">
          <div className="settings-about-header">
            <span className="settings-about-logo">NewGame+</span>
            <span className="settings-badge">v{pkg.version}</span>
          </div>
          <p className="settings-gpl">
            NewGame+ {t("settings.systemPanel.aboutPowered")} <strong>Tauri</strong>,{" "}
            <strong>React</strong> {t("settings.systemPanel.aboutAnd")} <strong>Rust</strong>.
          </p>
          <p className="settings-gpl">
            {t("settings.systemPanel.aboutUses")}{" "}
            <a href="https://www.retroarch.com/" target="_blank" rel="noreferrer">
              RetroArch
            </a>{" "}
            {t("settings.systemPanel.aboutAnd")}{" "}
            <a href="https://www.libretro.com/" target="_blank" rel="noreferrer">
              libretro
            </a>{" "}
            {t("settings.systemPanel.aboutGpl")}
          </p>
          <p className="settings-gpl">
            {t("settings.systemPanel.aboutCovers")}{" "}
            <a
              href="https://github.com/libretro/libretro-thumbnails"
              target="_blank"
              rel="noreferrer"
            >
              libretro-thumbnails
            </a>{" "}
            {t("settings.systemPanel.aboutAnd")}{" "}
            <a href="https://www.steamgriddb.com/" target="_blank" rel="noreferrer">
              SteamGridDB
            </a>
            .
          </p>
        </div>
      </section>

      {/* Log de Errores (colapsable) */}
      <details className="settings-card settings-card--wide settings-advanced-details" id="settings-logs">
        <summary className="settings-advanced-summary">
          <div>
            <h3>{t("settings.systemPanel.logsTitle")}</h3>
            <p className="settings-option-desc">{t("settings.systemPanel.logsDesc")}</p>
          </div>
          <span className="settings-advanced-chip">{t("settings.advancedBadge", "Avanzado")}</span>
        </summary>

        <div className="settings-advanced-body">
          <div className="settings-row">
            {errorLogs !== null && (
              <button type="button" className="settings-btn-secondary" onClick={handleCopyLogs}>
                {copiedLog ? t("settings.systemPanel.copied") : t("settings.systemPanel.copyLog")}
              </button>
            )}
            <button type="button" className="settings-btn-secondary" onClick={handleToggleLogs}>
              {errorLogs !== null
                ? t("settings.systemPanel.hide")
                : t("settings.systemPanel.viewLogs")}
            </button>
          </div>

          {errorLogs !== null && <pre className="settings-log-view">{errorLogs}</pre>}
        </div>
      </details>
    </div>
  );
}
