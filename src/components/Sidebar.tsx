import { useState, useEffect, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import type { Section, LayoutStyle } from "../types";
import {
  HomeIcon,
  LibraryIcon,
  HeartIcon,
  GearIcon,
  BarChartIcon,
  CastIcon,
  MaximizeIcon,
  MinimizeIcon,
  PlusIcon,
} from "./icons";
import "./Sidebar.css";

interface Props {
  section: Section;
  onNavigate: (s: Section) => void;
  layoutStyle?: LayoutStyle;
  onOpenCast?: () => void;
  onScan?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  settingsBadge?: boolean;
}

export default function Sidebar({
  section,
  onNavigate,
  layoutStyle = "bento",
  onOpenCast,
  onScan,
  isFullscreen = false,
  onToggleFullscreen,
  settingsBadge = false,
}: Props) {
  const { t } = useTranslation();
  const [bentoLight, setBentoLight] = useState<boolean>(() => {
    try {
      return localStorage.getItem("ngp_bento_tone") === "light";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const syncTone = () => {
      try {
        setBentoLight(localStorage.getItem("ngp_bento_tone") === "light");
      } catch {
        setBentoLight(false);
      }
    };
    window.addEventListener("bento-tone-changed", syncTone);
    window.addEventListener("storage", syncTone);
    return () => {
      window.removeEventListener("bento-tone-changed", syncTone);
      window.removeEventListener("storage", syncTone);
    };
  }, []);

  const isLight = layoutStyle === "bento" && bentoLight;

  const navItems: {
    section: Section;
    icon: ComponentType<{ size?: number }>;
    label: string;
    isActive: boolean;
  }[] = [
    { section: "home", icon: HomeIcon, label: t("sidebar.home"), isActive: section === "home" },
    { section: "library", icon: LibraryIcon, label: t("sidebar.library"), isActive: section === "library" },
    { section: "favorites", icon: HeartIcon, label: t("sidebar.favorites"), isActive: section === "favorites" },
    {
      section: "stats",
      icon: BarChartIcon,
      label: t("sidebar.stats", "Estadísticas"),
      isActive: section === "stats",
    },
  ];

  return (
    <aside
      className={`sidebar collapsed sidebar-unified ${
        layoutStyle === "immersive" ? "sidebar-immersive" : ""
      } ${layoutStyle === "arcade" ? "sidebar-arcade" : ""} ${
        layoutStyle === "bento" ? "sidebar-bento" : ""
      } ${isLight ? "sidebar-light" : ""}`}
      aria-label={t("common.sidebar", "Barra lateral")}
    >
      {/* Zona 1: Identidad de marca (logo real, sin relleno de acento) */}
      <button
        type="button"
        className="sidebar-brand-btn"
        onClick={() => onNavigate("home")}
        title="NewGame+"
        aria-label="NewGame+"
      >
        <img src="/app-logo.png" alt="NewGame+" className="sidebar-brand-logo" />
      </button>

      <div className="sidebar-rail-divider" aria-hidden="true" />

      {/* Zona 2: Navegación principal */}
      <nav className="sidebar-nav" aria-label="Navegación principal">
        <ul>
          {navItems.map((item) => (
            <li key={item.section}>
              <a
                href="#"
                className={item.isActive ? "active" : ""}
                title={item.label}
                aria-label={item.label}
                aria-current={item.isActive ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(item.section);
                }}
              >
                <span className="sidebar-icon">
                  <item.icon size={20} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      {/* Zona 3: Utilidades y sistema */}
      <div className="sidebar-bottom">
        <div className="sidebar-rail-divider" aria-hidden="true" />
        <div className="sidebar-utility-actions">
          {onScan && (
            <button
              type="button"
              className="sidebar-utility-btn"
              onClick={onScan}
              title={t("sidebar.scan", "Escanear biblioteca")}
              aria-label={t("sidebar.scan", "Escanear biblioteca")}
            >
              <PlusIcon size={19} />
            </button>
          )}

          {onToggleFullscreen && (
            <button
              type="button"
              className="sidebar-utility-btn"
              onClick={onToggleFullscreen}
              title={isFullscreen ? `${t("common.exitFullscreen")} (F11)` : `${t("common.fullscreen")} (F11)`}
              aria-label={t("common.fullscreen")}
            >
              {isFullscreen ? <MinimizeIcon size={18} /> : <MaximizeIcon size={18} />}
            </button>
          )}

          {onOpenCast && (
            <button
              type="button"
              className="sidebar-utility-btn"
              onClick={onOpenCast}
              title={t("cast.title")}
              aria-label={t("cast.title")}
            >
              <CastIcon size={18} />
            </button>
          )}

          <button
            type="button"
            className={`sidebar-utility-btn ${section === "settings" ? "active" : ""}`}
            onClick={() => onNavigate("settings")}
            title={t("sidebar.settings")}
            aria-label={t("sidebar.settings")}
            aria-current={section === "settings" ? "page" : undefined}
          >
            <GearIcon size={19} />
            {settingsBadge && (
              <span
                className="settings-pill-dot"
                title={t("settings.emulators.updatesFound")}
              />
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}
