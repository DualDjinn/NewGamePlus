import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { changeAppLanguage } from "../../i18n";
import { MaximizeIcon, PlayIcon } from "../icons";
import { TitleTooltip } from "../TitleTooltip";
import { ConsoleIcon } from "../ConsoleIcon";
import { getAllPlatformOptions, getPlatformDisplayName } from "../../lib/platforms";
import {
  COMPANY_INTROS,
  type CompanyIntroKey,
  type ConsoleIntroVideoFit,
  getCompanyIntroKey,
  getConsoleIntroVideoFit,
  getConsoleIntroVideos,
  getVideoFileBasename,
  isConsoleIntroEnabled,
  setConsoleIntroEnabled,
  setConsoleIntroVideoFit,
  setPlatformIntroVideo,
} from "../../lib/consoleIntros";
import type { LayoutStyle } from "../../types";

export interface ThemeOption {
  id: string;
  name: string;
  description: string;
  primary: string;
  bg: string;
  card: string;
}

export const THEMES: ThemeOption[] = [
  {
    id: "gold",
    name: "NewGame+ Gold",
    description: "Oro cálido, obsidiana y grafito mate",
    primary: "#f59e0b",
    bg: "#0a0b10",
    card: "#131622",
  },
  {
    id: "arcade",
    name: "Arcade Synthwave",
    description: "Cyan neón, magenta y azul medianoche",
    primary: "#00f0ff",
    bg: "#060812",
    card: "#0f1428",
  },
  {
    id: "console",
    name: "Midnight Blue",
    description: "Azul cobalto y pizarra profunda estilo consola",
    primary: "#3b82f6",
    bg: "#070c18",
    card: "#10192e",
  },
  {
    id: "snes",
    name: "SNES Classic",
    description: "Violeta índigo y lavanda 16-bit",
    primary: "#818cf8",
    bg: "#0c0d14",
    card: "#161724",
  },
  {
    id: "crimson",
    name: "Crimson Red",
    description: "Rojo carmesí y negro cinemático",
    primary: "#e50914",
    bg: "#0e0a0c",
    card: "#191114",
  },
];

export interface AppearanceTabProps {
  theme?: string;
  onThemeChange?: (theme: string) => void;
  layoutStyle?: LayoutStyle;
  onLayoutStyleChange?: (style: LayoutStyle) => void;
  splashEnabled?: boolean;
  onSplashEnabledChange?: (v: boolean) => void;
  splashSoundEnabled?: boolean;
  onSplashSoundEnabledChange?: (v: boolean) => void;
  onPreviewSplash?: () => void;
  onPreviewConsoleIntro?: (company: CompanyIntroKey, platform?: string) => void;
  kioskMode: boolean;
  onToggleKiosk: () => void;
}

