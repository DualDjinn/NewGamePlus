import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isConsoleIntroEnabled } from "./consoleIntros";
import type { Game, ScanResult, AppSettings, CustomPlatform, GameMetadata, SGDBHero, SGDBLogo, SGDBGrid, FixMatchCandidate, MusicTrack, EmulatorInfo, ControllerMapping, ControllerConfigBundle, ControllerSyncStatus, SaveSlotInfo } from "../types";

export function getCoverUrl(path: string | null | undefined): string {
  if (!path) return "";
  try {
    return convertFileSrc(path);
  } catch {
    return "";
  }
}

export async function scanAndFetchCores(folders: string[]): Promise<ScanResult> {
  return invoke<ScanResult>("scan_and_fetch_cores", { folders });
}

const launchAudio = typeof Audio !== "undefined" ? new Audio("/sounds/game_launch.mp3") : null;
let activeLaunchedRomPath: string | null = null;
let isGameLaunching = false;

export type PreLaunchIntroHandler = (romPath: string) => Promise<void>;
let preLaunchIntroHandler: PreLaunchIntroHandler | null = null;

export function registerPreLaunchIntroHandler(handler: PreLaunchIntroHandler | null): void {
  preLaunchIntroHandler = handler;
}

export function getActiveLaunchedRomPath(): string | null {
  return activeLaunchedRomPath;
}

// Global listeners: synchronize game lifecycle across all windows (e.g. main + F9 ingame overlay relaunch)
if (typeof window !== "undefined") {
  try {
    listen<{ game_id?: string; title?: string; platform?: string }>("game-started", (e) => {
      window.dispatchEvent(new CustomEvent("emulator-started", { detail: e.payload }));
      if (activeLaunchedRomPath === null) {
        activeLaunchedRomPath = e.payload?.game_id || "__external__";
        window.dispatchEvent(new CustomEvent("game-launched", { detail: e.payload }));
      }
    }).catch(() => {});

    listen<string>("retroarch-exited", (e) => {
      isGameLaunching = false;
      activeLaunchedRomPath = null;
      window.dispatchEvent(new CustomEvent("game-closed", { detail: { romPath: e.payload } }));
    }).catch(() => {});
  } catch {
    // Non-Tauri environment fallback
  }
}

export async function launchGame(
  romPath: string,
  options?: { skipIntro?: boolean }
): Promise<string> {
  // Guard Switch: sin prod.keys/firmware Eden muere al instante. Se abre el
  // modal guiado en vez de lanzar a ciegas. Retorna centinela (no throw) para
  // no disparar toasts de error en cada llamada.
  let switchHasEden = true;
  if (typeof window !== "undefined" && isSwitchRom(romPath)) {
    try {
      switchHasEden = await checkEden();
      if (switchHasEden) {
        const reqs = await getEdenRequirements();
        if (!reqs.has_prod_keys || !reqs.has_firmware) {
          window.dispatchEvent(
            new CustomEvent("eden-keys-required", { detail: { romPath } })
          );
          return "EdenKeysRequired";
        }
      }
    } catch {
      // Si el chequeo falla, el lanzamiento reportará el error real.
    }
  }
  // Guard BIOS (PS2, PS1 SwanStation, Neo Geo): evita que RetroArch abra y cierre en silencio.
  if (typeof window !== "undefined" && !isSwitchRom(romPath)) {
    try {
      const biosCheck = await checkBiosForRom(romPath);
      if (biosCheck.required && !biosCheck.has_bios) {
        window.dispatchEvent(
          new CustomEvent("bios-required", { detail: { romPath, check: biosCheck } })
        );
        return "BiosRequired";
      }
    } catch {
      // Si el chequeo falla (ej. entorno de tests), continuar normalmente.
    }
  }
  if (isGameLaunching || activeLaunchedRomPath !== null) {
    console.warn("Un juego ya se está ejecutando o iniciando.");
    return "Juego ya en ejecución";
  }
  isGameLaunching = true;
  activeLaunchedRomPath = romPath;

  const canRunConsoleIntro =
    typeof window !== "undefined" &&
    !options?.skipIntro &&
    preLaunchIntroHandler !== null &&
    isConsoleIntroEnabled() &&
    (!isSwitchRom(romPath) || switchHasEden);

  if (!canRunConsoleIntro && launchAudio) {
    const sfxVol = parseFloat(localStorage.getItem("newgameplus_sfx_volume") ?? "0.8");
    launchAudio.volume = isNaN(sfxVol) ? 0.8 : Math.max(0, Math.min(1, sfxVol));
    launchAudio.currentTime = 0;
    launchAudio.play().catch((err: unknown) => {
      console.warn("No se pudo reproducir el sonido de inicio:", err);
    });
  }

  window.dispatchEvent(new CustomEvent("game-launched", { detail: { romPath } }));

  if (canRunConsoleIntro && preLaunchIntroHandler) {
    try {
      await preLaunchIntroHandler(romPath);
    } catch (err) {
      console.warn("Error en la animación de arranque de consola:", err);
    }
  }

  try {
    const result = await invoke<string>("launch_game", { romPath });
    // Standalone emulator that exited synchronously:
    if (result === "Game exited cleanly") {
      isGameLaunching = false;
      activeLaunchedRomPath = null;
      window.dispatchEvent(new CustomEvent("game-closed", { detail: { romPath } }));
    }
    return result;
  } catch (err) {
    // Launch failed: reset state and dispatch game-closed so music and UI resume
    isGameLaunching = false;
    activeLaunchedRomPath = null;
    window.dispatchEvent(new CustomEvent("game-closed", { detail: { romPath } }));
    const errText = err instanceof Error ? err.message : String(err);
    const missingMatch = errText.match(/EMULATOR_MISSING:([a-z0-9_-]+)/i);
    if (missingMatch && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("emulator-missing", {
          detail: { emulatorId: missingMatch[1].toLowerCase(), romPath },
        })
      );
      return "EmulatorMissing";
    }
    throw err;
  } finally {
    isGameLaunching = false;
  }
}

