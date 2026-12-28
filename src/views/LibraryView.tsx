import { memo, useCallback } from "react";
import type { Game } from "../types";
import { launchGame, toggleFavorite } from "../lib/tauri";
import BentoLibrarySubView, {
  type BentoLibraryFilter,
} from "../components/bento/BentoLibrarySubView";
import "../components/bento/BentoDashboardLayout.css";

interface LibraryViewProps {
  games: Game[];
  initialFilter?: BentoLibraryFilter;
  initialPlatform?: string;
  searchQuery?: string;
  onSelectGame: (game: Game) => void;
  onFavoriteChanged: (gameId: string, isFav: boolean) => void;
}

function LibraryView({
  games,
  initialFilter = "all",
  initialPlatform = "all",
  searchQuery = "",
  onSelectGame,
  onFavoriteChanged,
}: LibraryViewProps) {
  const handlePlay = useCallback(async (game: Game) => {
    try {
      await launchGame(game.rom_path);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      window.dispatchEvent(
        new CustomEvent("app-error", { detail: `Error al lanzar el juego: ${msg}` })
      );
    }
  }, []);

  const handleToggleFavorite = useCallback(
    async (game: Game) => {
      try {
        const nextFav = await toggleFavorite(game.id);
        onFavoriteChanged(game.id, nextFav);
      } catch {
        // ignore toggle errors
      }
    },
    [onFavoriteChanged]
  );

  return (
    <div className="bento-library-standalone">
      <BentoLibrarySubView
        key={`${initialFilter}-${initialPlatform}`}
        games={games}
        initialFilter={initialFilter}
        initialPlatform={initialPlatform}
        searchQuery={searchQuery}
        onSelect={onSelectGame}
        onPlay={handlePlay}
        onToggleFavorite={handleToggleFavorite}
      />
    </div>
  );
}

export default memo(LibraryView);
