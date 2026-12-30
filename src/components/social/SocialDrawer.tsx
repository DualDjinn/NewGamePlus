import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import pkg from "../../../package.json";
import { useSocial } from "../../context/SocialContext";
import type {
  FriendEntry,
  FriendProfileDetail,
  GameSharePayload,
  NetplayInvitePayload,
  PublicProfileSummary,
  StatusMode,
} from "../../types/social";
import { buildGameKey, getCloudHeroUrl } from "../../lib/socialSync";
import {
  findRomByCrc32,
  getCoverUrl,
  launchEdenMultiplayer,
  netplayJoinRoom,
} from "../../lib/tauri";
import ProfileHoverCard, {
  UserHoverCardSurface,
  supportsPopoverApi,
} from "./ProfileHoverCard";
import RemoteCoopModal from "../RemoteCoopModal";
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  EditIcon,
  FolderIcon,
  FolderPlusIcon,
  GamepadIcon,
  SendIcon,
  TrashIcon,
} from "../icons";
import {
  createFolderId,
  loadFriendFolders,
  saveFriendFolders,
  type FriendFoldersState,
} from "../../lib/friendFolders";
import "./Social.css";

function CloseSvg({ size = 14 }: { size?: number }) {
  return <CloseIcon size={size} />;
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function SocialDrawer() {
  const {
    configured,
    loadingAuth,
    profile,
    friends,
    friendRequests,
    messagesByFriend,
    totalUnread,
    lastPlayedGame,
    activeGame,
    totalUnlockedAchievements,
    localGames,
    drawerOpen,
    setDrawerOpen,
    activeChatFriendId,
    openChatWith,
    setViewingProfileId,
    setAuthModalOpen,
    setPrivacyModalOpen,
    selectedGameForShare,
    updateProfile,
    searchUsers,
    sendFriendRequest,
    acceptFriendRequest,
    removeFriendship,
    sendMessage,
    fetchFriendProfile,
  } = useSocial();

  const [panelMode, setPanelMode] = useState<"roster" | "add" | "requests">("roster");
  const [searchOpen, setSearchOpen] = useState(false);
  const [friendFilter, setFriendFilter] = useState("");
  const [joiningNetplayMsgId, setJoiningNetplayMsgId] = useState<string | null>(null);
  const [netplayJoinFeedback, setNetplayJoinFeedback] = useState<Record<string, string>>({});
  const [manualRomChoice, setManualRomChoice] = useState<Record<string, string>>({});
  const [activeRemoteCoopGuest, setActiveRemoteCoopGuest] = useState<{
    roomId: string;
    gameTitle: string;
    platform: string;
  } | null>(null);

  const connectNetplayWithRom = useCallback(
    async (
      msgId: string,
      invite: NetplayInvitePayload,
      romPath: string,
      fallbackCore?: string
    ) => {
      if (!invite.host_address) return;
      setJoiningNetplayMsgId(msgId);
      setNetplayJoinFeedback((prev) => ({ ...prev, [msgId]: "" }));
      try {
        if (invite.mode === "eden_room") {
          let password: string | null = null;
          if (invite.has_password) {
            const entered = window.prompt(
              `Ingresá la contraseña de la sala "${invite.room_name || invite.game_title}":`,
              ""
            );
            if (entered === null) {
              setJoiningNetplayMsgId(null);
              return;
            }
            password = entered;
          }
          await launchEdenMultiplayer({
            romPath,
            address: invite.host_address,
            port: invite.port || 24872,
            nickname: profile?.display_name || profile?.handle || "Player1",
            password,
          });
          setManualRomChoice((prev) => {
            const next = { ...prev };
            delete next[msgId];
            return next;
          });
          setNetplayJoinFeedback((prev) => ({
            ...prev,
            [msgId]: "¡Eden abierto! Conectando a la sala Switch...",
          }));
          return;
        }
        const coreToUse = invite.core_name || fallbackCore || "";
        await netplayJoinRoom(
          coreToUse,
          romPath,
          invite.host_address,
          invite.port || 55435,
          invite.room_code || "chat"
        );
        setManualRomChoice((prev) => {
          const next = { ...prev };
          delete next[msgId];
          return next;
        });
        setNetplayJoinFeedback((prev) => ({
          ...prev,
          [msgId]: "¡RetroArch abierto! Conectando a la partida...",
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setNetplayJoinFeedback((prev) => ({
          ...prev,
          [msgId]: `Error al conectar: ${msg}`,
        }));
      } finally {
        setJoiningNetplayMsgId(null);
      }
    },
    [profile?.display_name, profile?.handle]
  );

  const handleJoinNetplayFromChat = useCallback(
    async (msgId: string, invite: NetplayInvitePayload) => {
      if (!invite.host_address) return;
      setJoiningNetplayMsgId(msgId);
      setNetplayJoinFeedback((prev) => ({ ...prev, [msgId]: "" }));

      // 1. Nivel 1 (infalible): emparejamiento exacto por hash CRC32 de la ROM
      if (invite.rom_crc32) {
        try {
          const matchedRomPath = await findRomByCrc32(invite.platform, invite.rom_crc32);
          if (matchedRomPath) {
            const matchedGame = localGames.find((g) => g.rom_path === matchedRomPath);
            await connectNetplayWithRom(msgId, invite, matchedRomPath, matchedGame?.core_name);
            return;
          }
        } catch {
          // Si falla el hash, continuamos al fallback por nombre
        }
      }

      // 2. Nivel 2: coincidencia por título (display_name / name)
      const norm = (s: string) =>
        s
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, " ")
          .trim();

      const targetTitle = norm(invite.game_title || "");
      const targetPlat = (invite.platform || "").toUpperCase();

      const matchByTitle = (g: (typeof localGames)[number]) => {
        const d = norm(g.display_name || "");
        const n = norm(g.name || "");
        return (
          (targetTitle && (d === targetTitle || n === targetTitle)) ||
          (targetTitle.length >= 4 &&
            ((d && (d.includes(targetTitle) || targetTitle.includes(d))) ||
              (n && (n.includes(targetTitle) || targetTitle.includes(n)))))
        );
      };

      const matched =
        localGames.find(
          (g) => (g.platform || "").toUpperCase() === targetPlat && matchByTitle(g)
        ) || localGames.find(matchByTitle);

      if (matched) {
        await connectNetplayWithRom(msgId, invite, matched.rom_path, matched.core_name);
        return;
      }

      // 3. Nivel 3: selector manual entre los juegos locales de esa plataforma
      const samePlatformGames = localGames
        .filter((g) => (g.platform || "").toUpperCase() === targetPlat)
        .sort((a, b) => (a.display_name || a.name).localeCompare(b.display_name || b.name));

      setJoiningNetplayMsgId(null);
      if (samePlatformGames.length > 0) {
        setManualRomChoice((prev) => ({
          ...prev,
          [msgId]: prev[msgId] || samePlatformGames[0].rom_path,
        }));
        setNetplayJoinFeedback((prev) => ({
          ...prev,
          [msgId]: `No se encontró coincidencia automática. Elige tu ROM de ${invite.platform}:`,
        }));
      } else {
        setNetplayJoinFeedback((prev) => ({
          ...prev,
          [msgId]: `No tienes juegos de ${invite.platform} en tu biblioteca.`,
        }));
      }
    },
    [localGames, connectNetplayWithRom]
  );
  const [onlineCollapsed, setOnlineCollapsed] = useState(false);
  const [offlineCollapsed, setOfflineCollapsed] = useState(false);
  const [generalCollapsed, setGeneralCollapsed] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [openChatIds, setOpenChatIds] = useState<string[]>([]);

  // Friend Folders (LoL-style custom roster groups)
  const [folderState, setFolderState] = useState<FriendFoldersState>({
    folders: [],
    assignments: {},
  });
  const [folderCreateOpen, setFolderCreateOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [pendingAssignFriendId, setPendingAssignFriendId] = useState<string | null>(null);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState("");
  const [dragFriendId, setDragFriendId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    friend: FriendEntry;
    x: number;
    y: number;
  } | null>(null);

  const [addQuery, setAddQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PublicProfileSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [addFeedback, setAddFeedback] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const friendSearchInputRef = useRef<HTMLInputElement | null>(null);
  const folderCreateInputRef = useRef<HTMLInputElement | null>(null);

  // Shared Friend Hovercard state + cached friend profile details
  const friendHoverId = `social-friend-hovercard-${useId().replace(/:/g, "")}`;
  const friendPopoverRef = useRef<HTMLDivElement | null>(null);
  const friendOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const friendCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const friendDetailCacheRef = useRef<Record<string, FriendProfileDetail | "loading" | "error">>({});

  const [hoveredFriend, setHoveredFriend] = useState<FriendEntry | null>(null);
  const [friendCardOpen, setFriendCardOpen] = useState(false);
  const [friendCardPos, setFriendCardPos] = useState<{ top: number; right: number; caretTop: number }>({
    top: 80,
    right: 298,
    caretTop: 24,
  });
  const [friendDetailsMap, setFriendDetailsMap] = useState<Record<string, FriendProfileDetail | null>>({});
  const [friendLoadingId, setFriendLoadingId] = useState<string | null>(null);

  const clearFriendHoverTimers = useCallback(() => {
    if (friendOpenTimerRef.current) {
      clearTimeout(friendOpenTimerRef.current);
      friendOpenTimerRef.current = null;
    }
    if (friendCloseTimerRef.current) {
      clearTimeout(friendCloseTimerRef.current);
      friendCloseTimerRef.current = null;
    }
  }, []);

  const hideFriendHovercard = useCallback(() => {
    clearFriendHoverTimers();
    const el = friendPopoverRef.current;
    if (el && supportsPopoverApi()) {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
      } catch {
        // ignore
      }
    }
    setFriendCardOpen(false);
  }, [clearFriendHoverTimers]);

  const ensureFriendDetail = useCallback(
    (friendId: string) => {
      const cached = friendDetailCacheRef.current[friendId];
      if (cached) return;
      friendDetailCacheRef.current[friendId] = "loading";
      setFriendLoadingId(friendId);
      void fetchFriendProfile(friendId).then(({ data }) => {
        friendDetailCacheRef.current[friendId] = data ?? "error";
        setFriendDetailsMap((prev) => ({ ...prev, [friendId]: data }));
        setFriendLoadingId((curr) => (curr === friendId ? null : curr));
      });
    },
    [fetchFriendProfile],
  );

  const openFriendHovercard = useCallback(
    (friend: FriendEntry, targetEl: HTMLElement) => {
      clearFriendHoverTimers();
      ensureFriendDetail(friend.profile.id);

      const applyShow = () => {
        const rect = targetEl.getBoundingClientRect();
        const drawerEl = targetEl.closest(".social-drawer") as HTMLElement | null;
        const drawerRect = drawerEl?.getBoundingClientRect();
        const cardHeight = 310;
        const top = Math.max(12, Math.min(rect.top - 16, window.innerHeight - cardHeight - 12));
        const rightAnchor = drawerRect ? drawerRect.left : rect.left;
        const right = Math.max(12, window.innerWidth - rightAnchor + 14);
        const caretTop = Math.max(18, Math.min(rect.top + rect.height / 2 - top - 6, 118));

        setHoveredFriend(friend);
        setFriendCardPos({ top, right, caretTop });
        setFriendCardOpen(true);

        const el = friendPopoverRef.current;
        if (el && supportsPopoverApi()) {
          try {
            if (!el.matches(":popover-open")) el.showPopover();
          } catch {
            // fallback class handles visibility
          }
        }
      };

      // Switch immediately when already previewing another friend; otherwise apply short intent delay
      if (friendCardOpen) {
        applyShow();
      } else {
        friendOpenTimerRef.current = setTimeout(applyShow, 150);
      }
    },
    [clearFriendHoverTimers, ensureFriendDetail, friendCardOpen],
  );

  const scheduleCloseFriendHovercard = useCallback(() => {
    clearFriendHoverTimers();
    friendCloseTimerRef.current = setTimeout(() => {
      hideFriendHovercard();
    }, 130);
  }, [clearFriendHoverTimers, hideFriendHovercard]);

  const cancelCloseFriendHovercard = useCallback(() => {
    if (friendCloseTimerRef.current) {
      clearTimeout(friendCloseTimerRef.current);
      friendCloseTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    setFolderState(loadFriendFolders(profile?.id));
  }, [profile?.id]);

  const updateFolders = useCallback(
    (updater: (prev: FriendFoldersState) => FriendFoldersState) => {
      setFolderState((prev) => {
        const next = updater(prev);
        saveFriendFolders(profile?.id, next);
        return next;
      });
    },
    [profile?.id],
  );

  const handleCreateFolder = useCallback(
    (e?: FormEvent) => {
      e?.preventDefault();
      const trimmed = newFolderName.trim();
      if (!trimmed) return;
      const id = createFolderId();
      updateFolders((prev) => ({
        folders: [...prev.folders, { id, name: trimmed, collapsed: false }],
        assignments: pendingAssignFriendId
          ? { ...prev.assignments, [pendingAssignFriendId]: id }
          : prev.assignments,
      }));
      setNewFolderName("");
      setPendingAssignFriendId(null);
      setFolderCreateOpen(false);
    },
    [newFolderName, pendingAssignFriendId, updateFolders],
  );

  const handleToggleFolderCollapse = useCallback(
    (folderId: string) => {
      updateFolders((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === folderId ? { ...f, collapsed: !f.collapsed } : f,
        ),
      }));
    },
    [updateFolders],
  );

  const handleCommitRenameFolder = useCallback(() => {
    if (!editingFolderId) return;
    const trimmed = editingFolderName.trim();
    if (trimmed) {
      updateFolders((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === editingFolderId ? { ...f, name: trimmed } : f,
        ),
      }));
    }
    setEditingFolderId(null);
    setEditingFolderName("");
  }, [editingFolderId, editingFolderName, updateFolders]);

  const handleDeleteFolder = useCallback(
    (folderId: string) => {
      updateFolders((prev) => {
        const nextAssignments = { ...prev.assignments };
        for (const [friendId, assignedId] of Object.entries(nextAssignments)) {
          if (assignedId === folderId) {
            delete nextAssignments[friendId];
          }
        }
        return {
          folders: prev.folders.filter((f) => f.id !== folderId),
          assignments: nextAssignments,
        };
      });
      if (editingFolderId === folderId) {
        setEditingFolderId(null);
        setEditingFolderName("");
      }
    },
    [editingFolderId, updateFolders],
  );

  const handleAssignFriendToFolder = useCallback(
    (friendId: string, folderId: string | null) => {
      updateFolders((prev) => {
        const nextAssignments = { ...prev.assignments };
        if (!folderId) {
          delete nextAssignments[friendId];
        } else {
          nextAssignments[friendId] = folderId;
        }
        return {
          ...prev,
          assignments: nextAssignments,
        };
      });
    },
    [updateFolders],
  );

  useEffect(() => {
    if (!drawerOpen) {
      hideFriendHovercard();
      setContextMenu(null);
      setFolderCreateOpen(false);
      setPendingAssignFriendId(null);
      setEditingFolderId(null);
      friendDetailCacheRef.current = {};
    }
    return () => clearFriendHoverTimers();
  }, [drawerOpen, hideFriendHovercard, clearFriendHoverTimers]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [contextMenu]);

  // Lookup map so friend hovercards can use local widescreen hero_path when both users share a game
  const localHeroByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of localGames) {
      const art = g.hero_path || g.cover_path;
      if (!art) continue;
      const title = g.display_name || g.name;
      const key = buildGameKey(g.platform, title);
      if (!map.has(key) || g.hero_path) {
        map.set(key, art);
      }
    }
    return map;
  }, [localGames]);

  const activeFriend = useMemo(
    () => friends.find((f) => f.profile.id === activeChatFriendId) ?? null,
    [friends, activeChatFriendId],
  );

  // Keep chat window mounted briefly during exit animation so it returns smoothly to its origin
  const [renderedChatFriend, setRenderedChatFriend] = useState<FriendEntry | null>(activeFriend);
  const [chatClosing, setChatClosing] = useState(false);
  const chatCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (chatCloseTimerRef.current) {
      clearTimeout(chatCloseTimerRef.current);
      chatCloseTimerRef.current = null;
    }

    if (!drawerOpen) {
      setRenderedChatFriend(null);
      setChatClosing(false);
      return;
    }

    if (activeFriend) {
      setRenderedChatFriend(activeFriend);
      setChatClosing(false);
      return;
    }

    if (renderedChatFriend) {
      setChatClosing(true);
      chatCloseTimerRef.current = setTimeout(() => {
        setRenderedChatFriend(null);
        setChatClosing(false);
        chatCloseTimerRef.current = null;
      }, 210);
    }

    return () => {
      if (chatCloseTimerRef.current) {
        clearTimeout(chatCloseTimerRef.current);
        chatCloseTimerRef.current = null;
      }
    };
  }, [activeFriend, drawerOpen]);

  const activeMessages = renderedChatFriend
    ? messagesByFriend[renderedChatFriend.profile.id] ?? []
    : [];

  // Track open chat tabs whenever activeChatFriendId is selected
  useEffect(() => {
    if (!activeChatFriendId) return;
    setOpenChatIds((prev) =>
      prev.includes(activeChatFriendId) ? prev : [...prev.slice(-4), activeChatFriendId],
    );
  }, [activeChatFriendId]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (contextMenu) {
          setContextMenu(null);
        } else if (editingFolderId) {
          setEditingFolderId(null);
          setEditingFolderName("");
        } else if (folderCreateOpen) {
          setFolderCreateOpen(false);
          setNewFolderName("");
          setPendingAssignFriendId(null);
        } else if (statusMenuOpen) {
          setStatusMenuOpen(false);
        } else if (searchOpen) {
          setSearchOpen(false);
          setFriendFilter("");
        } else if (activeChatFriendId) {
          openChatWith(null);
        } else {
          setDrawerOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    drawerOpen,
    contextMenu,
    editingFolderId,
    folderCreateOpen,
    statusMenuOpen,
    searchOpen,
    activeChatFriendId,
    openChatWith,
    setDrawerOpen,
  ]);

  const lastScrolledChatRef = useRef<string | null>(null);
  const lastScrolledCountRef = useRef<number>(0);

  useLayoutEffect(() => {
    if (!drawerOpen || !activeChatFriendId) {
      lastScrolledChatRef.current = null;
      lastScrolledCountRef.current = 0;
      return;
    }
    const endEl = messagesEndRef.current;
    if (!endEl) return;

    const isInitialOpenOrSwitch =
      lastScrolledChatRef.current !== activeChatFriendId ||
      lastScrolledCountRef.current === 0;

    endEl.scrollIntoView({
      behavior: isInitialOpenOrSwitch ? "instant" : "smooth",
      block: "end",
    });

    lastScrolledChatRef.current = activeChatFriendId;
    lastScrolledCountRef.current = activeMessages.length;
  }, [drawerOpen, activeChatFriendId, activeMessages.length]);

  useEffect(() => {
    if (drawerOpen && activeChatFriendId) {
      chatInputRef.current?.focus();
    }
  }, [drawerOpen, activeChatFriendId]);

  useEffect(() => {
    if (drawerOpen && panelMode === "roster" && searchOpen) {
      const timer = setTimeout(() => {
        friendSearchInputRef.current?.focus({ preventScroll: true });
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [drawerOpen, panelMode, searchOpen]);

  useEffect(() => {
    if (drawerOpen && panelMode === "roster" && folderCreateOpen) {
      const timer = setTimeout(() => {
        folderCreateInputRef.current?.focus({ preventScroll: true });
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [drawerOpen, panelMode, folderCreateOpen]);

  useEffect(() => {
    if (panelMode !== "add") return;
    const q = addQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void searchUsers(q).then((res) => {
        if (!cancelled) {
          setSearchResults(res);
          setSearching(false);
        }
      });
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [addQuery, panelMode, searchUsers]);

  if (!drawerOpen) return null;

  const filteredFriends = friends.filter((f) => {
    const q = friendFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      f.profile.display_name.toLowerCase().includes(q) ||
      f.profile.handle.toLowerCase().includes(q)
    );
  });

  const onlineFriends = filteredFriends.filter((f) => f.presence !== null);
  const offlineFriends = filteredFriends.filter((f) => f.presence === null);
  const incomingRequests = friendRequests.filter((r) => r.direction === "incoming");
  const outgoingRequests = friendRequests.filter((r) => r.direction === "outgoing");

  const effectiveStatusMode: StatusMode =
    profile?.vis_online_status === "nobody"
      ? "invisible"
      : (profile?.status_mode ?? "online");

  const statusLabel =
    effectiveStatusMode === "online"
      ? "En línea"
      : effectiveStatusMode === "away"
      ? "Ausente"
      : "Invisible";

  const handleCloseChatTab = (friendId: string) => {
    setOpenChatIds((prev) => {
      const next = prev.filter((id) => id !== friendId);
      if (activeChatFriendId === friendId) {
        openChatWith(next.length > 0 ? next[next.length - 1] : null);
      }
      return next;
    });
  };

  const handleSendText = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeChatFriendId || !draft.trim() || sending) return;
    setSending(true);
    const text = draft;
    setDraft("");
    try {
      await sendMessage(activeChatFriendId, text, "text", null);
    } finally {
      setSending(false);
      requestAnimationFrame(() => chatInputRef.current?.focus());
    }
  };

  const handleShareSelectedGame = async () => {
    if (!activeChatFriendId || !selectedGameForShare || sending) return;
    const title = selectedGameForShare.display_name || selectedGameForShare.name;
    const payload: GameSharePayload = {
      game_key: buildGameKey(selectedGameForShare.platform, title),
      title,
      platform: selectedGameForShare.platform,
      cover_url:
        selectedGameForShare.cover_path && /^https?:\/\//i.test(selectedGameForShare.cover_path)
          ? selectedGameForShare.cover_path
          : null,
    };
    setSending(true);
    try {
      await sendMessage(
        activeChatFriendId,
        `Te comparto ${title} (${selectedGameForShare.platform})`,
        "game_share",
        payload,
      );
    } finally {
      setSending(false);
      requestAnimationFrame(() => chatInputRef.current?.focus());
    }
  };

  const handleCopyCode = () => {
    if (!profile?.friend_code) return;
    void navigator.clipboard?.writeText(profile.friend_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <>
      <div
        className="social-drawer-backdrop"
        onClick={() => {
          setStatusMenuOpen(false);
          setDrawerOpen(false);
        }}
      />

      {/* DOCKED 1-ON-1 CHAT WINDOW (Opens to the left of the LoL-style roster) */}
      {profile && renderedChatFriend && (
        <section
          className={`social-chat-dock${chatClosing ? " is-closing" : ""}`}
          role="dialog"
          aria-label={`Chat con ${renderedChatFriend.profile.display_name}`}
        >
          {openChatIds.length > 1 && (
            <div className="social-chat-tabs">
              {openChatIds.map((id) => {
                const tabFriend = friends.find((f) => f.profile.id === id);
                if (!tabFriend) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`social-chat-tab ${id === activeChatFriendId ? "active" : ""}`}
                    onClick={() => openChatWith(id)}
                  >
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {tabFriend.profile.display_name}
                    </span>
                    {tabFriend.unread_count > 0 && (
                      <span className="social-unread-pill">{tabFriend.unread_count}</span>
                    )}
                    <span
                      className="social-chat-tab-close"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloseChatTab(id);
                      }}
                    >
                      <CloseSvg size={11} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="social-drawer-header">
            <div
              className="social-drawer-header-left"
              style={{ cursor: "pointer" }}
              onClick={() => setViewingProfileId(renderedChatFriend.profile.id)}
            >
              <div className="social-avatar-wrap">
                {renderedChatFriend.profile.avatar_url ? (
                  <img src={renderedChatFriend.profile.avatar_url} alt="" className="social-avatar-img" />
                ) : (
                  <div className="social-avatar-fallback">
                    {renderedChatFriend.profile.display_name.charAt(0).toUpperCase()}
                  </div>
                )}
                <span
                  className={`social-status-dot ${
                    renderedChatFriend.presence ? renderedChatFriend.presence.status : "offline"
                  }`}
                />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="social-drawer-title">{renderedChatFriend.profile.display_name}</div>
                <div
                  className={`social-drawer-subtitle ${
                    renderedChatFriend.presence?.current_game ? "playing" : ""
                  }`}
                >
                  {renderedChatFriend.presence?.current_game
                    ? `Jugando ${renderedChatFriend.presence.current_game.title}`
                    : renderedChatFriend.presence
                    ? renderedChatFriend.presence.status === "away"
                      ? "Ausente"
                      : "En línea"
                    : "Desconectado"}
                </div>
              </div>
            </div>
            <div className="social-drawer-header-actions">
              <button
                type="button"
                className="social-icon-btn"
                onClick={() => handleCloseChatTab(renderedChatFriend.profile.id)}
                aria-label="Cerrar chat"
              >
                <CloseSvg />
              </button>
            </div>
          </div>

          <div className="social-chat-messages">
            {activeMessages.length === 0 ? (
              <div className="social-empty-box">
                <p>Aún no hay mensajes con {renderedChatFriend.profile.display_name}. ¡Saludalo!</p>
              </div>
            ) : (
              activeMessages.map((msg) => {
                const isOwn = msg.sender_id === profile.id;
                const gamePayload =
                  msg.message_type === "game_share" ? (msg.payload as GameSharePayload | null) : null;
                const netplayPayload =
                  msg.message_type === "netplay_invite"
                    ? (msg.payload as NetplayInvitePayload | null)
                    : null;

                return (
                  <div key={msg.id} className={`social-msg-row ${isOwn ? "outgoing" : "incoming"}`}>
                    <div className="social-msg-bubble">
                      <div>{msg.body}</div>
                      {gamePayload && (
                        <div className="social-msg-game-card">
                          {gamePayload.cover_url && (
                            <img
                              src={gamePayload.cover_url}
                              alt={gamePayload.title}
                              className="social-msg-game-cover"
                            />
                          )}
                          <div className="social-msg-game-meta">
                            <span className="social-msg-game-title">{gamePayload.title}</span>
                            <span className="social-msg-game-platform">{gamePayload.platform}</span>
                          </div>
                        </div>
                      )}
                      {netplayPayload && (
                        <div className="social-msg-game-card social-msg-netplay-card">
                          <div className="social-msg-netplay-top">
                            <div className="social-msg-game-meta">
                              <span className="social-msg-game-title">
                                {netplayPayload.mode === "remote_coop"
                                  ? `Co-op Remoto · ${netplayPayload.game_title}`
                                  : netplayPayload.mode === "eden_room"
                                    ? `Sala Switch · ${netplayPayload.game_title}`
                                    : `Invitación Netplay · ${netplayPayload.game_title}`}
                              </span>
                              <span className="social-msg-game-platform">
                                {netplayPayload.mode === "eden_room"
                                  ? `${netplayPayload.room_name || "Eden LAN/LDN"} · ${netplayPayload.host_address}:${netplayPayload.port || 24872}${netplayPayload.has_password ? " · Privada" : ""}`
                                  : `${netplayPayload.platform} · ${
                                      netplayPayload.mode === "remote_coop"
                                        ? "Streaming P2P (sin instalar el juego)"
                                        : "Partida Netplay"
                                    }`}
                              </span>
                            </div>
                            {!isOwn &&
                              netplayPayload.mode === "remote_coop" &&
                              netplayPayload.room_code && (
                                <button
                                  type="button"
                                  className="social-netplay-join-btn"
                                  onClick={() =>
                                    setActiveRemoteCoopGuest({
                                      roomId: netplayPayload.room_code!,
                                      gameTitle: netplayPayload.game_title,
                                      platform: netplayPayload.platform,
                                    })
                                  }
                                >
                                  Unirse
                                </button>
                              )}
                            {!isOwn &&
                              netplayPayload.mode !== "remote_coop" &&
                              netplayPayload.host_address &&
                              !manualRomChoice[msg.id] && (
                                <button
                                  type="button"
                                  className="social-netplay-join-btn"
                                  disabled={joiningNetplayMsgId === msg.id}
                                  onClick={() =>
                                    void handleJoinNetplayFromChat(msg.id, netplayPayload)
                                  }
                                >
                                  {joiningNetplayMsgId === msg.id ? "Conectando..." : "Unirse"}
                                </button>
                              )}
                          </div>
                          {netplayJoinFeedback[msg.id] && (
                            <span className="social-netplay-feedback">
                              {netplayJoinFeedback[msg.id]}
                            </span>
                          )}
                          {!isOwn && netplayPayload.host_address && manualRomChoice[msg.id] && (
                            <div className="social-netplay-manual-picker">
                              <select
                                className="social-netplay-rom-select"
                                value={manualRomChoice[msg.id]}
                                onChange={(e) =>
                                  setManualRomChoice((prev) => ({
                                    ...prev,
                                    [msg.id]: e.target.value,
                                  }))
                                }
                              >
                                {localGames
                                  .filter(
                                    (g) =>
                                      (g.platform || "").toUpperCase() ===
                                      (netplayPayload.platform || "").toUpperCase()
                                  )
                                  .sort((a, b) =>
                                    (a.display_name || a.name).localeCompare(b.display_name || b.name)
                                  )
                                  .map((g) => (
                                    <option key={g.id} value={g.rom_path}>
                                      {g.display_name || g.name}
                                    </option>
                                  ))}
                              </select>
                              <button
                                type="button"
                                className="social-netplay-join-btn"
                                disabled={joiningNetplayMsgId === msg.id}
                                onClick={() => {
                                  const chosen = localGames.find(
                                    (g) => g.rom_path === manualRomChoice[msg.id]
                                  );
                                  if (chosen) {
                                    void connectNetplayWithRom(
                                      msg.id,
                                      netplayPayload,
                                      chosen.rom_path,
                                      chosen.core_name
                                    );
                                  }
                                }}
                              >
                                {joiningNetplayMsgId === msg.id ? "Conectando..." : "Conectar"}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <span className="social-msg-time">{formatShortTime(msg.created_at)}</span>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          <form className="social-chat-footer" onSubmit={handleSendText}>
            <input
              ref={chatInputRef}
              className="social-input"
              type="text"
              placeholder="Escribir mensaje..."
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={2000}
              autoFocus
            />
            {selectedGameForShare && (
              <button
                type="button"
                className="social-icon-btn"
                title={`Compartir ${selectedGameForShare.display_name || selectedGameForShare.name}`}
                aria-label="Compartir juego seleccionado"
                onClick={() => void handleShareSelectedGame()}
              >
                <GamepadIcon size={15} />
              </button>
            )}
            <button
              type="submit"
              className="social-send-btn"
              disabled={!draft.trim() || sending}
              aria-label="Enviar mensaje"
            >
              <SendIcon size={14} />
            </button>
          </form>
        </section>
      )}

      {/* RIGHT SLIM ROSTER PANEL (LoL-style) */}
      <aside className="social-drawer" role="dialog" aria-label="Panel Social">
        {!configured ? (
          <>
            <div className="social-drawer-header">
              <div className="social-drawer-title">SOCIAL</div>
              <button
                type="button"
                className="social-icon-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="Cerrar"
              >
                <CloseSvg />
              </button>
            </div>
            <div className="social-empty-box">
              <h3>Modo offline activo</h3>
              <p>Configurá Supabase en .env.local para habilitar amigos y chat.</p>
            </div>
          </>
        ) : loadingAuth ? (
          <div className="social-empty-box">
            <p>Conectando...</p>
          </div>
        ) : !profile ? (
          <>
            <div className="social-drawer-header">
              <div className="social-drawer-title">SOCIAL</div>
              <button
                type="button"
                className="social-icon-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="Cerrar"
              >
                <CloseSvg />
              </button>
            </div>
            <div className="social-empty-box">
              <h3>Conectá con tus amigos</h3>
              <p>
                Iniciá sesión para chatear 1 a 1, ver qué están jugando y explorar sus librerías y
                logros.
              </p>
              <button
                type="button"
                className="social-primary-btn"
                onClick={() => setAuthModalOpen(true)}
              >
                Iniciar sesión
              </button>
            </div>
          </>
        ) : (
          <>
            {/* 1. PROFILE HERO HEADER */}
            <div className="social-lol-profile">
              <ProfileHoverCard
                profile={profile}
                effectiveStatusMode={effectiveStatusMode}
                statusLabel={statusLabel}
                lastPlayedGame={lastPlayedGame}
                activeGame={activeGame}
                totalUnlockedAchievements={totalUnlockedAchievements}
                onAvatarClick={() => setPrivacyModalOpen(true)}
              />

              <div className="social-lol-profile-meta">
                <div className="social-lol-top-controls">
                  <button
                    type="button"
                    className={`social-icon-btn ${panelMode === "requests" ? "active" : ""}`}
                    onClick={() =>
                      setPanelMode((m) => (m === "requests" ? "roster" : "requests"))
                    }
                    title="Solicitudes"
                    aria-label="Solicitudes"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                    {incomingRequests.length > 0 && <span className="social-mini-dot" />}
                  </button>
                  <button
                    type="button"
                    className="social-icon-btn"
                    onClick={() => setPrivacyModalOpen(true)}
                    title="Cuenta y Privacidad"
                    aria-label="Cuenta y Privacidad"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="social-icon-btn"
                    onClick={() => setDrawerOpen(false)}
                    title="Cerrar"
                    aria-label="Cerrar"
                  >
                    <CloseSvg />
                  </button>
                </div>

                <div className="social-lol-name">{profile.display_name}</div>
                <button
                  type="button"
                  className={`social-lol-status-btn ${effectiveStatusMode}`}
                  onClick={() => setStatusMenuOpen((v) => !v)}
                  title="Cambiar estado"
                >
                  <span className={`social-inline-dot ${effectiveStatusMode}`} aria-hidden="true" />
                  <span>{statusLabel}</span>
                </button>
              </div>

              {statusMenuOpen && (
                <div className="social-lol-status-menu">
                  {(["online", "away", "invisible"] as StatusMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className="social-lol-status-option"
                      onClick={() => {
                        setStatusMenuOpen(false);
                        void updateProfile({ status_mode: m });
                      }}
                    >
                      <span className={`social-inline-dot ${m}`} aria-hidden="true" />
                      <span>
                        {m === "online" ? "En línea" : m === "away" ? "Ausente" : "Invisible"}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 2. SOCIAL SUB-TOOLBAR (Inline Right-to-Left Search / New Folder Swap) */}
            <div
              className={`social-lol-toolbar ${
                panelMode === "roster" && searchOpen
                  ? "search-active"
                  : panelMode === "roster" && folderCreateOpen
                  ? "folder-active"
                  : ""
              }`}
            >
              <div
                className="social-lol-toolbar-default"
                aria-hidden={panelMode === "roster" && (searchOpen || folderCreateOpen)}
              >
                <span className="social-lol-toolbar-title">
                  {panelMode === "add"
                    ? "AGREGAR AMIGO"
                    : panelMode === "requests"
                    ? "SOLICITUDES"
                    : "SOCIAL"}
                </span>
                <div className="social-lol-toolbar-icons">
                  <button
                    type="button"
                    className={`social-icon-btn ${panelMode === "add" ? "active" : ""}`}
                    onClick={() => {
                      setSearchOpen(false);
                      setFolderCreateOpen(false);
                      setPendingAssignFriendId(null);
                      setFriendFilter("");
                      setPanelMode((m) => (m === "add" ? "roster" : "add"));
                      setAddFeedback(null);
                    }}
                    title="Agregar amigo"
                    aria-label="Agregar amigo"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="8.5" cy="7" r="4" />
                      <line x1="20" y1="8" x2="20" y2="14" />
                      <line x1="23" y1="11" x2="17" y2="11" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="social-icon-btn"
                    onClick={() => {
                      setPanelMode("roster");
                      setSearchOpen(false);
                      setFriendFilter("");
                      setPendingAssignFriendId(null);
                      setNewFolderName("");
                      setFolderCreateOpen(true);
                    }}
                    title="Agregar carpeta"
                    aria-label="Agregar carpeta"
                  >
                    <FolderPlusIcon size={15} />
                  </button>
                  <button
                    type="button"
                    className="social-icon-btn"
                    onClick={() => {
                      setPanelMode("roster");
                      setFolderCreateOpen(false);
                      setPendingAssignFriendId(null);
                      setSearchOpen(true);
                    }}
                    title="Buscar en tu lista"
                    aria-label="Buscar en tu lista"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                  </button>
                </div>
              </div>

              <div className="social-lol-toolbar-search" aria-hidden={!(panelMode === "roster" && searchOpen)}>
                <svg
                  className="social-toolbar-search-icon"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  ref={friendSearchInputRef}
                  className="social-toolbar-search-input"
                  type="text"
                  placeholder="Buscar amigos..."
                  value={friendFilter}
                  tabIndex={panelMode === "roster" && searchOpen ? 0 : -1}
                  onChange={(e) => setFriendFilter(e.target.value)}
                />
                <button
                  type="button"
                  className="social-icon-btn"
                  tabIndex={panelMode === "roster" && searchOpen ? 0 : -1}
                  onClick={() => {
                    setSearchOpen(false);
                    setFriendFilter("");
                  }}
                  title="Cerrar búsqueda"
                  aria-label="Cerrar búsqueda"
                >
                  <CloseSvg />
                </button>
              </div>

              <form
                className="social-lol-toolbar-folder"
                aria-hidden={!(panelMode === "roster" && folderCreateOpen)}
                onSubmit={handleCreateFolder}
              >
                <FolderPlusIcon size={15} className="social-toolbar-search-icon" />
                <input
                  ref={folderCreateInputRef}
                  className="social-toolbar-search-input"
                  type="text"
                  placeholder="Nombre de la carpeta..."
                  maxLength={28}
                  value={newFolderName}
                  tabIndex={panelMode === "roster" && folderCreateOpen ? 0 : -1}
                  onChange={(e) => setNewFolderName(e.target.value)}
                />
                <button
                  type="submit"
                  className="social-icon-btn"
                  tabIndex={panelMode === "roster" && folderCreateOpen ? 0 : -1}
                  disabled={!newFolderName.trim()}
                  title="Crear carpeta"
                  aria-label="Crear carpeta"
                >
                  <CheckIcon size={14} />
                </button>
                <button
                  type="button"
                  className="social-icon-btn"
                  tabIndex={panelMode === "roster" && folderCreateOpen ? 0 : -1}
                  onClick={() => {
                    setFolderCreateOpen(false);
                    setNewFolderName("");
                    setPendingAssignFriendId(null);
                  }}
                  title="Cancelar"
                  aria-label="Cancelar"
                >
                  <CloseSvg />
                </button>
              </form>
            </div>

            {/* 3. MAIN BODY (Roster / Add Friend / Requests) */}
            <div className="social-drawer-body">
              {panelMode === "add" ? (
                <>
                  <div className="social-code-card">
                    <div>
                      <div className="social-drawer-subtitle">Tu código</div>
                      <div className="social-code-value">{profile.friend_code}</div>
                    </div>
                    <button type="button" className="social-btn-sm primary" onClick={handleCopyCode}>
                      {copiedCode ? "¡Copiado!" : "Copiar"}
                    </button>
                  </div>

                  <div style={{ padding: "0 2px 6px" }}>
                    <input
                      className="social-input"
                      type="text"
                      placeholder="@usuario o código NG-XXXX..."
                      value={addQuery}
                      onChange={(e) => setAddQuery(e.target.value)}
                      autoFocus
                    />
                  </div>

                  {addFeedback && <div className="social-info-banner">{addFeedback}</div>}
                  {searching && <div className="social-drawer-subtitle">Buscando...</div>}

                  {searchResults.map((user) => {
                    const alreadyFriend = friends.some((f) => f.profile.id === user.id);
                    const pendingReq = friendRequests.some((r) => r.profile.id === user.id);
                    return (
                      <div key={user.id} className="social-request-card">
                        <div className="social-avatar-wrap">
                          {user.avatar_url ? (
                            <img src={user.avatar_url} alt="" className="social-avatar-img" />
                          ) : (
                            <div className="social-avatar-fallback">
                              {user.display_name.charAt(0).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="social-friend-info">
                          <div className="social-friend-name">{user.display_name}</div>
                          <div className="social-friend-sub">@{user.handle}</div>
                        </div>
                        {alreadyFriend ? (
                          <span className="social-drawer-subtitle">Amigo</span>
                        ) : pendingReq ? (
                          <span className="social-drawer-subtitle">Enviada</span>
                        ) : (
                          <button
                            type="button"
                            className="social-btn-sm primary"
                            onClick={async () => {
                              const err = await sendFriendRequest(user.id);
                              setAddFeedback(err ? err : `Solicitud enviada a ${user.display_name}.`);
                            }}
                          >
                            +
                          </button>
                        )}
                      </div>
                    );
                  })}
                </>
              ) : panelMode === "requests" ? (
                <>
                  {incomingRequests.length === 0 && outgoingRequests.length === 0 ? (
                    <div className="social-empty-box">
                      <p>No tenés solicitudes pendientes.</p>
                    </div>
                  ) : (
                    <>
                      {incomingRequests.length > 0 && (
                        <>
                          <div className="social-section-label">
                            Recibidas ({incomingRequests.length})
                          </div>
                          {incomingRequests.map((req) => (
                            <div key={req.friendship_id} className="social-request-card">
                              <div className="social-friend-info">
                                <div className="social-friend-name">{req.profile.display_name}</div>
                                <div className="social-friend-sub">@{req.profile.handle}</div>
                              </div>
                              <button
                                type="button"
                                className="social-btn-sm primary"
                                onClick={() => void acceptFriendRequest(req.friendship_id)}
                              >
                                <CheckIcon size={13} />
                              </button>
                              <button
                                type="button"
                                className="social-btn-sm"
                                onClick={() => void removeFriendship(req.friendship_id)}
                              >
                                <CloseSvg size={11} />
                              </button>
                            </div>
                          ))}
                        </>
                      )}

                      {outgoingRequests.length > 0 && (
                        <>
                          <div className="social-section-label">
                            Enviadas ({outgoingRequests.length})
                          </div>
                          {outgoingRequests.map((req) => (
                            <div key={req.friendship_id} className="social-request-card">
                              <div className="social-friend-info">
                                <div className="social-friend-name">{req.profile.display_name}</div>
                                <div className="social-friend-sub">Esperando...</div>
                              </div>
                              <button
                                type="button"
                                className="social-btn-sm"
                                onClick={() => void removeFriendship(req.friendship_id)}
                              >
                                <CloseSvg size={11} />
                              </button>
                            </div>
                          ))}
                        </>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  {/* Incoming requests banner right at top of roster when present */}
                  {incomingRequests.length > 0 && (
                    <div className="social-request-card" style={{ borderColor: "rgba(16,185,129,0.35)" }}>
                      <div className="social-friend-info">
                        <div className="social-friend-name">
                          {incomingRequests.length} solicitud{incomingRequests.length > 1 ? "es" : ""}
                        </div>
                        <div className="social-friend-sub">
                          {incomingRequests[0].profile.display_name} quiere agregarte
                        </div>
                      </div>
                      <button
                        type="button"
                        className="social-btn-sm primary"
                        onClick={() => setPanelMode("requests")}
                      >
                        Ver
                      </button>
                    </div>
                  )}

                  {(() => {
                    const hasCustomFolders = folderState.folders.length > 0;

                    const sortOnlineFirst = (list: FriendEntry[]) =>
                      [...list].sort((a, b) => {
                        const aOnline = a.presence !== null ? 0 : 1;
                        const bOnline = b.presence !== null ? 0 : 1;
                        if (aOnline !== bOnline) return aOnline - bOnline;
                        return a.profile.display_name.localeCompare(b.profile.display_name);
                      });

                    const renderFriendRow = (f: FriendEntry) => {
                      const isOffline = f.presence === null;
                      return (
                        <div
                          key={f.friendship_id}
                          draggable={hasCustomFolders}
                          className={`social-friend-row${isOffline ? " is-offline" : ""}${
                            activeChatFriendId === f.profile.id ? " active-chat" : ""
                          }${dragFriendId === f.profile.id ? " is-dragging" : ""}`}
                          aria-describedby={
                            hoveredFriend?.profile.id === f.profile.id ? friendHoverId : undefined
                          }
                          onDragStart={(e) => {
                            hideFriendHovercard();
                            setContextMenu(null);
                            setDragFriendId(f.profile.id);
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", f.profile.id);
                          }}
                          onDragEnd={() => {
                            setDragFriendId(null);
                            setDragOverFolderId(null);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            hideFriendHovercard();
                            const menuW = 216;
                            const menuH = 160 + folderState.folders.length * 32;
                            const x = Math.max(8, Math.min(e.clientX, window.innerWidth - menuW - 8));
                            const y = Math.max(8, Math.min(e.clientY, window.innerHeight - menuH - 8));
                            setContextMenu({ friend: f, x, y });
                          }}
                          onPointerEnter={(e) => openFriendHovercard(f, e.currentTarget)}
                          onPointerLeave={scheduleCloseFriendHovercard}
                          onClick={() => {
                            hideFriendHovercard();
                            openChatWith(f.profile.id);
                          }}
                        >
                          <button
                            type="button"
                            className="social-avatar-wrap social-avatar-profile-trigger"
                            title={`Ver perfil de ${f.profile.display_name}`}
                            aria-label={`Ver perfil de ${f.profile.display_name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              hideFriendHovercard();
                              setViewingProfileId(f.profile.id);
                            }}
                          >
                            {f.profile.avatar_url ? (
                              <img src={f.profile.avatar_url} alt="" className="social-avatar-img" />
                            ) : (
                              <div className="social-avatar-fallback">
                                {f.profile.display_name.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <span className="social-avatar-hover-overlay" aria-hidden="true">
                              <span>Ver</span>
                              <span>perfil</span>
                            </span>
                            <span
                              className={`social-status-dot ${
                                isOffline ? "offline" : (f.presence?.status ?? "online")
                              }`}
                            />
                          </button>
                          <div className="social-friend-info">
                            <div className="social-friend-name">{f.profile.display_name}</div>
                            <div
                              className={`social-friend-sub ${
                                isOffline
                                  ? ""
                                  : f.presence?.current_game
                                  ? "playing"
                                  : f.presence?.status === "away"
                                  ? "away"
                                  : "online"
                              }`}
                            >
                              {isOffline
                                ? "Desconectado"
                                : f.presence?.current_game
                                ? `Jugando ${f.presence.current_game.title}`
                                : f.presence?.status === "away"
                                ? "Ausente"
                                : "En línea"}
                            </div>
                          </div>
                          {f.unread_count > 0 && (
                            <span className="social-unread-pill">{f.unread_count}</span>
                          )}
                        </div>
                      );
                    };

                    if (!hasCustomFolders) {
                      return (
                        <>
                          {/* ONLINE GROUP */}
                          <button
                            type="button"
                            className="social-lol-group-btn"
                            onClick={() => setOnlineCollapsed((v) => !v)}
                          >
                            <span className={`social-lol-chevron ${onlineCollapsed ? "collapsed" : ""}`}>
                              <ChevronDownIcon size={12} />
                            </span>
                            <span>
                              EN LÍNEA ({onlineFriends.length}/{filteredFriends.length})
                            </span>
                          </button>

                          {!onlineCollapsed && onlineFriends.map(renderFriendRow)}

                          {/* OFFLINE GROUP */}
                          {offlineFriends.length > 0 && (
                            <>
                              <button
                                type="button"
                                className="social-lol-group-btn"
                                onClick={() => setOfflineCollapsed((v) => !v)}
                              >
                                <span className={`social-lol-chevron ${offlineCollapsed ? "collapsed" : ""}`}>
                                  <ChevronDownIcon size={12} />
                                </span>
                                <span>DESCONECTADOS ({offlineFriends.length})</span>
                              </button>

                              {!offlineCollapsed && offlineFriends.map(renderFriendRow)}
                            </>
                          )}
                        </>
                      );
                    }

                    const unassignedFriends = sortOnlineFirst(
                      filteredFriends.filter((f) => !folderState.assignments[f.profile.id]),
                    );
                    const unassignedOnline = unassignedFriends.filter((f) => f.presence !== null).length;

                    return (
                      <>
                        {/* CUSTOM FOLDERS */}
                        {folderState.folders.map((folder) => {
                          const members = sortOnlineFirst(
                            filteredFriends.filter(
                              (f) => folderState.assignments[f.profile.id] === folder.id,
                            ),
                          );
                          const membersOnline = members.filter((f) => f.presence !== null).length;
                          const isCollapsed = Boolean(folder.collapsed);
                          const isEditing = editingFolderId === folder.id;
                          const isDropTarget = dragFriendId !== null && dragOverFolderId === folder.id;

                          return (
                            <div
                              key={folder.id}
                              className={`social-folder-section${isDropTarget ? " is-drop-target" : ""}`}
                              onDragOver={(e) => {
                                if (!dragFriendId) return;
                                e.preventDefault();
                                e.dataTransfer.dropEffect = "move";
                                if (dragOverFolderId !== folder.id) {
                                  setDragOverFolderId(folder.id);
                                }
                              }}
                              onDragLeave={(e) => {
                                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                  setDragOverFolderId((curr) => (curr === folder.id ? null : curr));
                                }
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                const droppedId =
                                  dragFriendId || e.dataTransfer.getData("text/plain");
                                if (droppedId) {
                                  handleAssignFriendToFolder(droppedId, folder.id);
                                }
                                setDragFriendId(null);
                                setDragOverFolderId(null);
                              }}
                            >
                              <div className="social-folder-header">
                                {isEditing ? (
                                  <form
                                    className="social-folder-rename-form"
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      handleCommitRenameFolder();
                                    }}
                                  >
                                    <input
                                      className="social-folder-rename-input"
                                      type="text"
                                      maxLength={28}
                                      value={editingFolderName}
                                      autoFocus
                                      onChange={(e) => setEditingFolderName(e.target.value)}
                                      onBlur={handleCommitRenameFolder}
                                    />
                                  </form>
                                ) : (
                                  <button
                                    type="button"
                                    className="social-lol-group-btn"
                                    onClick={() => handleToggleFolderCollapse(folder.id)}
                                  >
                                    <span className={`social-lol-chevron ${isCollapsed ? "collapsed" : ""}`}>
                                      <ChevronDownIcon size={12} />
                                    </span>
                                    <span className="social-folder-name-label">{folder.name}</span>
                                    <span className="social-folder-count">
                                      ({membersOnline}/{members.length})
                                    </span>
                                  </button>
                                )}

                                {!isEditing && (
                                  <div className="social-folder-actions">
                                    <button
                                      type="button"
                                      className="social-folder-action-btn"
                                      title="Renombrar carpeta"
                                      aria-label={`Renombrar carpeta ${folder.name}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setEditingFolderId(folder.id);
                                        setEditingFolderName(folder.name);
                                      }}
                                    >
                                      <EditIcon size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      className="social-folder-action-btn danger"
                                      title="Eliminar carpeta (los amigos vuelven a General)"
                                      aria-label={`Eliminar carpeta ${folder.name}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteFolder(folder.id);
                                      }}
                                    >
                                      <TrashIcon size={12} />
                                    </button>
                                  </div>
                                )}
                              </div>

                              {!isCollapsed &&
                                (members.length > 0 ? (
                                  members.map(renderFriendRow)
                                ) : (
                                  <div className="social-folder-empty">
                                    Arrastrá amigos acá o clic derecho en un amigo
                                  </div>
                                ))}
                            </div>
                          );
                        })}

                        {/* GENERAL (UNASSIGNED FRIENDS) */}
                        <div
                          className={`social-folder-section${
                            dragFriendId !== null && dragOverFolderId === "__general__"
                              ? " is-drop-target"
                              : ""
                          }`}
                          onDragOver={(e) => {
                            if (!dragFriendId) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (dragOverFolderId !== "__general__") {
                              setDragOverFolderId("__general__");
                            }
                          }}
                          onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                              setDragOverFolderId((curr) =>
                                curr === "__general__" ? null : curr,
                              );
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const droppedId =
                              dragFriendId || e.dataTransfer.getData("text/plain");
                            if (droppedId) {
                              handleAssignFriendToFolder(droppedId, null);
                            }
                            setDragFriendId(null);
                            setDragOverFolderId(null);
                          }}
                        >
                          <button
                            type="button"
                            className="social-lol-group-btn"
                            onClick={() => setGeneralCollapsed((v) => !v)}
                          >
                            <span className={`social-lol-chevron ${generalCollapsed ? "collapsed" : ""}`}>
                              <ChevronDownIcon size={12} />
                            </span>
                            <span>
                              GENERAL ({unassignedOnline}/{unassignedFriends.length})
                            </span>
                          </button>

                          {!generalCollapsed && unassignedFriends.map(renderFriendRow)}
                        </div>
                      </>
                    );
                  })()}

                  {friends.length === 0 && (
                    <div className="social-empty-box">
                      <h3>Sin amigos aún</h3>
                      <p>
                        Tocá el ícono <strong>+</strong> arriba para buscar jugadores o compartí tu
                        código abajo.
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* 4. BOTTOM UTILITY BAR (LoL-style) */}
            <div className="social-lol-footer">
              <div className="social-lol-footer-left">
                <button
                  type="button"
                  className={`social-lol-footer-btn ${activeFriend ? "active" : ""}`}
                  title="Abrir último chat"
                  aria-label="Chats"
                  onClick={() => {
                    if (activeFriend) {
                      openChatWith(null);
                    } else if (openChatIds.length > 0) {
                      openChatWith(openChatIds[openChatIds.length - 1]);
                    } else if (friends.length > 0) {
                      openChatWith(friends[0].profile.id);
                    }
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                  {totalUnread > 0 && <span className="social-mini-dot" />}
                </button>
                <button
                  type="button"
                  className="social-lol-code-btn"
                  title="Copiar código de amigo"
                  onClick={handleCopyCode}
                >
                  {copiedCode ? "¡Copiado!" : profile.friend_code}
                </button>
              </div>
              <span className="social-lol-version">v{pkg.version}</span>
            </div>
          </>
        )}
      </aside>

      {/* SHARED FRIEND HOVERCARD POPOVER */}
      <div
        ref={friendPopoverRef}
        id={friendHoverId}
        role="tooltip"
        className={`social-profile-hovercard social-friend-hovercard${friendCardOpen ? " :popover-open" : ""}`}
        style={{
          position: "fixed",
          top: `${friendCardPos.top}px`,
          right: `${friendCardPos.right}px`,
          left: "auto",
          bottom: "auto",
          margin: 0,
        }}
        {...({ popover: "hint" } as Record<string, string>)}
        onPointerEnter={cancelCloseFriendHovercard}
        onPointerLeave={scheduleCloseFriendHovercard}
      >
        {hoveredFriend && (() => {
          const detail = friendDetailsMap[hoveredFriend.profile.id] ?? null;
          const isLoadingDetail = friendLoadingId === hoveredFriend.profile.id && !detail;
          const liveGame = hoveredFriend.presence?.current_game ?? null;
          const recentGame = detail?.recent_games?.[0] ?? null;
          const fallbackLibGame = detail?.library?.[0] ?? null;

          const activeOrRecentTitle = liveGame?.title || recentGame?.title || fallbackLibGame?.title || null;
          const activeOrRecentPlatform = liveGame?.platform || recentGame?.platform || fallbackLibGame?.platform || null;

          const lookupKey =
            activeOrRecentTitle && activeOrRecentPlatform
              ? buildGameKey(activeOrRecentPlatform, activeOrRecentTitle)
              : null;
          const localArt = lookupKey ? localHeroByKey.get(lookupKey) ?? null : null;
          const cloudHeroSrc = lookupKey
            ? getCloudHeroUrl(hoveredFriend.profile.id, lookupKey)
            : null;
          const fallbackHeroSrc = localArt
            ? getCoverUrl(localArt)
            : recentGame?.cover_url || fallbackLibGame?.cover_url || null;

          const friendStatusMode = hoveredFriend.presence ? hoveredFriend.presence.status : "offline";
          const friendStatusLabel =
            friendStatusMode === "online"
              ? "En línea"
              : friendStatusMode === "away"
              ? "Ausente"
              : "Desconectado";

          const emptyGameLabel = isLoadingDetail
            ? "Cargando actividad..."
            : detail && !detail.privacy.recent_visible
            ? "Actividad reciente privada"
            : "Sin partidas recientes aún";

          const friendUnlockedAchievements = detail?.achievements
            ? detail.achievements.reduce((sum, a) => sum + Math.max(0, a.unlocked || 0), 0)
            : null;

          return (
            <UserHoverCardSurface
              displayName={hoveredFriend.profile.display_name}
              subtitleTag={`@${hoveredFriend.profile.handle}`}
              avatarUrl={hoveredFriend.profile.avatar_url}
              bio={hoveredFriend.profile.bio}
              statusMode={friendStatusMode}
              statusLabel={friendStatusLabel}
              heroSrc={cloudHeroSrc}
              fallbackHeroSrc={fallbackHeroSrc}
              gameTitle={activeOrRecentTitle}
              gamePlatform={activeOrRecentPlatform}
              isPlayingNow={Boolean(liveGame)}
              playTimeSecs={recentGame?.play_time_secs ?? null}
              unlockedAchievementsCount={friendUnlockedAchievements}
              emptyGameLabel={emptyGameLabel}
              caretTopPx={friendCardPos.caretTop}
            />
          );
        })()}
      </div>

      {/* RIGHT-CLICK FRIEND CONTEXT MENU */}
      {contextMenu && (() => {
        const assignedFolderId = folderState.assignments[contextMenu.friend.profile.id] ?? null;
        return (
          <div
            className="social-context-menu"
            role="menu"
            style={{
              left: `${contextMenu.x}px`,
              top: `${contextMenu.y}px`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="social-context-header">
              {contextMenu.friend.profile.display_name}
            </div>
            <button
              type="button"
              className="social-context-item"
              role="menuitem"
              onClick={() => {
                openChatWith(contextMenu.friend.profile.id);
                setContextMenu(null);
              }}
            >
              <span>Enviar mensaje</span>
            </button>
            <button
              type="button"
              className="social-context-item"
              role="menuitem"
              onClick={() => {
                setViewingProfileId(contextMenu.friend.profile.id);
                setContextMenu(null);
              }}
            >
              <span>Ver perfil</span>
            </button>

            <div className="social-context-divider" />
            <div className="social-context-section-label">Mover a carpeta</div>

            {folderState.folders.map((folder) => {
              const isCurrent = assignedFolderId === folder.id;
              return (
                <button
                  key={folder.id}
                  type="button"
                  className={`social-context-item${isCurrent ? " is-active" : ""}`}
                  role="menuitem"
                  onClick={() => {
                    handleAssignFriendToFolder(contextMenu.friend.profile.id, folder.id);
                    setContextMenu(null);
                  }}
                >
                  <FolderIcon size={13} />
                  <span className="social-context-item-label">{folder.name}</span>
                  {isCurrent && <CheckIcon size={13} />}
                </button>
              );
            })}

            {assignedFolderId && (
              <button
                type="button"
                className="social-context-item"
                role="menuitem"
                onClick={() => {
                  handleAssignFriendToFolder(contextMenu.friend.profile.id, null);
                  setContextMenu(null);
                }}
              >
                <span className="social-context-item-label">General (sin carpeta)</span>
              </button>
            )}

            <button
              type="button"
              className="social-context-item accent"
              role="menuitem"
              onClick={() => {
                setPanelMode("roster");
                setSearchOpen(false);
                setFriendFilter("");
                setPendingAssignFriendId(contextMenu.friend.profile.id);
                setNewFolderName("");
                setFolderCreateOpen(true);
                setContextMenu(null);
              }}
            >
              <FolderPlusIcon size={13} />
              <span>Nueva carpeta...</span>
            </button>
          </div>
        );
      })()}

      {activeRemoteCoopGuest && (
        <RemoteCoopModal
          mode="guest"
          isOpen={Boolean(activeRemoteCoopGuest)}
          onClose={() => setActiveRemoteCoopGuest(null)}
          roomId={activeRemoteCoopGuest.roomId}
          gameTitle={activeRemoteCoopGuest.gameTitle}
          platform={activeRemoteCoopGuest.platform}
        />
      )}
    </>
  );
}
