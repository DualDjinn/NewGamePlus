import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { updateEmulator } from "../lib/tauri";
import "./ConfirmModal.css";

interface EmulatorProgressEvent {
  id: string;
  stage: string;
  message: string;
  downloaded_bytes: number;
  total_bytes: number | null;
  percent: number | null;
}

const EMULATOR_LABELS: Record<string, { name: string; desc: string }> = {
  retroarch: {
    name: "RetroArch",
    desc: "Necesario para jugar títulos retro (NES, SNES, GBA, PS1, PS2, N64, GameCube, Wii, Arcade y más).",
  },
  eden: {
    name: "Eden (Nintendo Switch)",
    desc: "Emulador de Nintendo Switch. Al terminar, si aún no configuraste prod.keys y firmware, te guiaremos para hacerlo.",
  },
  rpcs3: {
    name: "RPCS3 (PlayStation 3)",
    desc: "Emulador oficial de PlayStation 3.",
  },
  azahar: {
    name: "Azahar (Nintendo 3DS)",
    desc: "Emulador de Nintendo 3DS.",
  },
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface EmulatorRequiredModalProps {
  emulatorId: string;
  romPath: string;
  onClose: () => void;
  onPlay: (romPath: string) => void;
}

export default function EmulatorRequiredModal({
  emulatorId,
  romPath,
  onClose,
  onPlay,
}: EmulatorRequiredModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<EmulatorProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const meta = EMULATOR_LABELS[emulatorId] ?? {
    name: emulatorId.toUpperCase(),
    desc: "Este emulador es necesario para ejecutar el juego seleccionado.",
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<EmulatorProgressEvent>("emulator-update-progress", (e) => {
      if (e.payload.id === emulatorId) {
        setProgress(e.payload);
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [emulatorId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !downloading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [downloading, onClose]);

  const handleDownloadAndPlay = async () => {
    setDownloading(true);
    setError(null);
    setProgress({
      id: emulatorId,
      stage: "checking",
      message: `Preparando descarga de ${meta.name}...`,
      downloaded_bytes: 0,
      total_bytes: null,
      percent: null,
    });
    try {
      await updateEmulator(emulatorId);
      setDownloading(false);
      onPlay(romPath);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setDownloading(false);
    }
  };

  const pct = progress?.percent != null ? Math.min(100, Math.max(2, Math.round(progress.percent))) : null;

  return (
    <div
      className="confirm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="emu-req-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !downloading) onClose();
      }}
    >
      <div className="confirm-modal-card">
        <div className="confirm-modal-header">
          <h2 id="emu-req-title" className="confirm-modal-title" style={{ margin: 0 }}>
            Falta instalar {meta.name}
          </h2>
        </div>

        <p className="confirm-modal-desc" style={{ margin: 0 }}>
          {meta.desc} Se descargará automáticamente en tu carpeta de emuladores y el juego arrancará
          al terminar.
        </p>

        {progress && downloading && (
          <div className="settings-progress-box" role="status" aria-live="polite">
            <div className="settings-progress-header">
              <span>{progress.message}</span>
              <span>
                {progress.downloaded_bytes > 0
                  ? progress.total_bytes
                    ? `${formatBytes(progress.downloaded_bytes)} / ${formatBytes(progress.total_bytes)}${pct != null ? ` (${pct}%)` : ""}`
                    : formatBytes(progress.downloaded_bytes)
                  : pct != null
                    ? `${pct}%`
                    : "Procesando..."}
              </span>
            </div>
            <div className="settings-progress-track">
              <div
                className="settings-progress-fill"
                style={{ width: `${pct ?? 20}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <p className="settings-feedback error" role="alert" style={{ margin: 0 }}>
            {error}
          </p>
        )}

        <div className="confirm-modal-actions">
          <button
            type="button"
            className="confirm-modal-btn btn-cancel"
            onClick={onClose}
            disabled={downloading}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="confirm-modal-btn btn-confirm warning"
            onClick={handleDownloadAndPlay}
            disabled={downloading}
          >
            {downloading ? "Descargando..." : `Descargar ${meta.name} y jugar`}
          </button>
        </div>
      </div>
    </div>
  );
}
