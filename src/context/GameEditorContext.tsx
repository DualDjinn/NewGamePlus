import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Game } from "../types";
import { invalidateGameAsset, setCachedGameVideo } from "../lib/gameAssets";

const FixMatchModal = lazy(() => import("../components/FixMatchModal"));
const HeroPickerModal = lazy(() => import("../components/HeroPickerModal"));
const LogoPickerModal = lazy(() => import("../components/LogoPickerModal"));
const VideoPickerModal = lazy(() => import("../components/VideoPickerModal"));
const EdenRoomsModal = lazy(() => import("../components/EdenRoomsModal"));

type ActiveEditorState =
  | { kind: "fix-match" | "hero" | "logo" | "video"; game: Game }
  | { kind: "eden-rooms"; game: Game | null };

interface GameEditorContextValue {
  isEditorOpen: boolean;
  isEdenRoomsOpen: boolean;
  openFixMatch: (game: Game) => void;
  openHeroPicker: (game: Game) => void;
  openLogoPicker: (game: Game) => void;
  openVideoPicker: (game: Game) => void;
  openEdenRooms: (game?: Game | null) => void;
  closeEditor: () => void;
}

const noop = () => {};

const GameEditorContext = createContext<GameEditorContextValue>({
  isEditorOpen: false,
  isEdenRoomsOpen: false,
  openFixMatch: noop,
  openHeroPicker: noop,
  openLogoPicker: noop,
  openVideoPicker: noop,
  openEdenRooms: noop,
  closeEditor: noop,
});

interface GameEditorProviderProps {
  children: ReactNode;
  games?: Game[];
  onGameUpdated: (updated: Game) => void;
  onHeroChanged: (gameId: string, newHeroPath: string | null) => void;
  onLogoChanged: (gameId: string, newLogoPath: string | null) => void;
  onVideoChanged?: (gameId: string, newVideoPath: string | null, newLogoPath?: string | null) => void;
}

export function GameEditorProvider({
  children,
  games = [],
  onGameUpdated,
  onHeroChanged,
  onLogoChanged,
  onVideoChanged,
}: GameEditorProviderProps) {
  const [active, setActive] = useState<ActiveEditorState | null>(null);

  const openFixMatch = useCallback((game: Game) => setActive({ kind: "fix-match", game }), []);
  const openHeroPicker = useCallback((game: Game) => setActive({ kind: "hero", game }), []);
  const openLogoPicker = useCallback((game: Game) => setActive({ kind: "logo", game }), []);
  const openVideoPicker = useCallback((game: Game) => setActive({ kind: "video", game }), []);
  const openEdenRooms = useCallback(
    (game?: Game | null) => setActive({ kind: "eden-rooms", game: game ?? null }),
    []
  );
  const closeEditor = useCallback(() => setActive(null), []);

  const isEditorOpen = active !== null;
  const isEdenRoomsOpen = active?.kind === "eden-rooms";

  const value = useMemo<GameEditorContextValue>(
    () => ({
      isEditorOpen,
      isEdenRoomsOpen,
      openFixMatch,
      openHeroPicker,
      openLogoPicker,
      openVideoPicker,
      openEdenRooms,
      closeEditor,
    }),
    [
      isEditorOpen,
      isEdenRoomsOpen,
      openFixMatch,
      openHeroPicker,
      openLogoPicker,
      openVideoPicker,
      openEdenRooms,
      closeEditor,
    ]
  );

  return (
    <GameEditorContext.Provider value={value}>
      {children}
      <Suspense fallback={null}>
        {active?.kind === "fix-match" && (
          <FixMatchModal
            game={active.game}
            onClose={closeEditor}
            onMatchApplied={(updatedGame) => {
              closeEditor();
              invalidateGameAsset(updatedGame.id, "cover");
              onGameUpdated(updatedGame);
            }}
          />
        )}

        {active?.kind === "hero" && (
          <HeroPickerModal
            game={active.game}
            isOpen
            onClose={closeEditor}
            onHeroSelected={(newHeroPath) => {
              const id = active.game.id;
              closeEditor();
              invalidateGameAsset(id, "hero");
              onHeroChanged(id, newHeroPath);
            }}
          />
        )}

        {active?.kind === "logo" && (
          <LogoPickerModal
            game={active.game}
            isOpen
            onClose={closeEditor}
            onLogoSelected={(newLogoPath) => {
              const id = active.game.id;
              closeEditor();
              invalidateGameAsset(id, "logo");
              onLogoChanged(id, newLogoPath);
            }}
          />
        )}

        {active?.kind === "video" && (
          <VideoPickerModal
            game={active.game}
            isOpen
            onClose={closeEditor}
            onVideoSelected={(newVideoPath, newLogoPath) => {
              const id = active.game.id;
              closeEditor();
              setCachedGameVideo(id, newVideoPath);
              if (newLogoPath) {
                invalidateGameAsset(id, "logo");
                onLogoChanged(id, newLogoPath);
              }
              onVideoChanged?.(id, newVideoPath, newLogoPath);
              window.dispatchEvent(
                new CustomEvent("game-video-updated", {
                  detail: {
                    gameId: id,
                    videoPath: newVideoPath,
                    logoPath: newLogoPath,
                  },
                })
              );
            }}
          />
        )}

        {active?.kind === "eden-rooms" && (
          <EdenRoomsModal
            isOpen
            onClose={closeEditor}
            game={active.game}
            allGames={games}
          />
        )}
      </Suspense>
    </GameEditorContext.Provider>
  );
}

export function useGameEditor(): GameEditorContextValue {
  return useContext(GameEditorContext);
}
