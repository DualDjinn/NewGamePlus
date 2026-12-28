import { useTranslation } from "react-i18next";
import { TrophyIcon } from "../icons";
import { TitleTooltip } from "../TitleTooltip";

export interface IntegrationsTabProps {
  raUsername: string;
  setRaUsername: (v: string) => void;
  raPassword: string;
  setRaPassword: (v: string) => void;
  raApiKey: string;
  setRaApiKey: (v: string) => void;
  raLinkedUser: string | null;
  raHardcore: boolean;
  raFeedback: { msg: string; isError: boolean } | null;
  handleLinkRA: () => void;
  handleUnlinkRA: () => void;
  handleToggleRAHardcore: () => void;

  sgdbApiKey: string;
  setSgdbApiKey: (v: string) => void;
  sgdbLinked: boolean;
  sgdbFeedback: { msg: string; isError: boolean } | null;
  sgdbLoading: boolean;
  handleLinkSGDB: () => void;
  handleUnlinkSGDB: () => void;

  ssDevId: string;
  setSsDevId: (v: string) => void;
  ssDevPass: string;
  setSsDevPass: (v: string) => void;
  ssUser: string;
  setSsUser: (v: string) => void;
  ssPass: string;
  setSsPass: (v: string) => void;
  ssLinked: boolean;
  ssDevIdSaved: string | null;
  ssUserSaved: string | null;
  ssFeedback: { msg: string; isError: boolean } | null;
  ssLoading: boolean;
  handleLinkScreenScraper: () => void;
  handleUnlinkScreenScraper: () => void;
  onNavigateToBatchDownload?: () => void;
}

