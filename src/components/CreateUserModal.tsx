import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { renameProfile, createProfile, switchProfile } from "../lib/tauri";
import { AlertTriangleIcon, ArrowRightIcon, CloseIcon } from "./icons";
import "./CreateUserModal.css";

interface CreateUserModalProps {
  isOpen: boolean;
  currentProfile: string;
  existingProfiles: string[];
  onComplete: (name: string) => void;
  onClose?: () => void;
}

export default function CreateUserModal({
  isOpen,
  currentProfile,
  existingProfiles,
  onComplete,
  onClose,
}: CreateUserModalProps) {
  const { t } = useTranslation();
  const trapRef = useFocusTrap<HTMLDivElement>(isOpen);
  const inputRef = useRef<HTMLInputElement>(null);

  const isFirstProfile = existingProfiles.length === 0 || currentProfile === "Por defecto";
  const canCancel = Boolean(onClose && !isFirstProfile);

  const [profileName, setProfileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setProfileName("");
      setError(null);
      setSubmitting(false);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !canCancel) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, canCancel, submitting, onClose]);

  if (!isOpen) return null;

  const trimmed = profileName.trim();
  const avatarLetter = (trimmed.charAt(0) || "+").toUpperCase();

  async function handleSubmit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (submitting) return;

    const finalName = profileName.trim();
    if (!finalName) {
      setError(t("createUser.errorEmpty", "El nombre del perfil no puede estar vacío"));
      inputRef.current?.focus();
      return;
    }

    const isRenamingLegacy = currentProfile === "Por defecto" && existingProfiles.includes("Por defecto");

    const nameExists = existingProfiles.some(
      (p) => p.toLowerCase() === finalName.toLowerCase() && !(isRenamingLegacy && p === "Por defecto")
    );
    if (nameExists) {
      setError(t("createUser.errorExists", "Ya existe un perfil con ese nombre"));
      inputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      if (isRenamingLegacy) {
        await renameProfile("Por defecto", finalName);
      } else {
        await createProfile(finalName);
        await switchProfile(finalName);
      }
      localStorage.setItem("newgameplus_user_profile_configured", "true");
      onComplete(finalName);
    } catch (err: unknown) {
      console.error("Failed to set up user profile:", err);
      setError(String(err || "Error al configurar el perfil"));
      setSubmitting(false);
    }
  }

  return (
    <div
      className="create-user-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-user-title"
      onClick={() => {
        if (canCancel && !submitting) onClose?.();
      }}
    >
      <div className="create-user-card" ref={trapRef} onClick={(e) => e.stopPropagation()}>
        {canCancel && (
          <button
            type="button"
            className="create-user-close"
            onClick={() => onClose?.()}
            disabled={submitting}
            aria-label={t("common.close", "Cerrar")}
          >
            <CloseIcon size={14} />
          </button>
        )}
        <div className="create-user-avatar-wrap">
          <div className="create-user-avatar-glow" />
          <div className="create-user-avatar">{avatarLetter}</div>
        </div>

        <span className="create-user-badge">
          {t("createUser.badge", "Nuevo Jugador")}
        </span>

        <h2 id="create-user-title" className="create-user-title">
          {isFirstProfile
            ? t("createUser.title", "Crear un Usuario")
            : t("settings.profiles.createProfile", "Crear Nuevo Perfil")}
        </h2>

        <p className="create-user-subtitle">
          {isFirstProfile
            ? t(
                "createUser.subtitle",
                "¡Te damos la bienvenida a NewGame+! Elige un nombre para tu perfil de jugador para comenzar:"
              )
            : t(
                "createUser.subtitleNew",
                "Crea un perfil independiente para guardar tus partidas, favoritos y estadísticas por separado:"
              )}
        </p>

        <form className="create-user-form" onSubmit={handleSubmit}>
          <div className="create-user-input-wrap">
            <label className="create-user-label" htmlFor="user-profile-name">
              {t("createUser.label", "Nombre del perfil")}
            </label>
            <input
              id="user-profile-name"
              ref={inputRef}
              type="text"
              maxLength={24}
              className="create-user-input"
              value={profileName}
              onChange={(e) => {
                setProfileName(e.target.value);
                if (error) setError(null);
              }}
              placeholder={t("createUser.placeholder", "Ej: Stefano, Jugador 1...")}
              disabled={submitting}
              autoComplete="off"
              spellCheck="false"
            />
            {error && (
              <div className="create-user-error" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <AlertTriangleIcon size={14} /> {error}
              </div>
            )}
            <p className="create-user-hint">
              {t(
                "createUser.hint",
                "Este perfil guardará de forma independiente tus partidas, estados de guardado, favoritos y estadísticas de juego."
              )}
            </p>
          </div>

          <button
            type="submit"
            className="create-user-btn"
            disabled={submitting || !profileName.trim()}
          >
            {submitting
              ? "..."
              : isFirstProfile
              ? t("createUser.btn", "Comenzar")
              : t("createUser.btnCreate", "Crear Perfil")}{" "}
            <ArrowRightIcon size={15} />
          </button>
        </form>
      </div>
    </div>
  );
}
