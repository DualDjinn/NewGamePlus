import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, fireEvent } from "@testing-library/react";
import ConsoleBootScreen, { CONSOLE_BOOT_EXIT_MS } from "../ConsoleBootScreen";
import * as consoleIntros from "../../lib/consoleIntros";

describe("ConsoleBootScreen Component", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("plays pure company intro (without game badge), switches skip hint to light mode on Nintendo, and calls onFinish", () => {
    const stopSpy = vi.fn();
    const playSpy = vi.spyOn(consoleIntros, "playCompanyBootSound").mockReturnValue(stopSpy);
    const onFinish = vi.fn();

    const { container } = render(
      <ConsoleBootScreen
        company="nintendo"
        soundEnabled={true}
        volume={0.6}
        onFinish={onFinish}
      />
    );

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith("nintendo", { enabled: true, volume: 0.6 });
    // Pure intro: no game title pill rendered
    expect(container.querySelector(".console-boot-game-pill")).toBeNull();

    const skipHint = container.querySelector(".console-boot-skip-hint");
    expect(skipHint).not.toBeNull();
    expect(skipHint?.classList.contains("console-boot-skip-hint--light")).toBe(false);

    // After crimson -> white studio transition (~34%), skip hint adapts to light mode
    const firstStep = Math.round(consoleIntros.COMPANY_INTRO_MAP.nintendo.durationMs * 0.36);
    act(() => {
      vi.advanceTimersByTime(firstStep);
    });
    expect(skipHint?.classList.contains("console-boot-skip-hint--light")).toBe(true);

    const remainingToAutoFinish =
      consoleIntros.COMPANY_INTRO_MAP.nintendo.durationMs + 100 - firstStep;
    act(() => {
      vi.advanceTimersByTime(remainingToAutoFinish);
    });
    expect(onFinish).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(CONSOLE_BOOT_EXIT_MS);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("skips immediately on click, stops spatial audio, and calls onFinish", () => {
    const stopSpy = vi.fn();
    vi.spyOn(consoleIntros, "playCompanyBootSound").mockReturnValue(stopSpy);
    const onFinish = vi.fn();

    const { getByRole } = render(
      <ConsoleBootScreen company="playstation" onFinish={onFinish} />
    );

    fireEvent.click(getByRole("dialog"));
    expect(stopSpy).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(CONSOLE_BOOT_EXIT_MS);
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("respects videoFit class and falls back seamlessly to built-in intro when custom video errors", () => {
    const playSpy = vi.spyOn(consoleIntros, "playCompanyBootSound").mockReturnValue(() => {});
    const onFinish = vi.fn();

    const { container } = render(
      <ConsoleBootScreen
        company="sega"
        videoSrc="asset://localhost/missing.mp4"
        videoFit="cover"
        onFinish={onFinish}
      />
    );

    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.classList.contains("console-boot-video--cover")).toBe(true);
    expect(playSpy).not.toHaveBeenCalled();

    fireEvent.error(video!);

    expect(container.querySelector("canvas")).not.toBeNull();
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith("sega", expect.any(Object));
  });
});
