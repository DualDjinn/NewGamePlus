export interface Game {
  id: string;
  name: string;
  display_name: string | null;
  platform: string;
  rom_path: string;
  core_name: string;
  cover_path: string | null;
  favorite: boolean;
  last_played: string | null;
  genre: string | null;
  play_time_secs?: number | null;
  hero_path?: string | null;
  logo_path?: string | null;
  custom_title?: boolean | null;
  developer?: string | null;
  publisher?: string | null;
  release_year?: number | null;
  region?: string | null;
  video_path?: string | null;
  rom_mtime?: number | null;
  added_at?: number | null;
  manual_exe?: boolean | null;
  players?: string | null;
}

export interface GameDetailSection {
  title: string;
  body: string;
}

export interface GameDetailsPayload {
  summary: string | null;
  sections?: GameDetailSection[];
  rating: number | null;
  review_summary: string | null;
  reviews_count: number | null;
  screenshots: string[];
  source: string | null;
  user_review: string | null;
  user_recommended: boolean | null;
  fetched_at: number;
  schema_version?: number;
  players?: string | null;
  language?: string | null;
}

export interface SGDBLogo {
  id: number;
  url: string;
  thumb: string;
  width: number;
  height: number;
  style?: string | null;
  language?: string | null;
  author?: {
    name?: string;
    avatar?: string;
  };
}

export interface SGDBHero {
  id: number;
  url: string;
  thumb: string;
  width: number;
  height: number;
  style?: string | null;
  author?: {
    name?: string;
    avatar?: string;
  };
}

export interface SGDBGrid {
  id: number;
  url: string;
  thumb: string;
  width: number;
  height: number;
  score?: number | null;
  author?: {
    name?: string;
    avatar?: string;
  };
}

export interface FixMatchCandidate {
  id: number;
  name: string;
  release_year: number | null;
  cover_thumb: string | null;
  cover_url: string | null;
  genre?: string | null;
  developer?: string | null;
  publisher?: string | null;
  platform?: string | null;
  region?: string | null;
}

export interface MusicTrack {
  id: string;
  file: string;
  file_path?: string;
  title: string;
  game: string;
  platform: string;
}

export interface ScanResult {
  games: Game[];
  cores_installed: string[];
  cores_needed: string[];
}

export type ThemeId = "gold" | "arcade" | "console" | "snes" | "crimson";
export type LayoutStyle = "immersive" | "arcade" | "bento";

export interface CustomPlatform {
  id: string;
  name: string;
  company?: string | null;
  color?: string | null;
  extensions: string[];
  core_name?: string | null;
}

export interface AppSettings {
  folders: string[];
  kiosk_mode: boolean;
  profiles: {
    name: string;
    favorites: string[];
    last_played?: Record<string, string>;
    play_time_secs?: Record<string, number>;
    theme?: string;
    layout_style?: LayoutStyle | string;
    steamgriddb_api_key?: string;
  }[];
  current_profile: string;
  platform_cores: Record<string, string>;
  theme?: ThemeId | string;
  layout_style?: LayoutStyle | string;
  bios_folder?: string | null;
  bios_folders?: string[];
  music_volume?: number;
  music_folders?: string[];
  last_emulator_check_secs?: number;
  auto_update_check?: boolean;
  controller_mapping?: ControllerMapping;
  custom_platform_logos?: Record<string, string>;
  custom_platforms?: CustomPlatform[];
}

export type Section = "home" | "library" | "favorites" | "stats" | "search" | "settings";

export type SettingsTab = "library" | "appearance" | "graphics" | "sound" | "emulation" | "integrations" | "system";
export type GraphicsConsole = "global" | "rpcs3" | "eden" | "citra" | "pcsx2" | "dolphin" | "ppsspp" | "ps1" | "n64" | "nds";

export type SortKey = "name" | "platform" | "last_played";

export interface GameMetadata {
  display_name: string | null;
  release_year: number | null;
  release_month: number | null;
  developer: string | null;
  publisher: string | null;
  genre: string | null;
  franchise: string | null;
  region: string | null;
  rating: string | null;
}

export interface Achievement {
  id: number;
  title: string;
  description: string;
  points: number;
  badge_name: string;
  date_earned: string | null;
  date_earned_hardcore: string | null;
}

export interface GameAchievementProgress {
  ra_game_id: number;
  game_title: string;
  console_name: string;
  icon_url: string;
  total: number;
  unlocked: number;
  unlocked_hc: number;
  completion_pct: number;
  achievements: Achievement[];
}

export interface EmulatorInfo {
  id: string;
  display_name: string;
  installed: boolean;
  installed_version: string | null;
  latest_version: string | null;
  update_available: boolean;
  exe_path?: string | null;
}

export interface ControllerMapping {
  btn_a: string;
  btn_b: string;
  btn_x: string;
  btn_y: string;
  btn_start: string;
  btn_select: string;
  btn_l: string;
  btn_r: string;
  btn_l2: string;
  btn_r2: string;
  btn_l3: string;
  btn_r3: string;
  dpad_up: string;
  dpad_down: string;
  dpad_left: string;
  dpad_right: string;
  l_stick_x_plus: string;
  l_stick_x_minus: string;
  l_stick_y_plus: string;
  l_stick_y_minus: string;
  r_stick_x_plus?: string;
  r_stick_x_minus?: string;
  r_stick_y_plus?: string;
  r_stick_y_minus?: string;
  analog_dpad_mode: string;
  swap_ab_xy: boolean;
  deadzone_pct?: number;
}

export interface ControllerConfigBundle {
  players: Record<number, ControllerMapping>;
  auto_console_mapping: boolean;
  platform_overrides: Record<string, ControllerMapping>;
}

export interface EmulatorSyncEntry {
  id: string;
  label: string;
  available: boolean;
  synced: boolean;
  config_path?: string | null;
}

export interface ControllerSyncStatus {
  emulators: EmulatorSyncEntry[];
}

export interface SaveSlotInfo {
  slot: number;
  has_save: boolean;
  screenshot_path?: string | null;
  timestamp_str?: string | null;
}

export interface PlaySession {
  game_id: string;
  started_at: number;
  secs: number;
}

export interface EdenRoomPlayer {
  nickname: string;
  username: string;
  gameId: number;
  gameName: string;
  avatarUrl: string;
}

export interface EdenRoom {
  address: string;
  port: number;
  name: string;
  description: string;
  hasPassword: boolean;
  maxPlayers: number;
  netVersion: number;
  owner: string;
  preferredGameId: number;
  preferredGameName: string;
  players: EdenRoomPlayer[];
}

export interface EdenHostRoomConfig {
  roomName: string;
  description?: string;
  port: number;
  maxPlayers: number;
  password?: string | null;
  preferredGame?: string;
  nickname?: string | null;
  isPublic?: boolean;
}

export interface EdenConnectedPlayer {
  nickname: string;
  gameName: string;
  fakeIp: string;
}

export interface EdenHostRoomStatus {
  active: boolean;
  mode: "native" | "idle";
  roomName: string;
  port: number;
  maxPlayers: number;
  hasPassword: boolean;
  preferredGame: string;
  localIp: string | null;
  publicIp: string | null;
  connectedPlayers: EdenConnectedPlayer[];
}