export default function IntegrationsTab({
  raUsername,
  setRaUsername,
  raPassword,
  setRaPassword,
  raApiKey,
  setRaApiKey,
  raLinkedUser,
  raHardcore,
  raFeedback,
  handleLinkRA,
  handleUnlinkRA,
  handleToggleRAHardcore,

  sgdbApiKey,
  setSgdbApiKey,
  sgdbLinked,
  sgdbFeedback,
  sgdbLoading,
  handleLinkSGDB,
  handleUnlinkSGDB,

  ssDevId,
  setSsDevId,
  ssDevPass,
  setSsDevPass,
  ssUser,
  setSsUser,
  ssPass,
  setSsPass,
  ssLinked,
  ssDevIdSaved,
  ssUserSaved,
  ssFeedback,
  ssLoading,
  handleLinkScreenScraper,
  handleUnlinkScreenScraper,
  onNavigateToBatchDownload,
}: IntegrationsTabProps) {
  const { t } = useTranslation();

  return (
    <div className="settings-tab-panel">
      <div className="settings-panel-header">
        <h2 className="title-with-tooltip">
          <span>{t("settings.integrations.panelTitle")}</span>
          <TitleTooltip text={t("settings.integrations.panelDesc")} />
        </h2>
      </div>

      {/* RetroAchievements */}
      <section className="settings-card" id="settings-retroachievements">
        <div className="settings-card-header">
          <div className="settings-title-with-icon">
            <TrophyIcon />
            <div>
              <h3>RetroAchievements</h3>
              <p>{t("settings.integrations.raDesc")}</p>
            </div>
          </div>
          {raLinkedUser && (
            <span className="settings-badge-ok">{t("settings.integrations.linkedBadge")}</span>
          )}
        </div>

        {raLinkedUser ? (
          <div className="settings-account-linked">
            <p className="settings-hint">
              {t("settings.integrations.activeSession")} <strong>{raLinkedUser}</strong>
            </p>
            <button type="button" className="settings-btn-secondary" onClick={handleUnlinkRA}>
              {t("settings.integrations.unlinkAccount")}
            </button>
          </div>
        ) : (
          <div className="settings-form-block">
            <div className="settings-input-group">
              <input
                className="settings-input"
                aria-label={t("settings.integrations.raUserPh")}
                placeholder={t("settings.integrations.raUserPh")}
                value={raUsername}
                onChange={(e) => setRaUsername(e.target.value)}
              />
              <input
                className="settings-input"
                type="password"
                aria-label={t("settings.integrations.raPassPh")}
                placeholder={t("settings.integrations.raPassPh")}
                value={raPassword}
                onChange={(e) => setRaPassword(e.target.value)}
              />
              <input
                className="settings-input"
                type="password"
                aria-label="Web API Key"
                placeholder="Web API Key"
                value={raApiKey}
                onChange={(e) => setRaApiKey(e.target.value)}
              />
            </div>
            <div className="settings-form-footer">
              <a
                href="https://retroachievements.org/controlpanel.php"
                target="_blank"
                rel="noreferrer"
                className="settings-link"
              >
                {t("settings.integrations.getRaKey")}
              </a>
              <button type="button" className="settings-btn-primary" onClick={handleLinkRA}>
                {t("settings.integrations.linkAccount")}
              </button>
            </div>
          </div>
        )}

        {raFeedback && (
          <p className={`settings-feedback ${raFeedback.isError ? "error" : "success"}`}>
            {raFeedback.msg}
          </p>
        )}

        <div className="settings-divider" />

        <div className="settings-row-option">
          <div>
            <span className="settings-option-title">{t("settings.integrations.hardcoreTitle")}</span>
            <p className="settings-option-desc">{t("settings.integrations.hardcoreDesc")}</p>
          </div>
          <label className="settings-toggle">
            <input
              type="checkbox"
              checked={raHardcore}
              onChange={handleToggleRAHardcore}
              aria-label={t("settings.integrations.hardcoreTitle")}
            />
            <span className="settings-toggle-slider" />
          </label>
        </div>
      </section>

      {/* SteamGridDB */}
      <section className="settings-card" id="settings-steamgriddb">
        <div className="settings-card-header">
          <div>
            <h3>{t("settings.integrations.sgdbTitle")}</h3>
            <p>{t("settings.integrations.sgdbDesc")}</p>
          </div>
          {sgdbLinked && (
            <span className="settings-badge-ok">{t("settings.integrations.activeBadge")}</span>
          )}
        </div>

        {sgdbLinked ? (
          <div className="settings-account-linked">
            <p className="settings-hint">{t("settings.integrations.keyOk")}</p>
            <button type="button" className="settings-btn-secondary" onClick={handleUnlinkSGDB}>
              {t("settings.integrations.unlinkKey")}
            </button>
          </div>
        ) : (
          <div className="settings-form-block">
            <input
              className="settings-input"
              type="password"
              aria-label="SteamGridDB API Key"
              placeholder="SteamGridDB API Key (Bearer Token)"
              value={sgdbApiKey}
              onChange={(e) => setSgdbApiKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleLinkSGDB();
              }}
            />
            <div className="settings-form-footer">
              <a
                href="https://www.steamgriddb.com/profile/preferences/api"
                target="_blank"
                rel="noreferrer"
                className="settings-link"
              >
                {t("settings.integrations.getSgdbKey")}
              </a>
              <button
                type="button"
                className="settings-btn-primary"
                onClick={handleLinkSGDB}
                disabled={sgdbLoading}
              >
                {sgdbLoading
                  ? t("settings.integrations.verifying")
                  : t("settings.integrations.saveKey")}
              </button>
            </div>
          </div>
        )}

        {sgdbFeedback && (
          <p className={`settings-feedback ${sgdbFeedback.isError ? "error" : "success"}`}>
            {sgdbFeedback.msg}
          </p>
        )}
      </section>

      {/* ScreenScraper.fr (Solo credenciales; la descarga masiva vive en Biblioteca) */}
      <section className="settings-card settings-card--wide" id="settings-screenscraper">
        <div className="settings-card-header">
          <div>
            <h3>{t("settings.integrations.ssTitle")}</h3>
            <p>{t("settings.integrations.ssDesc")}</p>
          </div>
          {ssLinked && (
            <span className="settings-badge-ok">{t("settings.integrations.connectedBadge")}</span>
          )}
        </div>

        {ssLinked ? (
          <div className="settings-account-linked">
            <p className="settings-hint">
              {t("settings.integrations.connectedAs")}{" "}
              <strong>{ssDevIdSaved || t("settings.integrations.configured")}</strong>
              {ssUserSaved ? ` ${t("settings.integrations.userLabel")} ${ssUserSaved}` : ""}
            </p>
            <div className="settings-row">
              {onNavigateToBatchDownload && (
                <button
                  type="button"
                  className="settings-btn-add"
                  onClick={onNavigateToBatchDownload}
                >
                  {t("settings.integrations.goToBatchLibrary", "Ir a Descarga Masiva")}
                </button>
              )}
              <button
                type="button"
                className="settings-btn-secondary"
                onClick={handleUnlinkScreenScraper}
              >
                {t("settings.integrations.unlinkSs")}
              </button>
            </div>
          </div>
        ) : (
          <div className="settings-form-block">
            <div className="settings-form-row">
              <input
                className="settings-input"
                type="text"
                aria-label={t("settings.integrations.devIdPh")}
                placeholder={t("settings.integrations.devIdPh")}
                value={ssDevId}
                onChange={(e) => setSsDevId(e.target.value)}
              />
              <input
                className="settings-input"
                type="password"
                aria-label={t("settings.integrations.devPassPh")}
                placeholder={t("settings.integrations.devPassPh")}
                value={ssDevPass}
                onChange={(e) => setSsDevPass(e.target.value)}
              />
            </div>

            <div className="settings-form-row">
              <input
                className="settings-input"
                type="text"
                aria-label={t("settings.integrations.ssUserPh")}
                placeholder={t("settings.integrations.ssUserPh")}
                value={ssUser}
                onChange={(e) => setSsUser(e.target.value)}
              />
              <input
                className="settings-input"
                type="password"
                aria-label={t("settings.integrations.ssPassPh")}
                placeholder={t("settings.integrations.ssPassPh")}
                value={ssPass}
                onChange={(e) => setSsPass(e.target.value)}
              />
            </div>

            <div className="settings-form-footer">
              <a
                href="https://www.screenscraper.fr/"
                target="_blank"
                rel="noreferrer"
                className="settings-link"
              >
                {t("settings.integrations.getSsAccount")}
              </a>
              <button
                type="button"
                className="settings-btn-primary"
                onClick={handleLinkScreenScraper}
                disabled={ssLoading || !ssDevId.trim() || !ssDevPass.trim()}
              >
                {ssLoading
                  ? t("settings.integrations.connecting")
                  : t("settings.integrations.saveCreds")}
              </button>
            </div>
          </div>
        )}

        {ssFeedback && (
          <p className={`settings-feedback ${ssFeedback.isError ? "error" : "success"}`}>
            {ssFeedback.msg}
          </p>
        )}
      </section>
    </div>
  );
}
