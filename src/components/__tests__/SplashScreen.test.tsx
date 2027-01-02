import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, fireEvent } from "@testing-library/react";
import SplashScreen, { SPLASH_AUTO_FINISH_MS, SPLASH_EXIT_MS } from "../SplashScreen";
import * as bootSound from "../../lib/bootSound";

describe("SplashScreen Component (Cinema Monolith+)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("plays boot sound only once and does not reset timer when parent re-renders with a new onFinish callback", () => {
    const stopSpy = vi.fn();
    const playSpy = vi.spyOn(bootSound, "playBootSound").mockReturnValue(stopSpy);
    const onFinish1 = vi.fn();
    const onFinish2 = vi.fn();
    const onFinish3 = vi.fn();

    const { rerender } = render(
      <SplashScreen soundEnabled={true} volume={0.4} onFinish={onFinish1} />
    );

    expect(playSpy).toHaveBeenCalledTimes(1);

    // Simulate App re-rendering 500ms into the splash with a new inline onFinish
    act(() => {
      vi.advanceTimersByTime(500);
    });
    rerender(<SplashScreen soundEnabled={true} volume={0.4} onFinish={onFinish2} />);

    // Simulate another App re-render 500ms later
    act(() => {
      vi.advanceTimersByTime(500);
    });
    rerender(<SplashScreen soundEnabled={true} volume={0.4} onFinish={onFinish3} />);

    // Boot sound must still have been triggered only once
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(stopSpy).not.toHaveBeenCalled();

    // Remaining time to reach auto-finish + exit transition
    const remaining = SPLASH_AUTO_FINISH_MS + SPLASH_EXIT_MS - 1000;
    act(() => {
      vi.advanceTimersByTime(remaining);
    });

    // Latest onFinish callback must be invoked without timer reset
    expect(onFinish3).toHaveBeenCalledTimes(1);
    expect(onFinish1).not.toHaveBeenCalled();
  });

  it("does not cancel exit transition if parent re-renders during the fade-out", () => {
    vi.spyOn(bootSound, "playBootSound").mockReturnValue(() => {});
    const onFinish1 = vi.fn();
    const onFinish2 = vi.fn();

    const { rerender } = render(
      <SplashScreen soundEnabled={true} volume={0.4} onFinish={onFinish1} />
    );

    // Trigger auto-finish and advance 100ms into the exit transition
    act(() => {
      vi.advanceTimersByTime(SPLASH_AUTO_FINISH_MS + 100);
    });

    // Parent re-renders mid-exit with a new inline callback
    rerender(<SplashScreen soundEnabled={true} volume={0.4} onFinish={onFinish2} />);

    // Finish remaining exit transition
    act(() => {
      vi.advanceTimersByTime(SPLASH_EXIT_MS - 100);
    });

    expect(onFinish2).toHaveBeenCalledTimes(1);
  });

  it("stops the first boot sound on StrictMode double-mount so audio never overlaps", () => {
    const firstStop = vi.fn();
    const secondStop = vi.fn();
    const playSpy = vi
      .spyOn(bootSound, "playBootSound")
      .mockReturnValueOnce(firstStop)
      .mockReturnValueOnce(secondStop);

    render(
      <React.StrictMode>
        <SplashScreen soundEnabled={true} volume={0.4} onFinish={vi.fn()} />
      </React.StrictMode>
    );

    expect(playSpy).toHaveBeenCalledTimes(2);
    expect(firstStop).toHaveBeenCalledTimes(1);
    expect(secondStop).not.toHaveBeenCalled();
  });

  it("skips immediately on click or keypress and calls onFinish after exit transition", () => {
    vi.spyOn(bootSound, "playBootSound").mockReturnValue(() => {});
    const onFinish = vi.fn();

    const { getByRole } = render(
      <SplashScreen soundEnabled={true} volume={0.4} onFinish={onFinish} />
    );

    fireEvent.click(getByRole("dialog"));
    expect(onFinish).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(SPLASH_EXIT_MS);
    });

    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});
