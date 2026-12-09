import { describe, it, expect } from "vitest";
import {
  DEFAULT_MAPPING,
  captureAxisBaseline,
  isPadAtRest,
  detectCapturedInput,
  sampleGamepadTelemetry,
  formatPhysicalInput,
} from "../gamepadInput";

function mockPad(buttonsPressed: number[] = [], axes: number[] = [0, 0, 0, 0], id = "Xbox Wireless Controller"): Gamepad {
  const buttons: GamepadButton[] = Array.from({ length: 16 }, (_, i) => ({
    pressed: buttonsPressed.includes(i),
    touched: buttonsPressed.includes(i),
    value: buttonsPressed.includes(i) ? 1 : 0,
  }));
  return {
    id,
    index: 0,
    connected: true,
    timestamp: 0,
    mapping: "standard",
    axes,
    buttons,
    hapticActuators: [],
    vibrationActuator: null as any,
  } as unknown as Gamepad;
}

describe("gamepadInput universal capture & telemetry", () => {
  it("handles triggers resting at -1.0 via resting axis baseline", () => {
    const restingPad = mockPad([], [0, 0, 0, 0, -1.0, -1.0]);
    const baseline = captureAxisBaseline(restingPad);

    expect(isPadAtRest(restingPad, baseline)).toBe(true);
    expect(detectCapturedInput(restingPad, baseline, "button", true)).toBeNull();

    // Pulling L2 trigger from -1.0 to +0.8 should capture "+4"
    const pulledPad = mockPad([], [0, 0, 0, 0, 0.8, -1.0]);
    expect(detectCapturedInput(pulledPad, baseline, "button", true)).toEqual({
      code: "+4",
      kind: "axis",
    });
  });

  it("captures DirectInput D-pad axes when in hybrid button mode", () => {
    const rest = mockPad([], [0, 0, 0, 0, 0, 0, 0, 0]);
    const baseline = captureAxisBaseline(rest);

    const dpadLeft = mockPad([], [0, 0, 0, 0, 0, 0, -1, 0]);
    expect(detectCapturedInput(dpadLeft, baseline, "button", true)).toEqual({
      code: "-6",
      kind: "axis",
    });
  });

  it("formats physical inputs with controller-specific glyphs", () => {
    expect(formatPhysicalInput("0", "playstation", true)).toBe("✕");
    expect(formatPhysicalInput("1", "playstation", true)).toBe("○");
    expect(formatPhysicalInput("0", "xbox", true)).toBe("A");
    expect(formatPhysicalInput("6", "xbox", true)).toBe("LT");
    expect(formatPhysicalInput("6", "nintendo", true)).toBe("ZL");
    expect(formatPhysicalInput("+2", "xbox", true)).toBe("Stick R →");
  });

  it("samples left/right sticks, analog trigger pressure, and pressed keys", () => {
    const pad = mockPad([0, 4], [0.75, -0.5, -0.25, 0.9], "DualSense Wireless Controller");
    (pad.buttons[6] as any).value = 0.6;
    const tel = sampleGamepadTelemetry(pad, DEFAULT_MAPPING);

    expect(tel.connected).toBe(true);
    expect(tel.controllerType).toBe("playstation");
    expect(tel.leftStick).toEqual({ x: 0.75, y: -0.5 });
    expect(tel.rightStick).toEqual({ x: -0.25, y: 0.9 });
    expect(tel.l2Value).toBeCloseTo(0.6);
    expect(tel.pressedKeys.has("btn_b")).toBe(true); // HTML5 0 -> RetroPad B
    expect(tel.pressedKeys.has("btn_l")).toBe(true); // HTML5 4 -> L1
  });
});
