import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { invoke } from "@tauri-apps/api/core";
import type { Game, GameAchievementProgress } from "../types";
import type {
  CloudProfile,
  DirectMessage,
  DirectMessageType,
  FriendEntry,
  FriendProfileDetail,
  FriendRequestEntry,
  FriendshipRow,
  GameSharePayload,
  LiveGamePresence,
  LivePresenceState,
  NetplayInvitePayload,
  PrivacySettings,
  PublicProfileSummary,
  SocialToastItem,
} from "../types/social";
import { isSocialConfigured, supabase } from "../lib/supabase";
import { parseLastPlayedMs, syncAchievementsToCloud, syncLibraryToCloud } from "../lib/socialSync";
import { buildPresencePayload, useLocalGamePresence } from "../hooks/useSocialPresence";

export interface SocialContextValue {
  configured: boolean;
  loadingAuth: boolean;
  profile: CloudProfile | null;
  friends: FriendEntry[];
  friendRequests: FriendRequestEntry[];
  messagesByFriend: Record<string, DirectMessage[]>;
  totalUnread: number;
  onlineFriendsCount: number;
  lastPlayedGame: Game | null;
  activeGame: { title: string; platform: string; started_at: string } | null;
  totalUnlockedAchievements: number;
  localGames: Game[];
  toasts: SocialToastItem[];
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  activeChatFriendId: string | null;
  openChatWith: (friendId: string | null) => void;
  viewingProfileId: string | null;
  setViewingProfileId: (id: string | null) => void;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  privacyModalOpen: boolean;
  setPrivacyModalOpen: (open: boolean) => void;
  selectedGameForShare: Game | null;
  setSelectedGameForShare: (game: Game | null) => void;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signInWithGoogle: () => Promise<{ error: string | null }>;
  signUp: (
    email: string,
    password: string,
    handle: string,
    displayName: string,
  ) => Promise<{ error: string | null; needsEmailConfirmation?: boolean }>;
  signOut: () => Promise<void>;
  updateProfile: (patch: Partial<Pick<CloudProfile, "display_name" | "bio" | "status_mode">>) => Promise<string | null>;
  updatePrivacy: (patch: Partial<PrivacySettings>) => Promise<string | null>;
  uploadAvatar: (file: File) => Promise<string | null>;
  searchUsers: (query: string) => Promise<PublicProfileSummary[]>;
  sendFriendRequest: (targetUserId: string) => Promise<string | null>;
  acceptFriendRequest: (friendshipId: string) => Promise<string | null>;
  removeFriendship: (friendshipId: string) => Promise<string | null>;
  blockUser: (targetUserId: string, existingFriendshipId?: string) => Promise<string | null>;
  loadConversation: (friendId: string) => Promise<void>;
  sendMessage: (
    friendId: string,
    body: string,
    type?: DirectMessageType,
    payload?: GameSharePayload | NetplayInvitePayload | null,
  ) => Promise<string | null>;
  markConversationRead: (friendId: string) => Promise<void>;
  fetchFriendProfile: (userId: string) => Promise<{ data: FriendProfileDetail | null; error: string | null }>;
  dismissToast: (toastId: string) => void;
  triggerLibrarySync: () => Promise<void>;
}

const SocialContext = createContext<SocialContextValue | null>(null);

