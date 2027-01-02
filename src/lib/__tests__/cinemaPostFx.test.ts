import { describe, it, expect, vi } from "vitest";
import { measureTrackedWordCached, applyCinemaPostFx } from "../cinemaPostFx";

describe("cinemaPostFx", () => {
  it("caches glyph width measurements per font + text key", () => {
    const measureText = vi.fn((ch: string) => ({ width: ch.length * 10 }) as TextMetrics);
    const mockCtx = { font: "", measureText } as unknown as CanvasRenderingContext2D;

    const first = measureTrackedWordCached(mockCtx, "XBOX", "900 48px Space Grotesk");
    const second = measureTrackedWordCached(mockCtx, "XBOX", "900 48px Space Grotesk");

    expect(first).toBe(second);
    expect(first.glyphs).toHaveLength(4);
    expect(first.rawWidth).toBe(40);
    // measureText called once per character only on the first call
    expect(measureText).toHaveBeenCalledTimes(4);
  });

  it("applies vignette cleanly without throwing even when film grain pattern is unavailable", () => {
    const addColorStop = vi.fn();
    const fillRect = vi.fn();
    const mockCtx = {
      createRadialGradient: vi.fn(() => ({ addColorStop })),
      createPattern: vi.fn(() => null),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      fillRect,
      fillStyle: "",
      globalAlpha: 1,
      globalCompositeOperation: "source-over",
    } as unknown as CanvasRenderingContext2D;

    expect(() =>
      applyCinemaPostFx(mockCtx, 1280, 720, { lightMode: false, frameTick: 4 })
    ).not.toThrow();
    expect(fillRect).toHaveBeenCalledWith(0, 0, 1280, 720);
  });
});