export async function toggleFavorite(gameId: string): Promise<boolean> {
  return invoke<boolean>("toggle_favorite", { gameId });
}

export async function getGames(): Promise<Game[]> {
  return invoke<Game[]>("get_games");
}

export async function checkRetroarch(): Promise<boolean> {
  return invoke<boolean>("check_retroarch");
}

export async function checkEden(): Promise<boolean> {
  return invoke<boolean>("check_eden");
}

const SWITCH_ROM_EXTS = ["nsp", "xci", "nsz", "xcz", "nca", "nro"];

export function isSwitchRom(romPath: string): boolean {
  const ext = romPath.split(".").pop()?.toLowerCase() ?? "";
  return SWITCH_ROM_EXTS.includes(ext);
}

export interface EdenRequirements {
  has_prod_keys: boolean;
  has_firmware: boolean;
  keys_dir: string;
  firmware_dir: string;
}

export async function getEdenRequirements(): Promise<EdenRequirements> {
  return invoke<EdenRequirements>("eden_requirements");
}

export async function openEdenKeysFolder(): Promise<void> {
  return invoke<void>("open_eden_keys_folder");
}

export async function openEdenFirmwareFolder(): Promise<void> {
  return invoke<void>("open_eden_firmware_folder");
}

export async function importEdenKeysFrom(srcDir: string): Promise<EdenRequirements> {
  return invoke<EdenRequirements>("import_eden_keys_from", { srcDir });
}

export async function importEdenFirmwareFrom(srcDir: string): Promise<EdenRequirements> {
  return invoke<EdenRequirements>("import_eden_firmware_from", { srcDir });
}

export interface EdenDlcStatus {
  installed_entries: number;
  staging_count: number;
  staging_dir: string;
}

export async function getEdenDlcStatus(): Promise<EdenDlcStatus> {
  return invoke<EdenDlcStatus>("eden_dlc_status");
}

export async function stageEdenUpdateFiles(files: string[]): Promise<EdenDlcStatus> {
  return invoke<EdenDlcStatus>("stage_eden_update_files", { files });
}

export async function openEdenGui(): Promise<string> {
  return invoke<string>("open_eden_gui");
}

export interface InstalledNspRecord {
  id: string;
  file_name: string;
  title_id: string | null;
  kind: "update" | "dlc" | "base" | "unknown" | string;
  installed_at: number;
  total_bytes: number;
  nca_count: number;
  nca_rel_paths: string[];
}

export interface NspInstallResult {
  installed: InstalledNspRecord[];
  warnings: string[];
  total_ncas: number;
  total_bytes: number;
}

export interface NspInstallProgress {
  file_name: string;
  file_index: number;
  total_files: number;
  bytes_done: number;
  bytes_total: number;
  percent: number;
  stage: string;
}

export async function installEdenNspFiles(files: string[]): Promise<NspInstallResult> {
  return invoke<NspInstallResult>("install_eden_nsp_files", { files });
}

export async function listEdenInstalledNsp(): Promise<InstalledNspRecord[]> {
  return invoke<InstalledNspRecord[]>("list_eden_installed_nsp");
}

export async function uninstallEdenNsp(recordId: string): Promise<InstalledNspRecord[]> {
  return invoke<InstalledNspRecord[]>("uninstall_eden_nsp", { recordId });
}

export interface EmulatorsDirInfo {
  path: string;
  is_custom: boolean;
  default_path: string;
}

export async function getEmulatorsDir(): Promise<EmulatorsDirInfo> {
  return invoke<EmulatorsDirInfo>("get_emulators_dir");
}

export async function setEmulatorsDir(
  path: string | null,
  migrate = true
): Promise<EmulatorsDirInfo> {
  return invoke<EmulatorsDirInfo>("set_emulators_dir", { path, migrate });
}

