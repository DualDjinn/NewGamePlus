import { useState, type ChangeEvent } from "react";
import { useSocial } from "../../context/SocialContext";
import type { StatusMode } from "../../types/social";
import { CloseIcon } from "../icons";
import "./Social.css";

export default function SocialPrivacyModal() {
  const {
    profile,
    privacyModalOpen,
    setPrivacyModalOpen,
    updateProfile,
    updatePrivacy,
    uploadAvatar,
    triggerLibrarySync,
    signOut,
  } = useSocial();

  const [displayName, setDisplayName] = useState(profile?.display_name ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  if (!privacyModalOpen || !profile) return null;

  const handleSaveBasic = async () => {
    const err = await updateProfile({
      display_name: displayName.trim() || profile.display_name,
      bio: bio.trim(),
    });
    setStatusMsg(err ? `Error: ${err}` : "Perfil actualizado.");
  };

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const err = await uploadAvatar(file);
    setStatusMsg(err ? `Error subiendo avatar: ${err}` : "Avatar actualizado.");
  };

  const handleStatusMode = async (mode: StatusMode) => {
    await updateProfile({ status_mode: mode });
  };

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await triggerLibrarySync();
      setStatusMsg("Librería y logros sincronizados con tu perfil.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="social-modal-overlay" onClick={() => setPrivacyModalOpen(false)}>
      <div className="social-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="social-modal-header">
          <h2>Cuenta y Privacidad</h2>
          <button
            type="button"
            className="social-icon-btn"
            onClick={() => setPrivacyModalOpen(false)}
            aria-label="Cerrar"
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="social-modal-body">
          {statusMsg && <div className="social-info-banner">{statusMsg}</div>}

          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div className="social-avatar-wrap lg">
              {profile.avatar_url ? (
                <img src={profile.avatar_url} alt="" className="social-avatar-img" />
              ) : (
                <div className="social-avatar-fallback">
                  {profile.display_name.charAt(0).toUpperCase()}
                </div>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="social-drawer-title">{profile.display_name}</div>
              <div className="social-drawer-subtitle">
                @{profile.handle} · {profile.friend_code}
              </div>
              <label className="social-btn-sm" style={{ display: "inline-block", marginTop: 8 }}>
                Cambiar avatar
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleAvatarChange}
                  style={{ display: "none" }}
                />
              </label>
            </div>
          </div>

          <div className="social-form-field">
            <label>Estado de presencia</label>
            <div style={{ display: "flex", gap: 8 }}>
              {(["online", "away", "invisible"] as StatusMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`social-btn-sm ${profile.status_mode === m ? "primary" : ""}`}
                  onClick={() => void handleStatusMode(m)}
                >
                  {m === "online" ? "En línea" : m === "away" ? "Ausente" : "Invisible"}
                </button>
              ))}
            </div>
          </div>

          <div className="social-form-field">
            <label htmlFor="privacy-display-name">Nombre visible</label>
            <input
              id="privacy-display-name"
              className="social-input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={40}
            />
          </div>

          <div className="social-form-field">
            <label htmlFor="privacy-bio">Biografía corta</label>
            <input
              id="privacy-bio"
              className="social-input"
              value={bio}
              placeholder="Fan de los RPGs y retro..."
              onChange={(e) => setBio(e.target.value)}
              maxLength={200}
            />
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="social-btn-sm primary" onClick={() => void handleSaveBasic()}>
              Guardar perfil
            </button>
            <button
              type="button"
              className="social-btn-sm"
              disabled={syncing}
              onClick={() => void handleManualSync()}
            >
              {syncing ? "Sincronizando..." : "Sincronizar librería ahora"}
            </button>
          </div>

          <div className="social-section-label">Privacidad (Qué pueden ver tus amigos)</div>

          <div className="social-privacy-row">
            <div className="social-privacy-row-text">
              <span className="social-privacy-row-title">Mostrar si estoy en línea</span>
              <span className="social-privacy-row-desc">Si lo desactivás, siempre aparecés desconectado.</span>
            </div>
            <button
              type="button"
              className={`social-toggle ${profile.vis_online_status === "friends" ? "on" : ""}`}
              aria-pressed={profile.vis_online_status === "friends"}
              onClick={() =>
                void updatePrivacy({
                  vis_online_status: profile.vis_online_status === "friends" ? "nobody" : "friends",
                })
              }
            />
          </div>

          <div className="social-privacy-row">
            <div className="social-privacy-row-text">
              <span className="social-privacy-row-title">Mostrar qué estoy jugando</span>
              <span className="social-privacy-row-desc">Comparte en tiempo real el juego y consola activos.</span>
            </div>
            <button
              type="button"
              className={`social-toggle ${profile.vis_current_game === "friends" ? "on" : ""}`}
              aria-pressed={profile.vis_current_game === "friends"}
              onClick={() =>
                void updatePrivacy({
                  vis_current_game: profile.vis_current_game === "friends" ? "nobody" : "friends",
                })
              }
            />
          </div>

          <div className="social-privacy-row">
            <div className="social-privacy-row-text">
              <span className="social-privacy-row-title">Mostrar mi librería de juegos</span>
              <span className="social-privacy-row-desc">Permite a tus amigos ver tus juegos y juegos en común.</span>
            </div>
            <button
              type="button"
              className={`social-toggle ${profile.vis_library === "friends" ? "on" : ""}`}
              aria-pressed={profile.vis_library === "friends"}
              onClick={() =>
                void updatePrivacy({
                  vis_library: profile.vis_library === "friends" ? "nobody" : "friends",
                })
              }
            />
          </div>

          <div className="social-privacy-row">
            <div className="social-privacy-row-text">
              <span className="social-privacy-row-title">Mostrar jugados últimamente y horas</span>
              <span className="social-privacy-row-desc">Muestra tu actividad reciente y tiempo jugado.</span>
            </div>
            <button
              type="button"
              className={`social-toggle ${profile.vis_recent_games === "friends" ? "on" : ""}`}
              aria-pressed={profile.vis_recent_games === "friends"}
              onClick={() =>
                void updatePrivacy({
                  vis_recent_games: profile.vis_recent_games === "friends" ? "nobody" : "friends",
                })
              }
            />
          </div>

          <div className="social-privacy-row">
            <div className="social-privacy-row-text">
              <span className="social-privacy-row-title">Mostrar mis logros</span>
              <span className="social-privacy-row-desc">Muestra tu progreso de RetroAchievements por juego.</span>
            </div>
            <button
              type="button"
              className={`social-toggle ${profile.vis_achievements === "friends" ? "on" : ""}`}
              aria-pressed={profile.vis_achievements === "friends"}
              onClick={() =>
                void updatePrivacy({
                  vis_achievements: profile.vis_achievements === "friends" ? "nobody" : "friends",
                })
              }
            />
          </div>

          <div className="social-privacy-row">
            <div className="social-privacy-row-text">
              <span className="social-privacy-row-title">Permitir solicitudes de amistad</span>
              <span className="social-privacy-row-desc">Otros jugadores podrán enviarte solicitudes.</span>
            </div>
            <button
              type="button"
              className={`social-toggle ${profile.allow_friend_requests ? "on" : ""}`}
              aria-pressed={profile.allow_friend_requests}
              onClick={() =>
                void updatePrivacy({
                  allow_friend_requests: !profile.allow_friend_requests,
                })
              }
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 6 }}>
            <button
              type="button"
              className="social-btn-sm danger"
              onClick={() => {
                setPrivacyModalOpen(false);
                void signOut();
              }}
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
