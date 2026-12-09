import { useState, type FormEvent } from "react";
import { useSocial } from "../../context/SocialContext";
import { CloseIcon } from "../icons";
import "./Social.css";

export default function SocialAuthModal() {
  const { authModalOpen, setAuthModalOpen, signIn, signInWithGoogle, signUp } = useSocial();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!authModalOpen) return null;

  const handleGoogleLogin = async () => {
    setError(null);
    setInfo("Abriendo tu navegador para iniciar sesión con Google...");
    setSubmitting(true);
    try {
      const res = await signInWithGoogle();
      if (res.error) {
        setInfo(null);
        setError(res.error);
      } else {
        setAuthModalOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);

    try {
      if (mode === "login") {
        const res = await signIn(email, password);
        if (res.error) {
          setError(res.error);
        } else {
          setAuthModalOpen(false);
        }
      } else {
        const res = await signUp(email, password, handle, displayName);
        if (res.error) {
          setError(res.error);
        } else if (res.needsEmailConfirmation) {
          setInfo("Cuenta creada. Revisá tu email para confirmar la cuenta y luego iniciá sesión.");
          setMode("login");
        } else {
          setAuthModalOpen(false);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="social-modal-overlay" onClick={() => setAuthModalOpen(false)}>
      <div className="social-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="social-modal-header">
          <h2>{mode === "login" ? "Iniciar sesión en NewGame+" : "Crear cuenta NewGame+"}</h2>
          <button
            type="button"
            className="social-icon-btn"
            onClick={() => setAuthModalOpen(false)}
            aria-label="Cerrar"
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <form className="social-modal-body" onSubmit={handleSubmit}>
          {error && <div className="social-error-banner">{error}</div>}
          {info && <div className="social-info-banner">{info}</div>}

          <button
            type="button"
            className="social-btn-sm"
            disabled={submitting}
            onClick={() => void handleGoogleLogin()}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              padding: "10px 14px",
              fontSize: 13,
              background: "#ffffff",
              color: "#0f172a",
              borderColor: "#e2e8f0",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
              <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
            </svg>
            Continuar con Google
          </button>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              color: "#64748b",
              fontSize: 11,
            }}
          >
            <span style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.08)" }} />
            <span>o con tu email</span>
            <span style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.08)" }} />
          </div>

          {mode === "register" && (
            <>
              <div className="social-form-field">
                <label htmlFor="social-handle">Usuario único (@handle)</label>
                <input
                  id="social-handle"
                  className="social-input"
                  type="text"
                  placeholder="ej: stefano_99"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  required
                  minLength={3}
                  maxLength={24}
                />
              </div>

              <div className="social-form-field">
                <label htmlFor="social-display-name">Nombre visible</label>
                <input
                  id="social-display-name"
                  className="social-input"
                  type="text"
                  placeholder="ej: Stefano"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={40}
                />
              </div>
            </>
          )}

          <div className="social-form-field">
            <label htmlFor="social-email">Email</label>
            <input
              id="social-email"
              className="social-input"
              type="email"
              placeholder="tu@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="social-form-field">
            <label htmlFor="social-password">Contraseña</label>
            <input
              id="social-password"
              className="social-input"
              type="password"
              placeholder="Mínimo 6 caracteres"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
            />
          </div>

          <button type="submit" className="social-primary-btn" disabled={submitting}>
            {submitting
              ? "Procesando..."
              : mode === "login"
              ? "Entrar"
              : "Crear cuenta"}
          </button>

          <button
            type="button"
            className="social-btn-sm"
            onClick={() => {
              setError(null);
              setInfo(null);
              setMode((m) => (m === "login" ? "register" : "login"));
            }}
          >
            {mode === "login"
              ? "¿No tenés cuenta? Registrate acá"
              : "¿Ya tenés cuenta? Iniciá sesión"}
          </button>
        </form>
      </div>
    </div>
  );
}