export async function openEmulatorsDir(): Promise<void> {
  return invoke<void>("open_emulators_dir");
}

// Evento local (no Tauri): launchGame lo dispara cuando faltan keys/firmware.
// App.tsx lo escucha una vez y abre EdenKeysModal: cubre modal, cards, hero,
// arcade wheel y mando sin tocar cada llamada.
export function onEdenKeysRequired(cb: (romPath: string) => void): () => void {
  const handler = (e: Event) => {
    const romPath = (e as CustomEvent<{ romPath: string }>).detail?.romPath;
    if (romPath) cb(romPath);
  };
  window.addEventListener("eden-keys-required", handler);
  return () => window.removeEventListener("eden-keys-required", handler);
}

export function onEmulatorMissing(
  cb: (payload: { emulatorId: string; romPath: string }) => void
): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<{ emulatorId: string; romPath: string }>).detail;
    if (detail?.emulatorId && detail?.romPath) cb(detail);
  };
  window.addEventListener("emulator-missing", handler);
  return () => window.removeEventListener("emulator-missing", handler);
}

export async function getSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("get_settings");
}

export async function saveSettings(folders: string[], kioskMode?: boolean): Promise<void> {
  return invoke<void>("save_settings", { folders, kioskMode });
}

export async function setKioskMode(enabled: boolean): Promise<void> {
  return invoke<void>("set_kiosk_mode", { enabled });
}

export async function setAutoUpdateCheck(enabled: boolean): Promise<void> {
  return invoke<void>("set_auto_update_check", { enabled });
}

export async function setTheme(theme: string): Promise<void> {
  return invoke<void>("set_theme", { theme });
}

export async function setLayoutStyle(style: string): Promise<void> {
  return invoke<void>("set_layout_style", { style });
}

export async function createProfile(name: string): Promise<void> {
  return invoke<void>("create_profile", { name });
}

export async function deleteProfile(name: string): Promise<void> {
  return invoke<void>("delete_profile", { name });
}

export async function switchProfile(name: string): Promise<void> {
  return invoke<void>("switch_profile", { name });
}

export async function renameProfile(oldName: string, newName: string): Promise<void> {
  return invoke<void>("rename_profile", { oldName, newName });
}

export async function exportLibrary(): Promise<string> {
  return invoke<string>("export_library");
}

export async function importLibrary(json: string): Promise<void> {
  return invoke<void>("import_library", { json });
}

export async function getErrorLogs(): Promise<string> {
  return invoke<string>("get_error_logs");
}

export async function getGameMetadata(romPath: string): Promise<GameMetadata | null> {
  return invoke<GameMetadata | null>("get_game_metadata", { romPath });
}

export async function savePlatformCores(cores: Record<string, string>): Promise<void> {
  return invoke<void>("save_platform_cores", { cores });
}

export async function saveBiosFolders(folders: string[]): Promise<void> {
  return invoke<void>("save_bios_folders", { folders });
}

export async function getBiosFolders(): Promise<string[]> {
  return invoke<string[]>("get_bios_folders");
}

export function onRetroarchExited(cb: (romPath: string) => void) {
  return listen<string>("retroarch-exited", (e) => cb(e.payload));
}

export interface ScanProgressEvent {
  phase: "scan" | "roms" | "cores";
  current: number;
  total: number;
  label?: string;
}

export function onScanProgress(cb: (data: ScanProgressEvent) => void) {
  return listen("scan-progress", (e) => cb(e.payload as ScanProgressEvent));
}

export function onSetupStatus(cb: (msg: string) => void) {
  return listen<string>("setup-status", (e) => cb(e.payload));
}

export function onCoversUpdated(cb: () => void) {
  return listen("covers-updated", () => cb());
}

export {
  saveRACredentials,
  getRACredentials,
  clearRACredentials,
  getGameAchievements,
  refreshGameAchievements,
  setCheevosHardcore,
} from "./api";

export async function saveSteamGridDBKey(apiKey: string): Promise<void> {
  return invoke<void>("save_steamgriddb_key", { apiKey });
}

export async function getSteamGridDBKey(): Promise<boolean> {
  return invoke<boolean>("get_steamgriddb_key");
}

export async function clearSteamGridDBKey(): Promise<void> {
  return invoke<void>("clear_steamgriddb_key");
}

export interface SGDBGameOption {
  id: number;
  name: string;
  release_year: number | null;
}

export async function searchSteamGridDBGames(query: string): Promise<SGDBGameOption[]> {
  return invoke<SGDBGameOption[]>("search_steamgriddb_games", { query });
}

export async function getSteamGridDBHeroesByGame(sgdbGameId: number): Promise<SGDBHero[]> {
  return invoke<SGDBHero[]>("get_steamgriddb_heroes_by_game", { sgdbGameId });
}