export function SocialProvider({
  games,
  children,
}: {
  games: Game[];
  children: ReactNode;
}) {
  const [loadingAuth, setLoadingAuth] = useState(isSocialConfigured);
  const [profile, setProfile] = useState<CloudProfile | null>(null);
  const [friendships, setFriendships] = useState<FriendshipRow[]>([]);
  const [profilesById, setProfilesById] = useState<Record<string, PublicProfileSummary>>({});
  const [presenceMap, setPresenceMap] = useState<Record<string, LivePresenceState>>({});
  const [messagesByFriend, setMessagesByFriend] = useState<Record<string, DirectMessage[]>>({});
  const [unreadByFriend, setUnreadByFriend] = useState<Record<string, number>>({});
  const [lastMsgAtByFriend, setLastMsgAtByFriend] = useState<Record<string, string>>({});
  const [toasts, setToasts] = useState<SocialToastItem[]>([]);
  const [totalUnlockedAchievements, setTotalUnlockedAchievements] = useState(0);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeChatFriendId, setActiveChatFriendId] = useState<string | null>(null);
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [selectedGameForShare, setSelectedGameForShare] = useState<Game | null>(null);

  const presenceChannelRef = useRef<RealtimeChannel | null>(null);
  const drawerOpenRef = useRef(drawerOpen);
  const activeChatRef = useRef(activeChatFriendId);
  const profilesByIdRef = useRef(profilesById);
  const gamesRef = useRef(games);
  const profileRef = useRef(profile);
  const activeGameRef = useRef<LiveGamePresence | null>(null);
  const isIdleRef = useRef(false);

  drawerOpenRef.current = drawerOpen;
  activeChatRef.current = activeChatFriendId;
  profilesByIdRef.current = profilesById;
  gamesRef.current = games;
  profileRef.current = profile;

  const trackCurrentPresence = useCallback((overrideGame?: LiveGamePresence | null) => {
    const channel = presenceChannelRef.current;
    const currentProfile = profileRef.current;
    if (!channel || !currentProfile) return;
    const gameToTrack = overrideGame !== undefined ? overrideGame : activeGameRef.current;
    const payload = buildPresencePayload(currentProfile, gameToTrack, isIdleRef.current);
    if (payload) {
      void channel.track(payload);
    } else {
      void channel.untrack();
    }
  }, []);

  const { activeGame, isIdle } = useLocalGamePresence({
    gamesRef,
    onActiveGameChange: (nextGame) => {
      activeGameRef.current = nextGame;
      trackCurrentPresence(nextGame);
    },
  });

  activeGameRef.current = activeGame;
  isIdleRef.current = isIdle;

  const pushToast = useCallback((toast: Omit<SocialToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const dismissToast = useCallback((toastId: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== toastId));
  }, []);

  const fetchOwnProfile = useCallback(async (userId: string) => {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .single();
    if (error || !data) return null;
    return data as CloudProfile;
  }, []);

  const refreshSocialGraph = useCallback(async (userId: string) => {
    if (!supabase) return;

    const { data: fsData } = await supabase
      .from("friendships")
      .select("*")
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);

    const rows = (fsData ?? []) as FriendshipRow[];
    setFriendships(rows);

    const otherIds = Array.from(
      new Set(
        rows
          .map((r) => (r.requester_id === userId ? r.addressee_id : r.requester_id))
          .filter(Boolean),
      ),
    );

    if (otherIds.length > 0) {
      const { data: profData } = await supabase
        .from("profiles")
        .select("id, handle, friend_code, display_name, avatar_url, bio, created_at")
        .in("id", otherIds);

      if (profData) {
        const map: Record<string, PublicProfileSummary> = {};
        for (const p of profData as PublicProfileSummary[]) {
          map[p.id] = p;
        }
        setProfilesById(map);
      }
    } else {
      setProfilesById({});
    }

    // Fetch unread counts
    const { data: unreadRows } = await supabase
      .from("direct_messages")
      .select("sender_id")
      .eq("recipient_id", userId)
      .is("read_at", null);

    const counts: Record<string, number> = {};
    for (const row of unreadRows ?? []) {
      counts[row.sender_id] = (counts[row.sender_id] ?? 0) + 1;
    }
    setUnreadByFriend(counts);
  }, []);

  // Auth lifecycle
  useEffect(() => {
    const client = supabase;
    if (!client) {
      setLoadingAuth(false);
      return;
    }
    let mounted = true;

    const loadSession = async () => {
      try {
        const { data } = await client.auth.getSession();
        const uid = data.session?.user?.id;
        if (uid && mounted) {
          const prof = await fetchOwnProfile(uid);
          if (mounted) {
            setProfile(prof);
            if (prof) {
              await refreshSocialGraph(uid);
            }
          }
        }
      } finally {
        if (mounted) setLoadingAuth(false);
      }
    };

    void loadSession();

    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      const uid = session?.user?.id;
      if (!uid) {
        setProfile(null);
        setFriendships([]);
        setProfilesById({});
        setPresenceMap({});
        setMessagesByFriend({});
        setUnreadByFriend({});
        return;
      }
      void (async () => {
        const prof = await fetchOwnProfile(uid);
        if (mounted) {
          setProfile(prof);
          if (prof) await refreshSocialGraph(uid);
        }
      })();
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [fetchOwnProfile, refreshSocialGraph]);

  const refreshUnlockedAchievementsCount = useCallback(async (userId?: string) => {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      try {
        const cached = await invoke<GameAchievementProgress[]>("get_cached_achievements_summary");
        if (Array.isArray(cached)) {
          const sum = cached.reduce((acc, item) => acc + Math.max(0, item.unlocked || 0), 0);
          setTotalUnlockedAchievements(sum);
          return;
        }
      } catch {
        // Fallback to cloud summary below
      }
    }
    if (supabase && userId) {
      const { data } = await supabase
        .from("user_game_achievements")
        .select("unlocked")
        .eq("user_id", userId);
      if (data) {
        const sum = data.reduce((acc, row) => acc + Math.max(0, Number(row.unlocked) || 0), 0);
        setTotalUnlockedAchievements(sum);
      }
    }
  }, []);

  // Background library + achievements sync when logged in and games change
  const triggerLibrarySync = useCallback(async () => {
    if (!profile) return;
    await Promise.all([
      syncLibraryToCloud(profile.id, gamesRef.current),
      syncAchievementsToCloud(profile.id),
      refreshUnlockedAchievementsCount(profile.id),
    ]);
  }, [profile, refreshUnlockedAchievementsCount]);

  useEffect(() => {
    void refreshUnlockedAchievementsCount(profile?.id);
  }, [profile?.id, refreshUnlockedAchievementsCount]);

  useEffect(() => {
    if (!profile || games.length === 0) return;
    const timer = setTimeout(() => {
      void triggerLibrarySync();
    }, 1800);
    return () => clearTimeout(timer);
  }, [profile, games.length, triggerLibrarySync]);

  // Re-sync after a game exits (updates play_time_secs, last_played, and RA progress)
  const prevActiveGameRef = useRef(activeGame);
  useEffect(() => {
    if (prevActiveGameRef.current && !activeGame && profile) {
      const timer = setTimeout(() => {
        void triggerLibrarySync();
      }, 3000);
      return () => clearTimeout(timer);
    }
    prevActiveGameRef.current = activeGame;
  }, [activeGame, profile, triggerLibrarySync]);

  // Realtime: DMs + Friendships
  useEffect(() => {
    const client = supabase;
    if (!client || !profile) return;
    const userId = profile.id;

    const dbChannel = client
      .channel(`social-db-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "direct_messages",
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          const msg = payload.new as DirectMessage;
          const friendId = msg.sender_id;

          setMessagesByFriend((prev) => {
            const existing = prev[friendId] ?? [];
            if (existing.some((m) => m.id === msg.id)) return prev;
            return { ...prev, [friendId]: [...existing, msg] };
          });
          setLastMsgAtByFriend((prev) => ({ ...prev, [friendId]: msg.created_at }));

          const viewingThisChat = drawerOpenRef.current && activeChatRef.current === friendId;
          if (viewingThisChat) {
            void supabase
              ?.from("direct_messages")
              .update({ read_at: new Date().toISOString() })
              .eq("id", msg.id);
          } else {
            setUnreadByFriend((prev) => ({
              ...prev,
              [friendId]: (prev[friendId] ?? 0) + 1,
            }));
            const sender = profilesByIdRef.current[friendId];
            pushToast({
              kind: "message",
              sender_id: friendId,
              sender_name: sender?.display_name ?? "Amigo",
              sender_avatar: sender?.avatar_url ?? null,
              preview: msg.body,
            });
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friendships",
          filter: `addressee_id=eq.${userId}`,
        },
        (payload) => {
          void refreshSocialGraph(userId);
          if (payload.eventType === "INSERT" && (payload.new as FriendshipRow).status === "pending") {
            const reqId = (payload.new as FriendshipRow).requester_id;
            void supabase
              ?.from("profiles")
              .select("display_name, avatar_url")
              .eq("id", reqId)
              .single()
              .then(({ data }) => {
                pushToast({
                  kind: "friend_request",
                  sender_id: reqId,
                  sender_name: data?.display_name ?? "Nuevo jugador",
                  sender_avatar: data?.avatar_url ?? null,
                  preview: "Te envió una solicitud de amistad",
                });
              });
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friendships",
          filter: `requester_id=eq.${userId}`,
        },
        () => {
          void refreshSocialGraph(userId);
        },
      )
      .subscribe();

    return () => {
      void client.removeChannel(dbChannel);
    };
  }, [profile, pushToast, refreshSocialGraph]);

  // Realtime: Global Presence channel (online / away / playing X)
  useEffect(() => {
    const client = supabase;
    if (!client || !profile) return;

    const channel = client.channel("newgameplus-presence", {
      config: { presence: { key: profile.id } },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<LivePresenceState>();
        const next: Record<string, LivePresenceState> = {};
        for (const [uid, metas] of Object.entries(state)) {
          if (metas && metas.length > 0) {
            next[uid] = metas[metas.length - 1];
          }
        }
        setPresenceMap(next);
      })
      .on("broadcast", { event: "profile-updated" }, ({ payload }) => {
        const p = payload as Partial<PublicProfileSummary> | undefined;
        if (!p?.id) return;
        setProfilesById((prev) => {
          const existing = prev[p.id!];
          if (!existing) return prev;
          return {
            ...prev,
            [p.id!]: {
              ...existing,
              display_name: p.display_name ?? existing.display_name,
              avatar_url: p.avatar_url !== undefined ? p.avatar_url : existing.avatar_url,
              bio: p.bio !== undefined ? p.bio : existing.bio,
            },
          };
        });
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          const currentProfile = profileRef.current;
          const payload = buildPresencePayload(
            currentProfile,
            activeGameRef.current,
            isIdleRef.current,
          );
          if (payload) {
            void channel.track(payload);
          } else {
            void channel.untrack();
          }
        }
      });

    presenceChannelRef.current = channel;
    return () => {
      presenceChannelRef.current = null;
      void client.removeChannel(channel);
    };
  }, [profile?.id]);

  // Update tracked presence whenever status, privacy, active game, or idle state changes
  useEffect(() => {
    const channel = presenceChannelRef.current;
    if (!channel || !profile) return;
    const payload = buildPresencePayload(profile, activeGame, isIdle);
    if (payload) {
      void channel.track(payload);
    } else {
      void channel.untrack();
    }
  }, [
    profile?.status_mode,
    profile?.vis_online_status,
    profile?.vis_current_game,
    activeGame,
    isIdle,
  ]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return { error: "Supabase no está configurado." };
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return { error: error ? error.message : null };
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<{ error: string | null }> => {
    if (!supabase) return { error: "Supabase no está configurado." };
    const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

    if (!inTauri) {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });
      return { error: error ? error.message : null };
    }

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: "http://127.0.0.1:43821/auth/callback",
        skipBrowserRedirect: true,
      },
    });
    if (error || !data?.url) {
      return { error: error?.message ?? "No se pudo iniciar Google Auth." };
    }

    try {
      const code = await invoke<string>("oauth_listen_and_open", { authUrl: data.url });
      const { data: sessionData, error: exErr } = await supabase.auth.exchangeCodeForSession(code);
      if (exErr) return { error: exErr.message };

      // Sync Google avatar/name on first login if profile doesn't have an avatar yet
      const user = sessionData.session?.user;
      if (user) {
        const meta = user.user_metadata ?? {};
        const googleAvatar = (meta.avatar_url || meta.picture) as string | undefined;
        const googleName = (meta.full_name || meta.name) as string | undefined;
        if (googleAvatar || googleName) {
          const current = await fetchOwnProfile(user.id);
          if (current && !current.avatar_url && googleAvatar) {
            await supabase
              .from("profiles")
              .update({
                avatar_url: googleAvatar,
                ...(googleName && current.display_name === current.handle
                  ? { display_name: googleName.slice(0, 40) }
                  : {}),
              })
              .eq("id", user.id);
          }
        }
      }
      return { error: null };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [fetchOwnProfile]);

  const signUp = useCallback(
    async (email: string, password: string, handle: string, displayName: string) => {
      if (!supabase) return { error: "Supabase no está configurado." };
      const cleanHandle = handle.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
      if (cleanHandle.length < 3) {
        return { error: "El @usuario debe tener al menos 3 caracteres (letras, números o _)." };
      }
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            handle: cleanHandle,
            display_name: displayName.trim() || cleanHandle,
          },
        },
      });
      if (error) return { error: error.message };
      const needsEmailConfirmation = !data.session;
      return { error: null, needsEmailConfirmation };
    },
    [],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    if (presenceChannelRef.current) {
      await presenceChannelRef.current.untrack();
    }
    await supabase.auth.signOut();
    setDrawerOpen(false);
    setActiveChatFriendId(null);
    setViewingProfileId(null);
  }, []);

  // Refresh friends' profiles (avatars, display names, bios) whenever the drawer opens
  useEffect(() => {
    if (drawerOpen && profile?.id) {
      void refreshSocialGraph(profile.id);
    }
  }, [drawerOpen, profile?.id, refreshSocialGraph]);

  const broadcastProfileUpdate = useCallback((updated: CloudProfile) => {
    const channel = presenceChannelRef.current;
    if (!channel) return;
    void channel.send({
      type: "broadcast",
      event: "profile-updated",
      payload: {
        id: updated.id,
        display_name: updated.display_name,
        avatar_url: updated.avatar_url,
        bio: updated.bio,
      },
    });
  }, []);

  const updateProfile = useCallback(
    async (patch: Partial<Pick<CloudProfile, "display_name" | "bio" | "status_mode">>) => {
      if (!supabase || !profile) return "No autenticado";
      const { data, error } = await supabase
        .from("profiles")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", profile.id)
        .select("*")
        .single();
      if (error) return error.message;
      const updated = data as CloudProfile;
      setProfile(updated);
      broadcastProfileUpdate(updated);
      return null;
    },
    [profile, broadcastProfileUpdate],
  );

  const updatePrivacy = useCallback(
    async (patch: Partial<PrivacySettings>) => {
      if (!supabase || !profile) return "No autenticado";
      const { data, error } = await supabase
        .from("profiles")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", profile.id)
        .select("*")
        .single();
      if (error) return error.message;
      const updated = data as CloudProfile;
      setProfile(updated);
      broadcastProfileUpdate(updated);
      return null;
    },
    [profile, broadcastProfileUpdate],
  );

  const uploadAvatar = useCallback(
    async (file: File) => {
      if (!supabase || !profile) return "No autenticado";
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const storagePath = `${profile.id}/avatar.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("avatars")
        .upload(storagePath, file, { upsert: true });
      if (upErr) return upErr.message;

      const { data: pub } = supabase.storage.from("avatars").getPublicUrl(storagePath);
      const avatarUrl = `${pub.publicUrl}?t=${Date.now()}`;
      const { data, error } = await supabase
        .from("profiles")
        .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() })
        .eq("id", profile.id)
        .select("*")
        .single();
      if (error) return error.message;
      const updated = data as CloudProfile;
      setProfile(updated);
      broadcastProfileUpdate(updated);
      return null;
    },
    [profile, broadcastProfileUpdate],
  );

  const searchUsers = useCallback(
    async (query: string): Promise<PublicProfileSummary[]> => {
      if (!supabase || !profile) return [];
      const q = query.trim().replace(/^@/, "");
      if (q.length < 2) return [];
      const { data } = await supabase
        .from("profiles")
        .select("id, handle, friend_code, display_name, avatar_url, bio")
        .neq("id", profile.id)
        .or(`handle.ilike.%${q}%,friend_code.ilike.%${q}%,display_name.ilike.%${q}%`)
        .limit(12);
      return (data ?? []) as PublicProfileSummary[];
    },
    [profile],
  );

  const sendFriendRequest = useCallback(
    async (targetUserId: string) => {
      if (!supabase || !profile) return "No autenticado";
      const { error } = await supabase.from("friendships").insert({
        requester_id: profile.id,
        addressee_id: targetUserId,
        status: "pending",
      });
      if (error) {
        if (error.code === "23505") return "Ya existe una solicitud o amistad con este usuario.";
        return error.message;
      }
      await refreshSocialGraph(profile.id);
      return null;
    },
    [profile, refreshSocialGraph],
  );

  const acceptFriendRequest = useCallback(
    async (friendshipId: string) => {
      if (!supabase || !profile) return "No autenticado";
      const { error } = await supabase
        .from("friendships")
        .update({ status: "accepted", updated_at: new Date().toISOString() })
        .eq("id", friendshipId);
      if (error) return error.message;
      await refreshSocialGraph(profile.id);
      return null;
    },
    [profile, refreshSocialGraph],
  );

  const removeFriendship = useCallback(
    async (friendshipId: string) => {
      if (!supabase || !profile) return "No autenticado";
      const { error } = await supabase.from("friendships").delete().eq("id", friendshipId);
      if (error) return error.message;
      await refreshSocialGraph(profile.id);
      return null;
    },
    [profile, refreshSocialGraph],
  );

  const blockUser = useCallback(
    async (targetUserId: string, existingFriendshipId?: string) => {
      if (!supabase || !profile) return "No autenticado";
      if (existingFriendshipId) {
        await supabase.from("friendships").delete().eq("id", existingFriendshipId);
      }
      const { error } = await supabase.from("friendships").insert({
        requester_id: profile.id,
        addressee_id: targetUserId,
        status: "blocked",
      });
      if (error) return error.message;
      if (activeChatFriendId === targetUserId) setActiveChatFriendId(null);
      if (viewingProfileId === targetUserId) setViewingProfileId(null);
      await refreshSocialGraph(profile.id);
      return null;
    },
    [profile, activeChatFriendId, viewingProfileId, refreshSocialGraph],
  );

  const markConversationRead = useCallback(
    async (friendId: string) => {
      if (!supabase || !profile) return;
      setUnreadByFriend((prev) => ({ ...prev, [friendId]: 0 }));
      await supabase
        .from("direct_messages")
        .update({ read_at: new Date().toISOString() })
        .eq("sender_id", friendId)
        .eq("recipient_id", profile.id)
        .is("read_at", null);
    },
    [profile],
  );

  const loadConversation = useCallback(
    async (friendId: string) => {
      if (!supabase || !profile) return;
      const uid = profile.id;
      const { data } = await supabase
        .from("direct_messages")
        .select("*")
        .or(
          `and(sender_id.eq.${uid},recipient_id.eq.${friendId}),and(sender_id.eq.${friendId},recipient_id.eq.${uid})`,
        )
        .order("created_at", { ascending: true })
        .limit(100);

      if (data) {
        setMessagesByFriend((prev) => ({ ...prev, [friendId]: data as DirectMessage[] }));
      }
      await markConversationRead(friendId);
    },
    [profile, markConversationRead],
  );

  const openChatWith = useCallback(
    (friendId: string | null) => {
      setActiveChatFriendId(friendId);
      if (friendId) {
        setDrawerOpen(true);
        void loadConversation(friendId);
      }
    },
    [loadConversation],
  );

  const sendMessage = useCallback(
    async (
      friendId: string,
      body: string,
      type: DirectMessageType = "text",
      payload: GameSharePayload | NetplayInvitePayload | null = null,
    ) => {
      if (!supabase || !profile) return "No autenticado";
      const trimmed = body.trim();
      if (!trimmed) return null;

      const { data, error } = await supabase
        .from("direct_messages")
        .insert({
          sender_id: profile.id,
          recipient_id: friendId,
          body: trimmed,
          message_type: type,
          payload,
        })
        .select("*")
        .single();

      if (error) return error.message;
      const inserted = data as DirectMessage;
      setMessagesByFriend((prev) => {
        const existing = prev[friendId] ?? [];
        if (existing.some((m) => m.id === inserted.id)) return prev;
        return { ...prev, [friendId]: [...existing, inserted] };
      });
      setLastMsgAtByFriend((prev) => ({ ...prev, [friendId]: inserted.created_at }));
      return null;
    },
    [profile],
  );

  const fetchFriendProfile = useCallback(
    async (userId: string): Promise<{ data: FriendProfileDetail | null; error: string | null }> => {
      if (!supabase || !profile) return { data: null, error: "No autenticado" };
      const { data, error } = await supabase.rpc("get_friend_profile", {
        target_user_id: userId,
      });
      if (error) return { data: null, error: error.message };
      return { data: data as FriendProfileDetail, error: null };
    },
    [profile],
  );

  const friends = useMemo<FriendEntry[]>(() => {
    if (!profile) return [];
    const uid = profile.id;
    const list: FriendEntry[] = [];
    for (const fs of friendships) {
      if (fs.status !== "accepted") continue;
      const otherId = fs.requester_id === uid ? fs.addressee_id : fs.requester_id;
      const otherProf = profilesById[otherId];
      if (!otherProf) continue;
      list.push({
        friendship_id: fs.id,
        profile: otherProf,
        presence: presenceMap[otherId] ?? null,
        unread_count: unreadByFriend[otherId] ?? 0,
        last_message_at: lastMsgAtByFriend[otherId] ?? null,
      });
    }
    list.sort((a, b) => {
      const aOnline = a.presence ? (a.presence.current_game ? 3 : a.presence.status === "online" ? 2 : 1) : 0;
      const bOnline = b.presence ? (b.presence.current_game ? 3 : b.presence.status === "online" ? 2 : 1) : 0;
      if (aOnline !== bOnline) return bOnline - aOnline;
      if (a.unread_count !== b.unread_count) return b.unread_count - a.unread_count;
      return a.profile.display_name.localeCompare(b.profile.display_name);
    });
    return list;
  }, [profile, friendships, profilesById, presenceMap, unreadByFriend, lastMsgAtByFriend]);

  const friendRequests = useMemo<FriendRequestEntry[]>(() => {
    if (!profile) return [];
    const uid = profile.id;
    const reqs: FriendRequestEntry[] = [];
    for (const fs of friendships) {
      if (fs.status !== "pending") continue;
      const direction = fs.addressee_id === uid ? "incoming" : "outgoing";
      const otherId = direction === "incoming" ? fs.requester_id : fs.addressee_id;
      const otherProf = profilesById[otherId];
      if (!otherProf) continue;
      reqs.push({
        friendship_id: fs.id,
        direction,
        profile: otherProf,
        created_at: fs.created_at,
      });
    }
    return reqs;
  }, [profile, friendships, profilesById]);

  const totalUnread = useMemo(() => {
    const unreadMsgs = Object.values(unreadByFriend).reduce((sum, n) => sum + n, 0);
    const incomingReqs = friendRequests.filter((r) => r.direction === "incoming").length;
    return unreadMsgs + incomingReqs;
  }, [unreadByFriend, friendRequests]);

  const onlineFriendsCount = useMemo(
    () => friends.filter((f) => f.presence !== null).length,
    [friends],
  );

  const lastPlayedGame = useMemo<Game | null>(() => {
    if (games.length === 0) return null;
    if (activeGame) {
      const activeTitle = activeGame.title.toLowerCase();
      const matched = games.find(
        (g) => (g.display_name || g.name).toLowerCase() === activeTitle,
      );
      if (matched) return matched;
    }

    let latestGame: Game | null = null;
    let latestTs = -1;
    for (const g of games) {
      const ts = parseLastPlayedMs(g.last_played);
      if (ts !== null && ts > latestTs) {
        latestTs = ts;
        latestGame = g;
      }
    }
    if (latestGame) return latestGame;

    return games.find((g) => Boolean(g.hero_path)) ?? games[0] ?? null;
  }, [games, activeGame]);

  const value: SocialContextValue = {
    configured: isSocialConfigured,
    loadingAuth,
    profile,
    friends,
    friendRequests,
    messagesByFriend,
    totalUnread,
    onlineFriendsCount,
    lastPlayedGame,
    activeGame,
    totalUnlockedAchievements,
    localGames: games,
    toasts,
    drawerOpen,
    setDrawerOpen,
    activeChatFriendId,
    openChatWith,
    viewingProfileId,
    setViewingProfileId,
    authModalOpen,
    setAuthModalOpen,
    privacyModalOpen,
    setPrivacyModalOpen,
    selectedGameForShare,
    setSelectedGameForShare,
    signIn,
    signInWithGoogle,
    signUp,
    signOut,
    updateProfile,
    updatePrivacy,
    uploadAvatar,
    searchUsers,
    sendFriendRequest,
    acceptFriendRequest,
    removeFriendship,
    blockUser,
    loadConversation,
    sendMessage,
    markConversationRead,
    fetchFriendProfile,
    dismissToast,
    triggerLibrarySync,
  };

  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}

export function useSocial(): SocialContextValue {
  const ctx = useContext(SocialContext);
  if (!ctx) {
    throw new Error("useSocial must be used inside a SocialProvider");
  }
  return ctx;
}
