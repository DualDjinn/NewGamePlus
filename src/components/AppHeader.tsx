import type { Dispatch, RefObject, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import type { Game, LayoutStyle, Section } from "../types";
import type { SettingsSearchOption } from "../lib/settingsSearch";
import { getCoverUrl } from "../lib/tauri";
import { getLocalizedGenreName } from "../lib/genreLocalization";
import { PLATFORM_COLORS } from "../lib/platforms";
import { ConsoleIcon } from "./ConsoleIcon";
import { VinylPlayer } from "./VinylPlayer";
import {
  GearIcon,
  SearchIcon,
  CloseIcon,
  VolumeIcon,
  FilmIcon,
  SlidersIcon,
  MusicNoteIcon,
  PaletteIcon,
  MonitorIcon,
  ImageIcon,
  GamepadIcon,
  FolderIcon,
  DownloadIcon,
  GlobeIcon,
  TrophyIcon,
  UserIcon,
  WrenchIcon,
  SparklesIcon,
  SaveIcon,
  RefreshIcon,
  PlayIcon,
  InfoIcon,
  LockIcon,
} from "./icons";

function renderSettingsSearchIcon(icon: string) {
  switch (icon) {
    case "volume": return <VolumeIcon size={16} />;
    case "film": return <FilmIcon size={16} />;
    case "sliders": return <SlidersIcon size={16} />;
    case "music": return <MusicNoteIcon size={16} />;
    case "palette": return <PaletteIcon size={16} />;
    case "monitor": return <MonitorIcon size={16} />;
    case "image": return <ImageIcon size={16} />;
    case "gamepad": return <GamepadIcon size={16} />;
    case "folder": return <FolderIcon size={16} />;
    case "download": return <DownloadIcon size={16} />;
    case "globe": return <GlobeIcon size={16} />;
    case "trophy": return <TrophyIcon size={16} />;
    case "user": return <UserIcon size={16} />;
    case "wrench": return <WrenchIcon size={16} />;
    case "sparkles": return <SparklesIcon size={16} />;
    case "save": return <SaveIcon size={16} />;
    case "refresh": return <RefreshIcon size={16} />;
    case "play": return <PlayIcon size={16} />;
    case "info": return <InfoIcon size={16} />;
    case "lock": return <LockIcon size={16} />;
    default: return <GearIcon size={16} />;
  }
}
import { useSocial } from "../context/SocialContext";
import "./social/Social.css";

export interface AppHeaderProps {
  section: Section;
  layoutStyle: LayoutStyle;
  games: Game[];
  searchQuery: string;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  searchDropdownOpen: boolean;
  setSearchDropdownOpen: Dispatch<SetStateAction<boolean>>;
  navbarSearchResults: Game[];
  searchInputRef: RefObject<HTMLInputElement | null>;
  setSelectedGame: Dispatch<SetStateAction<Game | null>>;
  settingsSearchQuery: string;
  setSettingsSearchQuery: Dispatch<SetStateAction<string>>;
  settingsSearchDropdownOpen: boolean;
  setSettingsSearchDropdownOpen: Dispatch<SetStateAction<boolean>>;
  filteredSettingsOptions: SettingsSearchOption[];
  handleSelectSettingsOption: (item: SettingsSearchOption) => void;
  settingsSearchInputRef: RefObject<HTMLInputElement | null>;
}

// ponytail: extraído de App.tsx sin cambios de lógica; solo recibe props.
export default function AppHeader(props: AppHeaderProps) {
  const { t, i18n } = useTranslation();

  const {
    profile: socialProfile,
    drawerOpen: socialDrawerOpen,
    setDrawerOpen: setSocialDrawerOpen,
    totalUnread: socialUnread,
    onlineFriendsCount,
  } = useSocial();

  const socialTriggerBtn = (
    <button
      type="button"
      className={`social-header-btn ${socialDrawerOpen ? "active" : ""}`}
      onClick={() => setSocialDrawerOpen((v) => !v)}
      title={socialProfile ? `Social · ${socialProfile.display_name}` : "Social y Chat 1 a 1"}
      aria-label="Social y Chat"
    >
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
      {socialProfile && onlineFriendsCount > 0 && (
        <>
          <span className="social-header-online-dot" />
          <span className="social-header-online-count">{onlineFriendsCount}</span>
        </>
      )}
      {socialUnread > 0 && (
        <span className="social-header-badge">{socialUnread > 99 ? "99+" : socialUnread}</span>
      )}
    </button>
  );

  const {
    section, layoutStyle, games,
    searchQuery, setSearchQuery, searchDropdownOpen, setSearchDropdownOpen,
    navbarSearchResults, searchInputRef, setSelectedGame,
    settingsSearchQuery, setSettingsSearchQuery,
    settingsSearchDropdownOpen, setSettingsSearchDropdownOpen,
    filteredSettingsOptions, handleSelectSettingsOption, settingsSearchInputRef,
  } = props;

  return (
    <header className="app-header">
      <div className="app-header-left" />

      <div className="app-header-center">
        {section === "home" && layoutStyle === "arcade" ? null : section === "settings" ? (
          <div className="app-navbar-search app-settings-search">
            <div className="app-navbar-search-box">
              <span className="app-navbar-search-icon">
                <SearchIcon />
              </span>
              <input
                ref={settingsSearchInputRef}
                type="text"
                className="app-navbar-search-input"
                placeholder={t("search.settingsPlaceholder")}
                value={settingsSearchQuery}
                onFocus={() => setSettingsSearchDropdownOpen(true)}
                onChange={(e) => {
                  setSettingsSearchQuery(e.target.value);
                  setSettingsSearchDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSettingsSearchQuery("");
                    setSettingsSearchDropdownOpen(false);
                    settingsSearchInputRef.current?.blur();
                  } else if (e.key === "Enter" && filteredSettingsOptions.length > 0) {
                    handleSelectSettingsOption(filteredSettingsOptions[0]);
                  }
                }}
              />
              {settingsSearchQuery && (
                <button
                  type="button"
                  className="app-navbar-search-clear"
                  aria-label={t("common.clearSearch")}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSettingsSearchQuery("");
                    setSettingsSearchDropdownOpen(false);
                  }}
                >
                  <CloseIcon />
                </button>
              )}
            </div>

            {settingsSearchDropdownOpen && (
              <>
                <div
                  className="app-search-backdrop"
                  onClick={() => setSettingsSearchDropdownOpen(false)}
                />
                <div className="app-navbar-search-dropdown app-settings-search-dropdown" role="listbox">
                {filteredSettingsOptions.length > 0 ? (
                  <>
                    {!settingsSearchQuery.trim() && (
                      <div className="app-settings-search-hint-header">
                        <span>{i18n.language.startsWith("en") ? "Frequent settings & options:" : "Ajustes y opciones frecuentes:"}</span>
                      </div>
                    )}
                    {filteredSettingsOptions.map((item) => (
                      <div
                        key={item.id}
                        className="app-navbar-search-item app-settings-search-item"
                        role="option"
                        onClick={() => handleSelectSettingsOption(item)}
                      >
                        <div className="app-settings-search-item-icon">
                          {renderSettingsSearchIcon(item.icon)}
                        </div>
                        <div className="app-navbar-search-item-info">
                          <div className="app-settings-search-title-row">
                            <span className="app-navbar-search-item-title">{item.title}</span>
                            <span className="app-settings-search-badge">{item.category}</span>
                          </div>
                          {item.description && (
                            <span className="app-settings-search-desc">{item.description}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="app-navbar-search-no-results">
                    {t("search.noResults", { query: settingsSearchQuery })}
                  </div>
                )}
              </div>
              </>
            )}
          </div>
        ) : (
          <div className="app-navbar-search">
            <div className="app-navbar-search-box">
              <span className="app-navbar-search-icon">
                <SearchIcon />
              </span>
              <input
                ref={searchInputRef}
                type="text"
                className="app-navbar-search-input"
                placeholder={t("search.gamesPlaceholder")}
                value={searchQuery}
                onFocus={() => setSearchDropdownOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearchQuery("");
                    setSearchDropdownOpen(false);
                  } else if (e.key === "Enter" && navbarSearchResults.length > 0) {
                    setSelectedGame(navbarSearchResults[0]);
                    setSearchQuery("");
                    setSearchDropdownOpen(false);
                  }
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="app-navbar-search-clear"
                  aria-label={t("common.clearSearch")}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSearchQuery("");
                    setSearchDropdownOpen(false);
                  }}
                >
                  <CloseIcon />
                </button>
              )}
            </div>

            {searchQuery.trim().length > 0 && searchDropdownOpen && (
              <>
                <div
                  className="app-search-backdrop"
                  onClick={() => setSearchDropdownOpen(false)}
                />
                <div className="app-navbar-search-dropdown" role="listbox">
                  {navbarSearchResults.length > 0 ? (
                    navbarSearchResults.map((game) => {
                      const coverSrc = getCoverUrl(game.cover_path);
                      const title = game.display_name || game.name;
                      const platColor = PLATFORM_COLORS[game.platform] || "var(--accent)";
                      return (
                        <div
                          key={game.id}
                          className="app-navbar-search-item"
                          role="option"
                          onClick={() => {
                            setSelectedGame(game);
                            setSearchQuery("");
                            setSearchDropdownOpen(false);
                          }}
                        >
                          <div className="app-navbar-search-item-thumb">
                            {coverSrc ? (
                              <img src={coverSrc} alt={title} className="app-navbar-search-item-img" />
                            ) : (
                              <div className="app-navbar-search-item-placeholder">
                                {(title[0] || "?").toUpperCase()}
                              </div>
                            )}
                          </div>
                          <div className="app-navbar-search-item-info">
                            <span className="app-navbar-search-item-title">{title}</span>
                            <span className="app-navbar-search-item-meta">
                              <span
                                className="app-navbar-search-item-plat"
                                style={{
                                  borderColor: platColor,
                                  color: platColor,
                                }}
                              >
                                <ConsoleIcon platform={game.platform} size={11} />
                                <span>{game.platform}</span>
                              </span>
                              {game.release_year && (
                                <span className="app-navbar-search-item-year">{game.release_year}</span>
                              )}
                              {game.genre && (
                                <span className="app-navbar-search-item-genre">{getLocalizedGenreName(game.genre, t)}</span>
                              )}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="app-navbar-search-no-results">
                      {t("search.noResults", { query: searchQuery })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="app-header-right">
        <VinylPlayer games={games} mode="navbar" />
        {socialTriggerBtn}
      </div>
    </header>
  );
}
