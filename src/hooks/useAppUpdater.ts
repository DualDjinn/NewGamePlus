import { useCallback, useEffect, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "installing"
  | "up-to-date"
  | "error";

export interface AppUpdateProgress {
  downloaded: number;
  total: number | null;
  percent: number | null;
}

export interface AppUpdaterSnapshot {
  status: AppUpdateStatus;
  availableVersion: string | null;
  releaseNotes: string | null;
  progress: AppUpdateProgress | null;
  error: string | null;
  dismissed: boolean;
}

let snapshot: AppUpdaterSnapshot = {
  status: "idle",
  availableVersion: null,
  releaseNotes: null,
  progress: null,
  error: null,
  dismissed: false,
};

let pendingUpdate: Update | null = null;
let startupScheduled = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

function setSnapshot(patch: Partial<AppUpdaterSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function checkForAppUpdate(silent = false): Promise<void> {
  if (!isTauriRuntime()) {
    if (!silent) {
      setSnapshot({
        status: "error",
        error: "Las actualizaciones automáticas solo están disponibles en la app instalada.",
      });
    }
    return;
  }

  if (snapshot.status === "checking" || snapshot.status === "downloading" || snapshot.status === "installing") {
    return;
  }

  if (!silent) {
    setSnapshot({ status: "checking", error: null, progress: null });
  }

  try {
    const update = await check();
    if (update) {
      pendingUpdate = update;
      setSnapshot({
        status: "available",
        availableVersion: update.version,
        releaseNotes: update.body ?? null,
        error: null,
        progress: null,
        dismissed: false,
      });
    } else {
      pendingUpdate = null;
      if (!silent) {
        setSnapshot({
          status: "up-to-date",
          availableVersion: null,
          releaseNotes: null,
          error: null,
          progress: null,
        });
      }
    }
  } catch (err) {
    if (!silent) {
      const msg = err instanceof Error ? err.message : String(err);
      setSnapshot({
        status: "error",
        error: msg || "No se pudo consultar actualizaciones.",
        progress: null,
      });
    }
  }
}

export async function downloadAndInstallAppUpdate(): Promise<void> {
  if (!pendingUpdate) {
    await checkForAppUpdate(false);
    if (!pendingUpdate) return;
  }

  const update = pendingUpdate;
  let downloaded = 0;
  let total: number | null = null;

  setSnapshot({
    status: "downloading",
    error: null,
    dismissed: false,
    progress: { downloaded: 0, total: null, percent: 0 },
  });

  try {
    await update.downloadAndInstall((event) => {
      if (event.event === "Started") {
        total = event.data.contentLength ?? null;
        downloaded = 0;
        setSnapshot({
          status: "downloading",
          progress: { downloaded: 0, total, percent: total ? 0 : null },
        });
      } else if (event.event === "Progress") {
        downloaded += event.data.chunkLength;
        const percent =
          total && total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : null;
        setSnapshot({
          status: "downloading",
          progress: { downloaded, total, percent },
        });
      } else if (event.event === "Finished") {
        setSnapshot({
          status: "installing",
          progress: { downloaded, total, percent: 100 },
        });
      }
    });

    setSnapshot({ status: "installing" });
    await relaunch();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setSnapshot({
      status: "error",
      error: msg || "Error al descargar o instalar la actualización.",
      progress: null,
    });
  }
}

export function dismissAppUpdateBanner(): void {
  setSnapshot({ dismissed: true });
}

export function scheduleStartupUpdateCheck(): void {
  if (startupScheduled || !import.meta.env.PROD || !isTauriRuntime()) return;
  startupScheduled = true;
  window.setTimeout(() => {
    void checkForAppUpdate(true);
  }, 5000);
}

export function useAppUpdater() {
  const [state, setState] = useState<AppUpdaterSnapshot>(snapshot);

  useEffect(() => {
    const onChange = () => setState(snapshot);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const checkNow = useCallback((silent = false) => checkForAppUpdate(silent), []);
  const installNow = useCallback(() => downloadAndInstallAppUpdate(), []);
  const dismiss = useCallback(() => dismissAppUpdateBanner(), []);

  return {
    ...state,
    checkForUpdate: checkNow,
    downloadAndInstall: installNow,
    dismissBanner: dismiss,
  };
}
