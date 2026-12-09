import { useCallback, useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import "./ConfirmModal.css";
import { CheckCircleIcon, XCircleIcon } from "./icons";
import {
  checkBiosForRom,
  addBiosFolderAndRecheck,
  openBiosFolder,
  type BiosCheckResult,
} from "../lib/tauri";

export interface BiosRequiredModalProps {
  romPath: string | null;
  initialCheck: BiosCheckResult | null;
  onClose: () => void;
  onPlay: (romPath: string) => void;
}

export default function BiosRequiredModal({
  romPath,
  initialCheck,
  onClose,
  onPlay,
}: BiosRequiredModalProps) {
  const [check, setCheck] = useState<BiosCheckResult | null>(initialCheck);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setCheck(initialCheck);
    setError("");
  }, [romPath, initialCheck]);

  const handleRecheck = useCallback(async () => {
    if (!romPath) return;
    setLoading(true);
    setError("");
    try {
      const updated = await checkBiosForRom(romPath);
      setCheck(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [romPath]);

  const handleSelectFolder = useCallback(async () => {
    if (!romPath) return;
    setError("");
    try {
      const dir = await openDialog({
        directory: true,
        multiple: false,
        title: "Selecciona la carpeta que contiene las BIOS",
      });
      if (typeof dir !== "string" || !dir) return;
      setLoading(true);
      const updated = await addBiosFolderAndRecheck(dir, romPath);
      setCheck(updated);
      if (!updated.has_bios) {
        setError(
          `No se detectó una BIOS válida de ${updated.platform_label} en esa carpeta.`
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [romPath]);

  const handleOpenFolder = useCallback(async () => {
    if (!check?.bios_dir) return;
    setError("");
    try {
      await openBiosFolder(check.bios_dir);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [check?.bios_dir]);

  useEffect(() => {
    if (!romPath) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Enter" && check?.has_bios) {
        e.preventDefault();
        onPlay(romPath);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [romPath, check?.has_bios, onClose, onPlay]);

  if (!romPath || !check) return null;

  const ready = check.has_bios;

  return (
    <div className="confirm-modal-backdrop" onClick={onClose}>
      <div
        className="confirm-modal-card warning"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bios-required-title"
      >
        <div className="confirm-modal-header">
          <div className="confirm-modal-icon-badge warning">
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>
          <h2 id="bios-required-title" className="confirm-modal-title">
            {ready
              ? `BIOS de ${check.platform_label} lista`
              : `Falta la BIOS de ${check.platform_label}`}
          </h2>
        </div>

        <p className="confirm-modal-message">
          {ready
            ? `Se detectó la BIOS correctamente. Ya puedes iniciar el juego.`
            : `Para jugar títulos de ${check.platform_label} necesitas agregar el archivo de BIOS correspondiente. Sin la BIOS el emulador se cerrará al iniciar.`}
        </p>

        <div className="settings-row-option" style={{ marginBottom: 10 }}>
          <div>
            <span
              className="settings-option-title"
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              {ready ? (
                <CheckCircleIcon size={15} className="eden-icon-ok" />
              ) : (
                <XCircleIcon size={15} className="eden-icon-missing" />
              )}
              BIOS de {check.platform_label}
            </span>
            <p className="settings-option-desc">
              {ready
                ? "Detectada correctamente"
                : `Ejemplos válidos: ${check.expected_files.join(", ")}`}
            </p>
            {check.bios_dir && (
              <p className="settings-option-desc" style={{ marginTop: 4, opacity: 0.75 }}>
                Carpeta destino: <code>{check.bios_dir}</code>
              </p>
            )}
          </div>
        </div>

        {loading && <p className="settings-option-desc">Verificando BIOS...</p>}
        {error && (
          <p className="settings-option-desc" style={{ color: "#f87171", marginBottom: 10 }}>
            {error}
          </p>
        )}

        <div className="confirm-modal-actions" style={{ flexWrap: "wrap", gap: 8 }}>
          <button
            type="button"
            className="confirm-modal-btn confirm-modal-btn-cancel"
            onClick={handleSelectFolder}
            disabled={loading}
          >
            Seleccionar carpeta BIOS
          </button>
          {check.bios_dir && (
            <button
              type="button"
              className="confirm-modal-btn confirm-modal-btn-cancel"
              onClick={handleOpenFolder}
              disabled={loading}
            >
              Abrir carpeta
            </button>
          )}
          <button
            type="button"
            className="confirm-modal-btn confirm-modal-btn-cancel"
            onClick={handleRecheck}
            disabled={loading}
          >
            Reverificar
          </button>
          {ready ? (
            <button
              type="button"
              className="confirm-modal-btn confirm-modal-btn-confirm warning"
              onClick={() => onPlay(romPath)}
              disabled={loading}
            >
              Jugar ahora
            </button>
          ) : (
            <button
              type="button"
              className="confirm-modal-btn confirm-modal-btn-cancel"
              onClick={onClose}
            >
              Cerrar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
