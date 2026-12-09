import { describe, it, expect } from "vitest";
import { computeProportionalZoom, MIN_ZOOM, MAX_ZOOM } from "../viewportScale";

describe("computeProportionalZoom", () => {
  it("keeps native 1.0 zoom on 1440p, 1080p, laptops, and smaller windows", () => {
    expect(computeProportionalZoom(2560, 1360, 1)).toBe(1);
    expect(computeProportionalZoom(2560, 1440, 1)).toBe(1);
    expect(computeProportionalZoom(1920, 1080, 1)).toBe(1);
    expect(computeProportionalZoom(1920, 1000, 1.25)).toBe(1);
    expect(computeProportionalZoom(1366, 688, 1)).toBe(1);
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