export async function getSteamGridDBLogosByGame(sgdbGameId: number): Promise<SGDBLogo[]> {
  return invoke<SGDBLogo[]>("get_steamgriddb_logos_by_game", { sgdbGameId });
}

export async function searchSteamGridDBHeroes(gameName: string): Promise<SGDBHero[]> {
  return invoke<SGDBHero[]>("search_steamgriddb_heroes", { gameName });
}

export async function setGameHero(gameId: string, heroUrl: string): Promise<string> {
  return invoke<string>("set_game_hero", { gameId, heroUrl });
}

export async function removeGameHero(gameId: string): Promise<void> {
  return invoke<void>("remove_game_hero", { gameId });
}

export async function searchSteamGridDBLogos(gameName: string): Promise<SGDBLogo[]> {
  return invoke<SGDBLogo[]>("search_steamgriddb_logos", { gameName });
}

export async function setGameLogo(gameId: string, logoUrl: string): Promise<string> {
  return invoke<string>("set_game_logo", { gameId, logoUrl });
}

export async function removeGameLogo(gameId: string): Promise<void> {
  return invoke<void>("remove_game_logo", { gameId });
}

export async function autoDownloadHero(gameId: string, query?: string): Promise<string> {
  return invoke<string>("auto_download_steamgrid_hero", { gameId, query });
}

export async function autoDownloadLogo(gameId: string, query?: string): Promise<string> {
  return invoke<string>("auto_download_steamgrid_logo", { gameId, query });
}

export interface SteamGridBatchProgressEvent {
  current_index: number;
  total: number;
  game_id: string;
  game_name: string;
  status: "downloading" | "done_game" | "skipped" | "complete" | "cancelled";
  percent: number;
  downloaded_heroes: number;
  downloaded_logos: number;
  skipped_count: number;
  failed_count: number;
}

export async function batchScrapeSteamGrid(
  scrapeHeroes: boolean,
  scrapeLogos: boolean,
  onlyMissing: boolean
): Promise<void> {
  return invoke("batch_scrape_steamgrid_assets", {
    scrapeHeroes,
    scrapeLogos,
    onlyMissing,
  });
}

export async function cancelBatchScrapeSteamGrid(): Promise<void> {
  return invoke("cancel_batch_scrape_steamgrid");
}

export function onSteamGridBatchProgress(cb: (payload: SteamGridBatchProgressEvent) => void) {
  return listen<SteamGridBatchProgressEvent>("scrape-steamgrid-progress", (e) => cb(e.payload));
}

export interface GraphicsSettings {
  video_smooth: boolean;
  video_scale_integer: boolean;
  aspect_ratio: string;
  audio_driver?: string;
  audio_device?: string;
  audio_latency?: number;
  audio_volume?: number;
  core_options: Record<string, string>;
}

export async function getGraphicsSettings(): Promise<GraphicsSettings> {
  return invoke<GraphicsSettings>("get_graphics_settings");
}

export async function saveGraphicsSettings(graphics: GraphicsSettings): Promise<void> {
  return invoke<void>("save_graphics_settings", { graphics });
}

export interface Rpcs3Graphics {
  available: boolean;
  config_path: string;
  renderer: string;
  resolution_scale: string;
  anisotropic_filter: string;
  frame_limit: string;
  vsync: boolean;
}

export interface EdenGraphics {
  available: boolean;
  config_path: string;
  backend: string;
  resolution_setup: string;
  scaling_filter: string;
  anti_aliasing: string;
  aspect_ratio: string;
  use_vsync: string;
  docked_mode: boolean;
}

export interface AzaharGraphics {
  available: boolean;
  config_path: string;
  graphics_api: string;
  resolution_factor: string;
  texture_filter_name: string;
  layout_option: string;
  linear_filter: boolean;
  vsync: boolean;
}

export interface StandaloneGraphicsSettings {
  rpcs3: Rpcs3Graphics;
  eden: EdenGraphics;
  azahar: AzaharGraphics;
}

export async function getStandaloneGraphics(): Promise<StandaloneGraphicsSettings> {
  return invoke<StandaloneGraphicsSettings>("get_standalone_graphics");
}

export async function saveStandaloneGraphics(
  settings: StandaloneGraphicsSettings
): Promise<void> {
  return invoke<void>("save_standalone_graphics", { settings });
}

export async function getAudioOutputDevices(): Promise<string[]> {
  return invoke<string[]>("get_audio_output_devices");
}

export async function getMusicTracks(): Promise<MusicTrack[]> {
  return invoke<MusicTrack[]>("get_music_tracks");
}

export async function openMusicFolder(): Promise<void> {
  return invoke<void>("open_music_folder");
}

export async function saveMusicVolume(volume: number): Promise<void> {
  return invoke<void>("save_music_volume", { volume });
}

export async function getMusicVolume(): Promise<number> {
  return invoke<number>("get_music_volume");
}

export async function saveMusicFolders(folders: string[]): Promise<void> {
  return invoke<void>("save_music_folders", { folders });
}

