import { describe, it, expect, beforeEach } from "vitest";
import {
  getCompanyIntroKey,
  resolveBootIntroForPlatform,
  setCompanyIntroVideo,
  setPlatformIntroVideo,
  isConsoleIntroEnabled,
  setConsoleIntroEnabled,
  getConsoleIntroVideoFit,
  setConsoleIntroVideoFit,
  getVideoFileBasename,
  CONSOLE_INTRO_ENABLED_KEY,
  CONSOLE_INTRO_VIDEOS_KEY,
  CONSOLE_INTRO_VIDEO_FIT_KEY,
} from "../consoleIntros";

describe("consoleIntros", () => {
  beforeEach(() => {
    localStorage.removeItem(CONSOLE_INTRO_ENABLED_KEY);
    localStorage.removeItem(CONSOLE_INTRO_VIDEOS_KEY);
    localStorage.removeItem(CONSOLE_INTRO_VIDEO_FIT_KEY);
  });

  it("maps platforms cleanly to their parent company intro key", () => {
    expect(getCompanyIntroKey("PS1")).toBe("playstation");
    expect(getCompanyIntroKey("PS2")).toBe("playstation");
    expect(getCompanyIntroKey("PSP")).toBe("playstation");
    expect(getCompanyIntroKey("SNES")).toBe("nintendo");
    expect(getCompanyIntroKey("GAMECUBE")).toBe("nintendo");
    expect(getCompanyIntroKey("SWITCH")).toBe("nintendo");
    expect(getCompanyIntroKey("SWITCH2")).toBe("nintendo");
    expect(getCompanyIntroKey("MEGA_DRIVE")).toBe("sega");
    expect(getCompanyIntroKey("DREAMCAST")).toBe("sega");
    expect(getCompanyIntroKey("XBOX360")).toBe("xbox");
    expect(getCompanyIntroKey("NEOGEO")).toBe("arcade");
    expect(getCompanyIntroKey("MAME")).toBe("arcade");
    expect(getCompanyIntroKey("PC")).toBe("pc");
    expect(getCompanyIntroKey("UNKNOWN_CUSTOM")).toBe("pc");
  });

  it("prioritizes specific platform video over company video over built-in animation", () => {
    // 1. Default: built-in animation (no video)
    const builtIn = resolveBootIntroForPlatform("PS2");
    expect(builtIn.company).toBe("playstation");
    expect(builtIn.videoPath).toBeNull();
    expect(builtIn.videoSource).toBeNull();

    // 2. Company video applies to all PlayStation consoles
    setCompanyIntroVideo("playstation", "C:\\Intros\\sony.mp4");
    const fromCompany = resolveBootIntroForPlatform("PS2");
    expect(fromCompany.videoPath).toBe("C:\\Intros\\sony.mp4");
    expect(fromCompany.videoSource).toBe("company");

    // 3. Platform-specific video overrides company video for PS2 only
    setPlatformIntroVideo("PS2", "C:\\Intros\\ps2_boot.webm");
    const fromPlatform = resolveBootIntroForPlatform("PS2");
    expect(fromPlatform.videoPath).toBe("C:\\Intros\\ps2_boot.webm");
    expect(fromPlatform.videoSource).toBe("platform");

    // PS1 still inherits the PlayStation company video
    const ps1 = resolveBootIntroForPlatform("PS1");
    expect(ps1.videoPath).toBe("C:\\Intros\\sony.mp4");
    expect(ps1.videoSource).toBe("company");

    // Clearing PS2 override restores company fallback
    setPlatformIntroVideo("PS2", null);
    expect(resolveBootIntroForPlatform("PS2").videoSource).toBe("company");
  });

  it("persists enabled flag and extracts video basenames", () => {
    expect(isConsoleIntroEnabled()).toBe(true);
    setConsoleIntroEnabled(false);
    expect(isConsoleIntroEnabled()).toBe(false);
    setConsoleIntroEnabled(true);
    expect(isConsoleIntroEnabled()).toBe(true);

    expect(getVideoFileBasename("C:\\Users\\Test\\Videos\\gc_boot.mp4")).toBe("gc_boot.mp4");
    expect(getVideoFileBasename("/home/user/intros/ps1.webm")).toBe("ps1.webm");

    expect(getConsoleIntroVideoFit()).toBe("contain");
    setConsoleIntroVideoFit("cover");
    expect(getConsoleIntroVideoFit()).toBe("cover");
    setConsoleIntroVideoFit("contain");
    expect(getConsoleIntroVideoFit()).toBe("contain");
  });
});
