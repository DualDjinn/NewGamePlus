import { useAppUpdater } from "../hooks/useAppUpdater";

export default function AppUpdateToast() {
  const {
    status,
    availableVersion,
    progress,
    dismissed,
    downloadAndInstall,
    dismissBanner,
  } = useAppUpdater();

  if (dismissed) return null;
  if (status !== "available" && status !== "downloading" && status !== "installing") {
    return null;
  }

  const busy = status === "downloading" || status === "installing";
  const pct = progress?.percent ?? null;

  return (
    <aside className="app-update-toast" role="status" aria-live="polite">
      <div className="app-update-toast-head">
        <span className="app-update-toast-badge">UPDATE</span>
        <strong className="app-update-toast-title">
          {status === "installing"
            ? "Instalando actualización..."
            : status === "downloading"
              ? `Descargando v${availableVersion ?? ""}...`
              : `NewGame+ v${availableVersion} disponible`}
        </strong>
        {!busy && (
          <button
            type="button"
            className="app-update-toast-close"
            onClick={dismissBanner}
            aria-label="Cerrar aviso de actualización"
          >
            ×
          </button>
        )}
      </div>

      {busy ? (
        <div className="app-update-toast-progress">
          <div className="app-update-toast-track">
            <div
              className={`app-update-toast-fill${pct == null ? " indeterminate" : ""}`}
              style={pct != null ? { width: `${Math.max(4, pct)}%` } : undefined}
            />
          </div>
          {pct != null && <span className="app-update-toast-pct">{pct}%</span>}
        </div>
      ) : (
        <div className="app-update-toast-actions">
          <button
            type="button"
            className="app-update-toast-btn-primary"
            onClick={downloadAndInstall}
          >
            Actualizar y reiniciar
          </button>
          <button
            type="button"
            className="app-update-toast-btn-ghost"
            onClick={dismissBanner}
          >
            Más tarde
          </button>
        </div>
      )}
    </aside>
  );
}
