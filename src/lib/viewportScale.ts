import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Reference logical viewport (maximized 2560x1440 window minus taskbar/titlebar).
 * Desktop/laptop viewports <= 1440p stay at native 1.0 zoom (respecting Windows DPI
 * and responsive CSS layouts), while ultra-high-res displays (> 1440p / 4K TVs)
 * scale up proportionally so 10-foot UI stays comfortable from a distance.
 */
export const BASE_VIEWPORT_WIDTH = 2560;
export const BASE_VIEWPORT_HEIGHT = 1360;
export const MIN_ZOOM = 1.0;
export const MAX_ZOOM = 1.75;

/**
 * Computes the WebView zoom factor. Never scales below 1.0 (native OS DPI) so
 * desktop windows and smaller screens stay crisp and readable via responsive CSS;
 * scales up smoothly on 4K/5K displays.
 * Returns `null` when dimensions are invalid (e.g., window is minimized).
 */
export function computeProportionalZoom(
  physicalWidth: number,
  physicalHeight: number,
  scaleFactor: number,
): number | null {
  if (
    !Number.isFinite(physicalWidth) ||
    !Number.isFinite(physicalHeight) ||
    !Number.isFinite(scaleFactor) ||
    physicalWidth <= 0 ||
    physicalHeight <= 0 ||
    scaleFactor <= 0
  ) {
    return null;
  }

  const logicalWidth = physicalWidth / scaleFactor;
  const logicalHeight = physicalHeight / scaleFactor;

  const rawZoom = Math.min(
    logicalWidth / BASE_VIEWPORT_WIDTH,
    logicalHeight / BASE_VIEWPORT_HEIGHT,
  );

  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, rawZoom));
  return Math.round(clamped * 1000) / 1000;
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Initializes automatic proportional WebView zoom for the current Tauri window.
 * Keeps proportions consistent across 720p/768p laptops, 1080p at 125%/150% DPI,
 * 1440p, 4K TVs, and multi-monitor drags.
 */
export function initProportionalScale(): () => void {
  if (!isTauriRuntime()) {
    return () => {};
  }

  const appWindow = getCurrentWindow();
  const webview = getCurrentWebview();
  let lastAppliedZoom: number | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const applyZoom = async () => {
    if (disposed) return;
    try {
      const [physicalSize, scaleFactor] = await Promise.all([
        appWindow.innerSize(),
        appWindow.scaleFactor(),
      ]);
      const nextZoom = computeProportionalZoom(
        physicalSize.width,
        physicalSize.height,
        scaleFactor,
      );
      if (nextZoom === null) return;
      if (lastAppliedZoom !== null && Math.abs(nextZoom - lastAppliedZoom) < 0.002) {
        return;
      }
      lastAppliedZoom = nextZoom;
      await webview.setZoom(nextZoom);
    } catch {
      // Ignore transient errors during window teardown or non-desktop contexts
    }
  };

  const scheduleApplyZoom = () => {
    if (disposed) return;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void applyZoom();
    }, 60);
  };

  // Apply immediately on startup
  void applyZoom();

  const unlisteners: Array<() => void> = [];
  void appWindow
    .onResized(() => {
      scheduleApplyZoom();
    })
    .then((unlisten) => {
      if (disposed) {
        unlisten();
      } else {
        unlisteners.push(unlisten);
      }
    })
    .catch(() => {});

  void appWindow
    .onScaleChanged(() => {
      scheduleApplyZoom();
    })
    .then((unlisten) => {
      if (disposed) {
        unlisten();
      } else {
        unlisteners.push(unlisten);
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}
