import { describe, it, expect } from "vitest";
import { resolveControllerVisual } from "../shared";

describe("resolveControllerVisual", () => {
  it("resolves specific consoles to their dedicated controller SVG", () => {
    expect(resolveControllerVisual("SNES", "Estándar (Xbox)")).toBe("snes");
    expect(resolveControllerVisual("NES", "Estándar (Xbox)")).toBe("nes");
    expect(resolveControllerVisual("N64", "Estándar (Xbox)")).toBe("n64");
    expect(resolveControllerVisual("GAMECUBE", "Estándar (Xbox)")).toBe("gamecube");
    expect(resolveControllerVisual("GBA", "Estándar (Xbox)")).toBe("gba");
    expect(resolveControllerVisual("PS1", "Estándar (Xbox)")).toBe("dualshock");
    expect(resolveControllerVisual("PS2", "Estándar (Xbox)")).toBe("dualshock");
    expect(resolveControllerVisual("PS3", "Estándar (Xbox)")).toBe("dualshock");
    expect(resolveControllerVisual("PSP", "Estándar (Xbox)")).toBe("psp");
    expect(resolveControllerVisual("GENESIS", "Estándar (Xbox)")).toBe("genesis");
    expect(resolveControllerVisual("DREAMCAST", "Estándar (Xbox)")).toBe("dreamcast");
    expect(resolveControllerVisual("ARCADE", "Estándar (Xbox)")).toBe("arcade");
  });

  it("falls back to white Pro Controller for Switch/Wii/unknown consoles", () => {
    expect(resolveControllerVisual("SWITCH", "Nintendo (Retro)")).toBe("pro");
    expect(resolveControllerVisual("LYNX", "Nintendo (Retro)")).toBe("pro");
    expect(resolveControllerVisual("COLECOVISION", null)).toBe("pro");
  });

  it("switches controller visual by active profile when in global scope", () => {
    expect(resolveControllerVisual("__global__", "Estándar (Xbox)")).toBe("pro");
    expect(resolveControllerVisual("__global__", "Nintendo (Retro)")).toBe("snes");
    expect(resolveControllerVisual("__global__", "PlayStation (DualShock)")).toBe("dualshock");
    expect(resolveControllerVisual("__global__", "Arcade / Lucha")).toBe("arcade");
    expect(resolveControllerVisual("__global__", "Mi Perfil Custom")).toBe("pro");
  });
});
