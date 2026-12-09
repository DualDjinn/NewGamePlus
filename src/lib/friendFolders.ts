export interface FriendFolder {
  id: string;
  name: string;
  collapsed?: boolean;
}

export interface FriendFoldersState {
  folders: FriendFolder[];
  /** Maps friend profile.id -> folder.id */
  assignments: Record<string, string>;
}

const EMPTY_STATE: FriendFoldersState = {
  folders: [],
  assignments: {},
};

function storageKey(userId: string): string {
  return `newgameplus_social_folders_${userId}`;
}

export function loadFriendFolders(userId: string | null | undefined): FriendFoldersState {
  if (!userId || typeof localStorage === "undefined") return EMPTY_STATE;
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as Partial<FriendFoldersState>;
    const folders = Array.isArray(parsed.folders)
      ? parsed.folders.filter(
          (f): f is FriendFolder =>
            Boolean(f) &&
            typeof f.id === "string" &&
            typeof f.name === "string" &&
            f.name.trim().length > 0,
        )
      : [];
    const validIds = new Set(folders.map((f) => f.id));
    const assignments: Record<string, string> = {};
    if (parsed.assignments && typeof parsed.assignments === "object") {
      for (const [friendId, folderId] of Object.entries(parsed.assignments)) {
        if (typeof folderId === "string" && validIds.has(folderId)) {
          assignments[friendId] = folderId;
        }
      }
    }
    return { folders, assignments };
  } catch {
    return EMPTY_STATE;
  }
}

export function saveFriendFolders(
  userId: string | null | undefined,
  state: FriendFoldersState,
): void {
  if (!userId || typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(state));
  } catch {
    // ignore quota/storage errors
  }
}

export function createFolderId(): string {
  return `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