export async function getMusicFolders(): Promise<string[]> {
  return invoke<string[]>("get_music_folders");
}

export async function fixMatchSearch(
  title: string,
  year?: number | null,
  agent?: string,
  platform?: string
): Promise<FixMatchCandidate[]> {
  return invoke<FixMatchCandidate[]>("fix_match_search", {
    title,
    year: year || null,
    agent: agent || "steamgriddb",
    platform: platform || null,
  });
}

export async function fixMatchGetCovers(gameId: number): Promise<SGDBGrid[]> {
  return invoke<SGDBGrid[]>("fix_match_get_covers", { gameId });
}

export async function applyFixMatch(
  gameId: string,
  newTitle?: string | null,
  coverUrl?: string | null,
  releaseYear?: number | null,
  genre?: string | null,
  developer?: string | null,
  publisher?: string | null,
  region?: string | null,
  applyMetadata: boolean = true,
  applyCover: boolean = true
): Promise<Game> {
  return invoke<Game>("apply_fix_match", {
    gameId,
    newTitle: newTitle || null,
    coverUrl: coverUrl || null,
    releaseYear: releaseYear || null,
    genre: genre || null,
    developer: developer || null,
    publisher: publisher || null,
    region: region || null,
    applyMetadata,
    applyCover,
  });
}

export async function updateGameTitle(
  gameId: string,
  newTitle: string
): Promise<Game> {
  return invoke<Game>("update_game_title", {
    gameId,
    newTitle,
  });
}

export async function associatePcExe(gameId: string, exePath: string): Promise<Game> {
  return invoke<Game>("associate_pc_exe", { gameId, exePath });
}

export async function clearPcExe(gameId: string): Promise<Game> {
  return invoke<Game>("clear_pc_exe", { gameId });
}

export async function updateGamePlatform(gameId: string, platform: string): Promise<Game> {
  return invoke<Game>("update_game_platform", { gameId, platform });
}

export async function addManualPcGame(
  exePath: string,
  name?: string,
  platform?: string
): Promise<Game> {
  return invoke<Game>("add_manual_pc_game", {
    exePath,
    name: name ?? null,
    platform: platform ?? null,
  });
}

export async function setPlatformLogo(platform: string, imagePath: string): Promise<string> {
  return invoke<string>("set_platform_logo", { platform, imagePath });
}

export async function clearPlatformLogo(platform: string): Promise<void> {
  return invoke("clear_platform_logo", { platform });
}

export async function upsertCustomPlatform(platform: CustomPlatform): Promise<CustomPlatform[]> {
  return invoke<CustomPlatform[]>("upsert_custom_platform", { platform });
}

export async function deleteCustomPlatform(id: string): Promise<CustomPlatform[]> {
  return invoke<CustomPlatform[]>("delete_custom_platform", { id });
}

export type { CastNetworkInfo, LanDevice, SunshineStatus } from "./api";
export {
  getCastNetworkInfo,
  openWirelessDisplay,
  discoverLanDevices,
  checkSunshineStatus,
  startSunshine,
  stopSunshine,
  downloadSunshinePortable,
  pairMoonlightPin,
} from "./api";

export async function isWindowFullscreen(): Promise<boolean> {
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return await getCurrentWindow().isFullscreen();
  } catch {
    return false;
  }
}

export async function toggleWindowFullscreen(): Promise<boolean> {
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    const isFull = await win.isFullscreen();
    await win.setFullscreen(!isFull);
    return !isFull;
  } catch {
    return false;
  }
}

export interface SaveSlot {
  file: string;
  thumbnail: string | null;
  modified: number;
  size: number;
}

export interface RunningGameInfo {
  rom_path: string;
  game_id: string;
  game_name: string;
  platform?: string | null;
  cover_path?: string | null;
  hero_path?: string | null;
  logo_path?: string | null;
  developer?: string | null;
  release_year?: number | null;
}

export interface PauseOpenPayload {
  screenshot_path?: string | null;
  game_id?: string | null;
}

// In-Game Save State & Overlay Controls (saveState.md)
export async function saveSlot(slotNum: number): Promise<SaveSlot> {
  return invoke<SaveSlot>("save_slot", { slotNum });
}

export async function loadSlot(gameId: string, file: string): Promise<string> {
  return invoke<string>("load_slot", { gameId, file });
}

export async function listSlots(gameId: string): Promise<SaveSlot[]> {
  return invoke<SaveSlot[]>("list_slots", { gameId });
}

export async function deleteSlot(gameId: string, file: string): Promise<void> {
  return invoke<void>("delete_slot", { gameId, file });
}

export async function runningGame(): Promise<RunningGameInfo | null> {
  return invoke<RunningGameInfo | null>("running_game");
}

export async function isGameRunning(): Promise<boolean> {
  return invoke<boolean>("is_game_running");
}

export async function ingameContinue(): Promise<void> {
  return invoke<void>("ingame_continue");
}

