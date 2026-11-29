import { useEffect } from "react";
import { SocialProvider, useSocial } from "../../context/SocialContext";
import SocialDrawer from "./SocialDrawer";
import SocialToast from "./SocialToast";
import SocialAuthModal from "./SocialAuthModal";
import SocialPrivacyModal from "./SocialPrivacyModal";
import FriendProfileModal from "./FriendProfileModal";
import "./Social.css";

function SocialWebSandboxInner() {
  const { setDrawerOpen, profile, setAuthModalOpen, totalUnread, onlineFriendsCount } = useSocial();

  useEffect(() => {
    setDrawerOpen(true);
  }, [setDrawerOpen]);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "radial-gradient(circle at 30% 20%, #111c33 0%, #070b14 70%)",
        color: "#f8fafc",
        display: "flex",
        flexDirection: "column",
        padding: 24,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", maxWidth: 680 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 800 }}>NewGame+ Social (Modo Prueba Web)</h1>
          <p style={{ fontSize: 13, color: "#94a3b8", marginTop: 4 }}>
            Usá esta pestaña como segunda cuenta para probar chat 1 a 1, presencia en vivo, perfiles y privacidad con tu app desktop.
          </p>
        </div>
        <button
          type="button"
          className="social-header-btn active"
          onClick={() => (profile ? setDrawerOpen((v) => !v) : setAuthModalOpen(true))}
        >
          <span>{profile ? profile.display_name : "Iniciar sesión"}</span>
          {profile && onlineFriendsCount > 0 && (
            <>
              <span className="social-header-online-dot" />
              <span className="social-header-online-count">{onlineFriendsCount}</span>
            </>
          )}
          {totalUnread > 0 && <span className="social-header-badge">{totalUnread}</span>}
        </button>
      </div>

      <SocialDrawer />
      <SocialToast />
      <SocialAuthModal />
      <SocialPrivacyModal />
      <FriendProfileModal localGames={[]} />
    </div>
  );
}

export default function SocialWebSandbox() {
  return (
    <SocialProvider games={[]}>
      <SocialWebSandboxInner />
    </SocialProvider>
  );
}
