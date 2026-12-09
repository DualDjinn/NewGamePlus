// One-time migration of legacy localStorage keys to the newgameplus_ namespace.
const LEGACY_PREFIX = "gameflix_";
const NEW_PREFIX = "newgameplus_";

const LEGACY_SUFFIXES = [
  "intro_enabled",
  "intro_sound",
  "preview_video_muted",
  "preview_video_volume",
  "custom_controller_profiles",
  "player_active_profiles",
  "player_mappings",
  "region_pref",
  "music_volume",
  "sfx_volume",
  "language",
];

if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
  try {
    for (const suffix of LEGACY_SUFFIXES) {
      const oldKey = `${LEGACY_PREFIX}${suffix}`;
      const newKey = `${NEW_PREFIX}${suffix}`;
      const oldVal = localStorage.getItem(oldKey);
      if (oldVal !== null && localStorage.getItem(newKey) === null) {
        localStorage.setItem(newKey, oldVal);
      }
      if (oldVal !== null) {
        localStorage.removeItem(oldKey);
      }
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}