export async function ingameQuit(): Promise<string> {
  return invoke<string>("ingame_quit");
}

export async function ingameVolume(steps: number): Promise<void> {
  return invoke<void>("ingame_volume", { steps });
}

export async function ingameMute(): Promise<void> {
  return invoke<void>("ingame_mute");
}

export async function ingameReset(): Promise<void> {
  return invoke<void>("ingame_reset");
}

export async function ingameGetPauseFrame(): Promise<string | null> {
  return invoke<string | null>("ingame_get_pause_frame");
}

// Backward compatibility helpers
export async function inGameResume(): Promise<void> {
  return ingameContinue();
}

export async function inGameSaveState(_gameId?: string | null, slot?: number): Promise<string> {
  const s = await saveSlot(slot ?? 1);
  return `Estado guardado en ${s.file}`;
}

export async function inGameLoadState(slot?: number): Promise<string> {
  const game = await runningGame();
  if (!game) throw new Error("No hay juego en ejecución");
  return loadSlot(game.game_id, `slot_${slot ?? 1}.state`);
}

export async function getSavestateSlots(gameId: string): Promise<SaveSlotInfo[]> {
  const slots = await listSlots(gameId);
  return [1, 2, 3, 4, 5].map((slotNum) => {
    const found = slots.find((s) => s.file === `slot_${slotNum}.state`);
    return {
      slot: slotNum,
      has_save: !!found,
      screenshot_path: found?.thumbnail ?? null,
      timestamp_str: found ? new Date(found.modified * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null,
    };
  });
}

export async function getControllerMapping(): Promise<ControllerMapping> {
  return invoke<ControllerMapping>("get_controller_mapping");
}

export async function saveControllerMapping(mapping: ControllerMapping): Promise<void> {
  return invoke<void>("save_controller_mapping", { mapping });
}

export async function getAllControllerMappings(): Promise<ControllerConfigBundle> {
  return invoke<ControllerConfigBundle>("get_all_controller_mappings");
}

export async function saveAllControllerMappings(
  bundle: ControllerConfigBundle
): Promise<ControllerSyncStatus> {
  return invoke<ControllerSyncStatus>("save_all_controller_mappings", { bundle });
}

export async function getControllerSyncStatus(): Promise<ControllerSyncStatus> {
  return invoke<ControllerSyncStatus>("get_controller_sync_status");
}

export async function ingameApplyMappingSeamless(): Promise<string> {
  return invoke<string>("ingame_apply_mapping_seamless");
}

export async function inGameSetVolume(volume: number): Promise<void> {
  return invoke<void>("in_game_volume", { steps: volume > 50 ? 1 : -1 });
}

export async function inGameQuit(): Promise<void> {
  await ingameQuit();
}

export function onInGamePauseOpen(cb: (payload: PauseOpenPayload) => void) {
  return listen<any>("in-game-pause-open", (event) => {
    if (typeof event.payload === "string" || event.payload === null) {
      cb({ screenshot_path: event.payload, game_id: null });
    } else {
      cb(event.payload);
    }
  });
}

export function onInGamePauseClose(cb: () => void) {
  return listen("in-game-pause-close", () => cb());
}

// Emuladores: versiones y actualizaciones
export async function getEmulatorVersions(): Promise<EmulatorInfo[]> {
  return invoke<EmulatorInfo[]>("get_emulator_versions");
}

export async function checkEmulatorUpdates(): Promise<EmulatorInfo[]> {
  return invoke<EmulatorInfo[]>("check_emulator_updates");
}

export async function updateEmulator(id: string): Promise<string> {
  return invoke<string>("update_emulator", { id });
}

export async function updateAllCores(): Promise<string[]> {
  return invoke<string[]>("update_all_cores");
}

export function onEmulatorUpdates(cb: (infos: EmulatorInfo[]) => void) {
  return listen<EmulatorInfo[]>("emulator-updates-available", (e) => cb(e.payload));
}

export async function findGameVideo(romPath: string, gameId: string): Promise<string | null> {
  try {
    return await invoke<string | null>("find_game_video", { romPath, gameId });
  } catch {
    return null;
  }
}

export interface ScreenScraperConfigStatus {
  has_dev_credentials: boolean;
  dev_id: string | null;
  has_user_credentials: boolean;
  username: string | null;
}

export interface ScrapeResult {
  success: boolean;
  video_path: string | null;
  logo_path: string | null;
  message: string;
}

export async function saveScreenscraperConfig(
  devId: string,
  devPass: string,
  user?: string | null,
  pass?: string | null
): Promise<void> {
  return await invoke("save_screenscraper_config", {
    devId,
    devPass,
    user: user || null,
    pass: pass || null,
  });
}

export async function getScreenscraperConfig(): Promise<ScreenScraperConfigStatus> {
  return await invoke<ScreenScraperConfigStatus>("get_screenscraper_config");
}

export async function clearScreenscraperConfig(): Promise<void> {
  return await invoke("clear_screenscraper_config");
}

export async function scrapeGameVideo(
  gameId: string,
  romPath: string,
  platform: string,
  gameName: string,
  downloadLogo?: boolean
): Promise<ScrapeResult> {
  return await invoke<ScrapeResult>("scrape_game_video", {
    gameId,
    romPath,
    platform,
    gameName,
    downloadLogo: downloadLogo ?? true,
  });
}

export interface SsVideoCandidate {
  id: string;
  title: string;
  system_name: string;
  system_id?: string | null;
  has_video: boolean;
}

export async function searchScreenscraperVideos(
  query: string,
  platform?: string | null
): Promise<SsVideoCandidate[]> {
  return await invoke<SsVideoCandidate[]>("search_screenscraper_videos", {
    query,
    platform: platform && platform !== "ALL" ? platform : null,
  });
}

export async function downloadScreenscraperVideoById(
  gameId: string,
  romPath: string,
  ssGameId: string,
  downloadLogo?: boolean
): Promise<ScrapeResult> {
  return await invoke<ScrapeResult>("download_screenscraper_video_by_id", {
    gameId,
    romPath,
    ssGameId,
    downloadLogo: downloadLogo ?? false,
  });
}

export interface ScrapeVideoProgressPayload {
  game_id: string;
  percent: number;
  stage: string;
}

export function onScrapeVideoProgress(cb: (payload: ScrapeVideoProgressPayload) => void) {
  return listen<ScrapeVideoProgressPayload>("scrape-video-progress", (e) => cb(e.payload));
}

export interface LocalVideoStats {
  total_games: number;
  games_with_video: number;
  games_missing_video: number;
}

export async function saveVideoFolders(folders: string[]): Promise<void> {
  return await invoke("save_video_folders", { folders });
}

export async function getVideoFolders(): Promise<string[]> {
  return await invoke<string[]>("get_video_folders");
}

export async function scanLocalVideos(): Promise<LocalVideoStats> {
  return await invoke<LocalVideoStats>("scan_local_videos");
}

export interface BatchScrapeProgressEvent {
  current_index: number;
  total: number;
  game_id: string;
  game_name: string;
  status: "downloading" | "success" | "skipped" | "failed" | "completed" | "cancelled";
  percent: number;
  downloaded_count: number;
  skipped_count: number;
  failed_count: number;
}

export async function scrapeLibraryVideos(onlyMissing: boolean): Promise<void> {
  return await invoke("scrape_library_videos", { onlyMissing });
}

export async function cancelScrapeLibraryVideos(): Promise<void> {
  return await invoke("cancel_scrape_library_videos");
}

// Netplay API
export interface NetplaySession {
  session_id: string;
  port: number;
  address: string;
  is_host: boolean;
  pid: number;
  rom_crc32?: string | null;
}

export async function findRomByCrc32(platform: string, crc32: string): Promise<string | null> {
  return invoke<string | null>("find_rom_by_crc32", { platform, crc32 });
}

export async function netplayCreateRoom(
  coreName: string,
  romPath: string,
  port: number
): Promise<NetplaySession> {
  return invoke<NetplaySession>("netplay_create_room", { coreName, romPath, port });
}

export async function netplayJoinRoom(
  coreName: string,
  romPath: string,
  address: string,
  port: number,
  sessionId: string
): Promise<NetplaySession> {
  return invoke<NetplaySession>("netplay_join_room", {
    coreName,
    romPath,
    address,
    port,
    sessionId,
  });
}

export async function netplayStop(): Promise<void> {
  return invoke<void>("netplay_stop");
}

export async function remoteCoopCheckVigem(): Promise<boolean> {
  return invoke<boolean>("remote_coop_check_vigem");
}

export async function remoteCoopStartGamepad(): Promise<void> {
  return invoke<void>("remote_coop_start_gamepad");
}

export async function remoteCoopUpdateGamepad(
  buttons: number,
  leftTrigger: number,
  rightTrigger: number,
  thumbLx: number,
  thumbLy: number,
  thumbRx: number,
  thumbRy: number
): Promise<void> {
  return invoke<void>("remote_coop_update_gamepad", {
    buttons,
    leftTrigger,
    rightTrigger,
    thumbLx,
    thumbLy,
    thumbRx,
    thumbRy,
  });
}

export async function remoteCoopStopGamepad(): Promise<void> {
  return invoke<void>("remote_coop_stop_gamepad");
}

export async function remoteCoopStartWebServer(
  supabaseUrl: string,
  supabaseAnonKey: string,
  roomId: string,
  gameTitle: string,
  platform: string
): Promise<string> {
  return invoke<string>("remote_coop_start_web_server", {
    supabaseUrl,
    supabaseAnonKey,
    roomId,
    gameTitle,
    platform,
  });
}

export async function remoteCoopStopWebServer(): Promise<void> {
  return invoke<void>("remote_coop_stop_web_server");
}

export function onScrapeBatchProgress(cb: (payload: BatchScrapeProgressEvent) => void) {
  return listen<BatchScrapeProgressEvent>("scrape-batch-progress", (e) => cb(e.payload));
}






export interface BiosCheckResult {
  required: boolean;
  has_bios: boolean;
  platform: string;
  platform_label: string;
  expected_files: string[];
  bios_dir: string;
}

export async function checkBiosForRom(romPath: string): Promise<BiosCheckResult> {
  return invoke<BiosCheckResult>("check_bios_for_rom", { romPath });
}

export async function addBiosFolderAndRecheck(
  folder: string,
  romPath: string
): Promise<BiosCheckResult> {
  return invoke<BiosCheckResult>("add_bios_folder_and_recheck", { folder, romPath });
}

export async function openBiosFolder(biosDir: string): Promise<void> {
  return invoke<void>("open_bios_folder", { biosDir });
}

export function onBiosRequired(
  cb: (detail: { romPath: string; check: BiosCheckResult }) => void
): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<{ romPath?: string; check?: BiosCheckResult }>).detail;
    if (detail?.romPath && detail?.check) {
      cb({ romPath: detail.romPath, check: detail.check });
    }
  };
  window.addEventListener("bios-required", handler);
  return () => window.removeEventListener("bios-required", handler);
}

