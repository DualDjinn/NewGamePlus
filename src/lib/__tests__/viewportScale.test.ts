import { describe, it, expect } from "vitest";
import { computeProportionalZoom, MIN_ZOOM, MAX_ZOOM } from "../viewportScale";

describe("computeProportionalZoom", () => {
  it("returns 1.0 for 2560x1440 (1440p) at 100% DPI", () => {
    expect(computeProportionalZoom(2560, 1360, 1)).toBe(1);
    expect(computeProportionalZoom(2560, 1440, 1)).toBe(1);
  });

  it("scales down proportionally on 1920x1080 (1080p) to match 1440p proportions", () => {
    expect(computeProportionalZoom(1920, 1080, 1)).toBe(0.75);
    expect(computeProportionalZoom(1920, 1000, 1)).toBe(0.735);
  });

  it("scales down proportionally on 1080p at 125% Windows DPI", () => {
    // 1920x1000 physical at 125% DPI => 1536x800 logical => 0.588 zoom
    expect(computeProportionalZoom(1920, 1000, 1.25)).toBe(0.588);
  });

  it("scales down proportionally on 1366x768 laptops", () => {
    expect(computeProportionalZoom(1366, 688, 1)).toBe(0.506);
  });

  it("scales up proportionally on 4K displays", () => {
    expect(computeProportionalZoom(3840, 2080, 1)).toBe(1.5);
  });

  it("uses height constraint on ultrawide monitors", () => {
    expect(computeProportionalZoom(3440, 1360, 1)).toBe(1);
  });

  it("clamps zoom within safe readable bounds", () => {
    expect(computeProportionalZoom(640, 360, 1)).toBe(MIN_ZOOM);
    expect(computeProportionalZoom(7680, 4320, 1)).toBe(MAX_ZOOM);
  });

  it("returns null when minimized or dimensions are invalid", () => {
    expect(computeProportionalZoom(0, 0, 1)).toBeNull();
    expect(computeProportionalZoom(2560, 1440, 0)).toBeNull();
    expect(computeProportionalZoom(-100, 800, 1)).toBeNull();
  });
});
