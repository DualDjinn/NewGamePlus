import { useSocial } from "../../context/SocialContext";
import { CloseIcon } from "../icons";
import "./Social.css";

export default function SocialToast() {
  const { toasts, dismissToast, openChatWith, setDrawerOpen } = useSocial();

  if (toasts.length === 0) return null;

  return (
    <div className="social-toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="social-toast"
          onClick={() => {
            dismissToast(toast.id);
            if (toast.kind === "message") {
              openChatWith(toast.sender_id);
            } else {
              setDrawerOpen(true);
            }
          }}
        >
          <div className="social-avatar-wrap">
            {toast.sender_avatar ? (
              <img src={toast.sender_avatar} alt="" className="social-avatar-img" />
            ) : (
              <div className="social-avatar-fallback">
                {toast.sender_name.charAt(0).toUpperCase()}
              </div>
            )}
            <span className="social-status-dot online" />
          </div>
          <div className="social-toast-content">
            <div className="social-toast-name">{toast.sender_name}</div>
            <div className="social-toast-preview">{toast.preview}</div>
          </div>
          <button
            type="button"
            className="social-icon-btn"
            aria-label="Cerrar notificación"
            onClick={(e) => {
              e.stopPropagation();
              dismissToast(toast.id);
            }}
          >
            <CloseIcon size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