const inFlightGameDetails = new Map<string, Promise<import("../types").GameDetailsPayload>>();

export async function fetchGameDetails(
  gameId: string,
  force = false,
  lang?: string
): Promise<import("../types").GameDetailsPayload> {
  let activeLang = lang;
  if (!activeLang) {
    try {
      const saved = localStorage.getItem("newgameplus_language") || "es";
      activeLang = saved.toLowerCase().startsWith("en") ? "en" : "es";
    } catch {
      activeLang = "es";
    }
  }
  const key = `${gameId}::${activeLang}`;
  if (!force) {
    const pending = inFlightGameDetails.get(key);
    if (pending) return pending;
  }
  const req = invoke<import("../types").GameDetailsPayload>("fetch_game_details", {
    gameId,
    force,
    lang: activeLang,
  }).finally(() => {
    if (inFlightGameDetails.get(key) === req) {
      inFlightGameDetails.delete(key);
    }
  });
  inFlightGameDetails.set(key, req);
  return req;
}

export async function saveUserReview(
  gameId: string,
  review: string,
  recommended: boolean
): Promise<import("../types").GameDetailsPayload> {
  return invoke("save_user_review", { gameId, review, recommended });
}

export async function getPlaySessions(
  days = 84
): Promise<import("../types").PlaySession[]> {
  try {
    return await invoke("get_play_sessions", { days });
  } catch {
    return [];
  }
}

