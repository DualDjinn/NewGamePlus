import { useMemo } from "react";
import type { Game } from "../types";
import { useSocial } from "../context/SocialContext";
import { computeBentoStats } from "../components/bento/bentoUtils";
import BentoStatsSubView from "../components/bento/BentoStatsSubView";
import "../components/bento/BentoDashboardLayout.css";

interface StatsViewProps {
  games: Game[];
  onSelectGame: (game: Game) => void;
  onFilterPlatform: (platform: string) => void;
}

export default function StatsView({
  games,
  onSelectGame,
  onFilterPlatform,
}: StatsViewProps) {
  const social = useSocial();
  const stats = useMemo(() => computeBentoStats(games), [games]);

  return (
    <div className="bento-stats-standalone">
      <BentoStatsSubView
        stats={stats}
        games={games}
        unlockedAchievements={social.totalUnlockedAchievements}
        onSelectGame={onSelectGame}
        onFilterPlatform={onFilterPlatform}
      />
    </div>
  );
}
