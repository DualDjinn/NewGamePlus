export type VisibilityScope = "friends" | "nobody";
export type StatusMode = "online" | "away" | "invisible";
export type FriendshipStatus = "pending" | "accepted" | "blocked";
export type DirectMessageType = "text" | "game_share" | "netplay_invite";

export interface PrivacySettings {
  vis_online_status: VisibilityScope;
  vis_current_game: VisibilityScope;
  vis_library: VisibilityScope;
  vis_recent_games: VisibilityScope;
  vis_achievements: VisibilityScope;
  allow_friend_requests: boolean;
}

export interface CloudProfile extends PrivacySettings {
  id: string;
  handle: string;
  friend_code: string;
  display_name: string;
  avatar_url: string | null;
  bio: string;
  status_mode: StatusMode;
  created_at?: string;
  updated_at?: string;
}

export interface PublicProfileSummary {
  id: string;
  handle: string;
  friend_code: string;
  display_name: string;
  avatar_url: string | null;
  bio: string;
  created_at?: string;
}

export interface FriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: string;
  updated_at: string;
}

export interface LiveGamePresence {
  title: string;
  platform: string;
  started_at: string;
}

export interface LivePresenceState {
  user_id: string;
  status: "online" | "away";
  current_game: LiveGamePresence | null;
  updated_at: string;
}

export interface FriendEntry {
  friendship_id: string;
  profile: PublicProfileSummary;
  presence: LivePresenceState | null;
  unread_count: number;
  last_message_at: string | null;
}

export interface FriendRequestEntry {
  friendship_id: string;
  direction: "incoming" | "outgoing";
  profile: PublicProfileSummary;
  created_at: string;
}

export interface GameSharePayload {
  game_key?: string;
  title: string;
  platform: string;
  cover_url?: string | null;
}

export interface NetplayInvitePayload {
  game_title: string;
  platform: string;
  mode?: "retroarch" | "remote_coop" | "eden_room";
  core_name?: string;
  rom_crc32?: string;
  host_address?: string;
  port?: number;
  room_code?: string;
  room_name?: string;
  has_password?: boolean;
}

export interface DirectMessage {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  message_type: DirectMessageType;
  payload: GameSharePayload | NetplayInvitePayload | Record<string, unknown> | null;
  read_at: string | null;
  created_at: string;
}

export interface SyncedLibraryGame {
  game_key: string;
  title: string;
  platform: string;
  cover_url: string | null;
  is_favorite: boolean;
  play_time_secs: number | null;
  last_played_at: string | null;
}

export interface SyncedAchievementSummary {
  ra_game_id: number;
  game_title: string;
  console_name: string;
  icon_url: string | null;
  total: number;
  unlocked: number;
  unlocked_hc: number;
  completion_pct: number;
  total_points: number;
}

export interface FriendProfileDetail {
  profile: PublicProfileSummary;
  is_friend: boolean;
  privacy: {
    library_visible: boolean;
    recent_visible: boolean;
    achievements_visible: boolean;
  };
  library: SyncedLibraryGame[] | null;
  recent_games: SyncedLibraryGame[] | null;
  achievements: SyncedAchievementSummary[] | null;
}

export interface SocialToastItem {
  id: string;
  kind: "message" | "friend_request";
  sender_id: string;
  sender_name: string;
  sender_avatar: string | null;
  preview: string;
}