export async function getCachedAchievementsSummary(): Promise<
  import("../types").GameAchievementProgress[]
> {
  try {
    const res = await invoke<import("../types").GameAchievementProgress[]>(
      "get_cached_achievements_summary"
    );
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

// Eden (Nintendo Switch) Multiplayer Rooms API
export async function fetchEdenRooms(
  lobbyUrlOverride?: string | null
): Promise<import("../types").EdenRoom[]> {
  return invoke<import("../types").EdenRoom[]>("fetch_eden_rooms", {
    lobbyUrlOverride: lobbyUrlOverride ?? null,
  });
}

export async function launchEdenMultiplayer(params: {
  romPath: string;
  address: string;
  port: number;
  nickname: string;
  password?: string | null;
}): Promise<string> {
  return invoke<string>("launch_eden_multiplayer", {
    romPath: params.romPath,
    address: params.address,
    port: params.port,
    nickname: params.nickname,
    password: params.password?.trim() ? params.password.trim() : null,
  });
}

export async function startEdenRoom(
  config: import("../types").EdenHostRoomConfig
): Promise<import("../types").EdenHostRoomStatus> {
  return invoke<import("../types").EdenHostRoomStatus>("start_eden_room", { config });
}

export async function stopEdenRoom(): Promise<void> {
  return invoke<void>("stop_eden_room");
}

export async function getEdenRoomStatus(): Promise<import("../types").EdenHostRoomStatus> {
  return invoke<import("../types").EdenHostRoomStatus>("get_eden_room_status");
}

export interface MetadataBackfillProgressEvent {
  current: number;
  total: number;
  game_name: string;
  updated: number;
}

export interface BackfillMetadataResult {
  checked: number;
  updated: number;
  remaining: number;
}

export async function backfillMissingMetadata(): Promise<BackfillMetadataResult> {
  return invoke<BackfillMetadataResult>("backfill_missing_metadata");
}

export function onMetadataBackfillProgress(
  callback: (ev: MetadataBackfillProgressEvent) => void
): Promise<() => void> {
  return listen<MetadataBackfillProgressEvent>("metadata-backfill-progress", (e) =>
    callback(e.payload)
  );
}