export default function AppearanceTab({
  theme = "gold",
  onThemeChange,
  layoutStyle = "bento",
  onLayoutStyleChange,
  splashEnabled = true,
  onSplashEnabledChange,
  splashSoundEnabled = true,
  onSplashSoundEnabledChange,
  onPreviewSplash,
  onPreviewConsoleIntro,
  kioskMode,
  onToggleKiosk,
}: AppearanceTabProps) {
  const { t, i18n } = useTranslation();
  const [bentoTone, setBentoTone] = useState<"dark" | "light">(() => {
    try {
      return localStorage.getItem("ngp_bento_tone") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  const [consoleIntroEnabled, setConsoleIntroEnabledState] = useState<boolean>(() =>
    isConsoleIntroEnabled()
  );
  const [introVideos, setIntroVideos] = useState(() => getConsoleIntroVideos());
  const [videoFit, setVideoFitState] = useState<ConsoleIntroVideoFit>(() =>
    getConsoleIntroVideoFit()
  );
  const platformOptions = useMemo(() => getAllPlatformOptions(), []);
  const [selectedOverridePlatform, setSelectedOverridePlatform] = useState<string>(
    () => platformOptions[0]?.id ?? "PS2"
  );

  const handleToggleConsoleIntro = (enabled: boolean) => {
    setConsoleIntroEnabledState(enabled);
    setConsoleIntroEnabled(enabled);
  };

  const handleVideoFitChange = (fit: ConsoleIntroVideoFit) => {
    setVideoFitState(fit);
    setConsoleIntroVideoFit(fit);
  };

  const pickVideoFile = async (title: string): Promise<string | null> => {
    try {
      const picked = await openDialog({
        title,
        multiple: false,
        filters: [{ name: "Video", extensions: ["mp4", "webm", "mkv", "mov"] }],
      });
      if (!picked || Array.isArray(picked)) return null;
      return picked;
    } catch {
      return null;
    }
  };

  const handlePickPlatformVideo = async (platformId: string) => {
    const name = getPlatformDisplayName(platformId);
    const file = await pickVideoFile(
      t("settings.appearance.pickPlatformVideoTitle", {
        name,
        defaultValue: `Elegir video de intro para ${name}`,
      })
    );
    if (!file) return;
    setIntroVideos(setPlatformIntroVideo(platformId, file));
  };

  const handleRemovePlatformVideo = (platformId: string) => {
    setIntroVideos(setPlatformIntroVideo(platformId, null));
  };

  const platformVideoEntries = Object.entries(introVideos.platforms).sort(([a], [b]) =>
    a.localeCompare(b)
  );

  const handleBentoTone = (next: "dark" | "light") => {
    setBentoTone(next);
    try {
      localStorage.setItem("ngp_bento_tone", next);
    } catch {
      // ignore
    }
    window.dispatchEvent(new Event("bento-tone-changed"));
  };

  return (
    <div className="settings-tab-panel">
      <div className="settings-panel-header">
        <h2 className="title-with-tooltip">
          <span>{t("settings.tabs.appearance")}</span>
          <TitleTooltip text={t("settings.appearance.headerDesc")} />
        </h2>
      </div>

      {/* Selector de Estilos de Diseño */}
      <section className="settings-card settings-card--wide" id="settings-layout">
        <h3>{t("settings.appearance.layoutStyle")}</h3>
        <p className="settings-hint settings-card-intro">
          {t("settings.appearance.layoutDesc")}
        </p>
        <div className="settings-themes-grid">
          <button
            type="button"
            className={`settings-theme-card ${layoutStyle === "immersive" ? "active" : ""}`}
            onClick={() => onLayoutStyleChange?.("immersive")}
          >
            <div className="settings-theme-preview settings-layout-preview settings-layout-preview--immersive">
              <MaximizeIcon />
            </div>
            <div className="settings-theme-info">
              <span className="settings-theme-name">
                {t("settings.appearance.layoutImmersive", "Estilo Inmersivo (Edge-to-Edge)")}
              </span>
            </div>
          </button>

          <button
            type="button"
            className={`settings-theme-card ${layoutStyle === "arcade" ? "active" : ""}`}
            onClick={() => onLayoutStyleChange?.("arcade")}
          >
            <div className="settings-theme-preview settings-layout-preview settings-layout-preview--arcade">
              <ConsoleIcon platform="arcade" size={26} />
            </div>
            <div className="settings-theme-info">
              <span className="settings-theme-name">
                {t("settings.appearance.layoutArcade", "Arcade Wheel (HyperSpin)")}
              </span>
            </div>
          </button>

          <button
            type="button"
            className={`settings-theme-card ${layoutStyle === "bento" ? "active" : ""}`}
            onClick={() => onLayoutStyleChange?.("bento")}
          >
            <div className="settings-theme-preview settings-layout-preview settings-layout-preview--bento">
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                <rect x="2" y="2" width="14" height="10" rx="2.5" fill="currentColor" opacity="0.92" />
                <rect x="18" y="2" width="8" height="10" rx="2.5" fill="currentColor" opacity="0.55" />
                <rect x="2" y="14" width="9" height="12" rx="2.5" fill="currentColor" opacity="0.6" />
                <rect x="13" y="14" width="13" height="12" rx="2.5" fill="currentColor" opacity="0.85" />
              </svg>
            </div>
            <div className="settings-theme-info">
              <span className="settings-theme-name">
                {t("settings.appearance.layoutBento", "Bento Dashboard (Moderno)")}
              </span>
            </div>
          </button>
        </div>

        {layoutStyle === "bento" && (
          <>
            <div className="settings-divider" style={{ marginTop: "16px" }} />
            <div className="settings-row-option" style={{ marginTop: "12px" }}>
              <div>
                <span className="settings-option-title">Modo de color (Bento Dashboard)</span>
                <p className="settings-option-desc">
                  Elegí entre el tema oscuro inmersivo o el modo claro suave para la vista Bento.
                </p>
              </div>
              <div className="settings-sort-group">
                <button
                  type="button"
                  className={`settings-sort-btn ${bentoTone === "dark" ? "active" : ""}`}
                  onClick={() => handleBentoTone("dark")}
                >
                  Oscuro
                </button>
                <button
                  type="button"
                  className={`settings-sort-btn ${bentoTone === "light" ? "active" : ""}`}
                  onClick={() => handleBentoTone("light")}
                >
                  Claro
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Selector de Temas */}
      <section className="settings-card settings-card--wide" id="settings-themes">
        <h3>{t("settings.appearance.themesTitle")}</h3>
        <p className="settings-hint settings-card-intro">
          {t("settings.appearance.themesDesc")}
        </p>
        <div className="settings-themes-grid">
          {THEMES.map((themeItem) => (
            <button
              key={themeItem.id}
              type="button"
              className={`settings-theme-card ${theme === themeItem.id ? "active" : ""}`}
              onClick={() => onThemeChange?.(themeItem.id)}
            >
              <div className="settings-theme-preview" style={{ background: themeItem.bg }}>
                <div className="settings-theme-swatch" style={{ background: themeItem.primary }} />
                <div className="settings-theme-card-preview" style={{ background: themeItem.card }} />
              </div>
              <div className="settings-theme-info">
                <span className="settings-theme-name">{themeItem.name}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Modo Kiosko */}
      <section className="settings-card" id="settings-kiosk">
        <div className="settings-row-option">
          <div>
            <span className="settings-option-title">{t("settings.appearance.kioskTitle")}</span>
            <p className="settings-option-desc">{t("settings.appearance.kioskDesc")}</p>
          </div>
          <label className="settings-toggle">
            <input
              type="checkbox"
              checked={kioskMode}
              onChange={onToggleKiosk}
              aria-label={t("settings.appearance.kioskTitle")}
            />
            <span className="settings-toggle-slider" />
          </label>
        </div>
      </section>

      {/* Selector de Idioma */}
      <section className="settings-card" id="settings-language">
        <div className="settings-row-option">
          <div>
            <span className="settings-option-title">{t("settings.appearance.language")}</span>
            <p className="settings-option-desc">{t("settings.appearance.languageSubtitle")}</p>
          </div>
          <div className="settings-sort-group">
            <button
              type="button"
              className={`settings-sort-btn ${i18n.language.startsWith("es") ? "active" : ""}`}
              onClick={() => changeAppLanguage("es")}
            >
              {t("settings.appearance.languageEs")}
            </button>
            <button
              type="button"
              className={`settings-sort-btn ${i18n.language.startsWith("en") ? "active" : ""}`}
              onClick={() => changeAppLanguage("en")}
            >
              {t("settings.appearance.languageEn")}
            </button>
          </div>
        </div>
      </section>

      {/* Animación de Inicio (Splash) */}
      <section className="settings-card settings-card--wide" id="settings-splash">
        <h3>{t("settings.appearance.splashSection")}</h3>
        <p className="settings-hint settings-card-intro">
          {t("settings.appearance.splashSubtitle")}
        </p>

        <div className="settings-row-option">
          <div>
            <span className="settings-option-title">{t("settings.appearance.splashEnable")}</span>
            <p className="settings-option-desc">{t("settings.appearance.splashEnableDesc")}</p>
          </div>
          <label className="settings-toggle">
            <input
              type="checkbox"
              checked={splashEnabled}
              onChange={(e) => onSplashEnabledChange?.(e.target.checked)}
              aria-label={t("settings.appearance.splashEnable")}
            />
            <span className="settings-toggle-slider" />
          </label>
        </div>

        <div className="settings-divider" />

        <div className="settings-row-option">
          <div>
            <span className="settings-option-title">{t("settings.appearance.splashSound")}</span>
            <p className="settings-option-desc">{t("settings.appearance.splashSoundDesc")}</p>
          </div>
          <label className="settings-toggle">
            <input
              type="checkbox"
              checked={splashSoundEnabled}
              disabled={!splashEnabled}
              onChange={(e) => onSplashSoundEnabledChange?.(e.target.checked)}
              aria-label={t("settings.appearance.splashSound")}
            />
            <span className="settings-toggle-slider" />
          </label>
        </div>

        <div className="settings-row" style={{ marginTop: "16px" }}>
          <button
            type="button"
            className="settings-btn-secondary"
            onClick={onPreviewSplash}
            title={t("settings.appearance.splashPreviewBtn")}
          >
            <PlayIcon /> {t("settings.appearance.splashPreviewBtn")}
          </button>
        </div>
      </section>

      {/* Intros de Arranque por Compañía y Consola */}
      <section className="settings-card settings-card--wide" id="settings-console-intros">
        <h3>{t("settings.appearance.consoleIntroSection")}</h3>
        <p className="settings-hint settings-card-intro">
          {t("settings.appearance.consoleIntroSubtitle")}
        </p>

        <div className="settings-row-option">
          <div>
            <span className="settings-option-title">
              {t("settings.appearance.consoleIntroEnable")}
            </span>
            <p className="settings-option-desc">
              {t("settings.appearance.consoleIntroEnableDesc")}
            </p>
          </div>
          <label className="settings-toggle">
            <input
              type="checkbox"
              checked={consoleIntroEnabled}
              onChange={(e) => handleToggleConsoleIntro(e.target.checked)}
              aria-label={t("settings.appearance.consoleIntroEnable")}
            />
            <span className="settings-toggle-slider" />
          </label>
        </div>

        <div className="settings-divider" />

        <div className="settings-company-intros-grid">
          {COMPANY_INTROS.map((co) => (
            <div key={co.key} className="settings-company-intro-card">
              <div className="settings-company-intro-head">
                <span
                  className="settings-company-intro-dot"
                  style={{ backgroundColor: co.color, boxShadow: `0 0 10px ${co.color}88` }}
                  aria-hidden="true"
                />
                <div className="settings-company-intro-meta">
                  <span className="settings-company-intro-name">{co.label}</span>
                  <span className="settings-company-intro-covers">
                    {i18n.language.startsWith("en") ? co.coversEn : co.coversEs}
                  </span>
                </div>
              </div>

              <div className="settings-company-intro-actions">
                <button
                  type="button"
                  className="settings-btn-secondary settings-btn-xs"
                  onClick={() => onPreviewConsoleIntro?.(co.key)}
                >
                  <PlayIcon /> {t("settings.appearance.consoleIntroPreview")}
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="settings-divider" />

        <div className="settings-platform-intro-override">
          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">
                {t("settings.appearance.consoleIntroPerPlatformTitle")}
              </span>
              <p className="settings-option-desc">
                {t("settings.appearance.consoleIntroPerPlatformDesc")}
              </p>
            </div>
            <div className="settings-sort-group" role="group" aria-label={t("settings.appearance.consoleIntroVideoFit")}>
              <button
                type="button"
                className={`settings-sort-btn ${videoFit === "contain" ? "active" : ""}`}
                onClick={() => handleVideoFitChange("contain")}
              >
                {t("settings.appearance.consoleIntroFitContain")}
              </button>
              <button
                type="button"
                className={`settings-sort-btn ${videoFit === "cover" ? "active" : ""}`}
                onClick={() => handleVideoFitChange("cover")}
              >
                {t("settings.appearance.consoleIntroFitCover")}
              </button>
            </div>
          </div>

          <div className="settings-platform-intro-picker">
            <select
              className="settings-select"
              value={selectedOverridePlatform}
              onChange={(e) => setSelectedOverridePlatform(e.target.value)}
              aria-label={t("settings.appearance.consoleIntroPerPlatformTitle")}
            >
              {platformOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="settings-btn-secondary"
              onClick={() => handlePickPlatformVideo(selectedOverridePlatform)}
            >
              {t("settings.appearance.consoleIntroAssignVideo")}
            </button>
          </div>

          {platformVideoEntries.length > 0 && (
            <div className="settings-nsp-list">
              {platformVideoEntries.map(([platformId, filePath]) => (
                <div key={platformId} className="settings-nsp-row">
                  <span className="settings-nsp-badge settings-nsp-badge--update">
                    {platformId}
                  </span>
                  <div className="settings-nsp-info">
                    <span className="settings-nsp-name">
                      {getPlatformDisplayName(platformId)}
                    </span>
                    <span className="settings-nsp-meta" title={filePath}>
                      {getVideoFileBasename(filePath)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="settings-btn-secondary settings-btn-xs"
                    onClick={() =>
                      onPreviewConsoleIntro?.(getCompanyIntroKey(platformId), platformId)
                    }
                  >
                    <PlayIcon /> {t("settings.appearance.consoleIntroPreview")}
                  </button>
                  <button
                    type="button"
                    className="settings-btn-ghost settings-btn-xs"
                    onClick={() => handleRemovePlatformVideo(platformId)}
                  >
                    {t("settings.appearance.consoleIntroRemove")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
