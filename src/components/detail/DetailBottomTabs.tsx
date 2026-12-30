import type { GameAchievementProgress } from "../../types";
import type { SaveSlot } from "../../lib/tauri";
import AchievementList from "../AchievementList";
import DetailSummaryReviews from "../DetailSummaryReviews";
import SlotList from "../SlotList";
import { SaveIcon, TrophyIcon } from "../icons";

interface DetailBottomTabsProps {
  gameId: string;
  bottomTab: "about" | "saves" | "achievements";
  setBottomTab: (tab: "about" | "saves" | "achievements") => void;
  hasRACredentials: boolean;
  saveSlots: SaveSlot[];
  onLoadSlot: (file: string) => void;
  onDeleteSlot: (file: string) => void;
  achievements: GameAchievementProgress | null;
  achievementsLoading: boolean;
  onRefreshAchievements: () => void;
}

export default function DetailBottomTabs({
  gameId,
  bottomTab,
  setBottomTab,
  hasRACredentials,
  saveSlots,
  onLoadSlot,
  onDeleteSlot,
  achievements,
  achievementsLoading,
  onRefreshAchievements,
}: DetailBottomTabsProps) {
  return (
    <div className="modal-row-achievements">
      <div className="modal-row-tabs" role="tablist" aria-label="Detalles del juego">
        <button
          type="button"
          role="tab"
          aria-selected={bottomTab === "about"}
          className={`modal-row-tab-btn ${bottomTab === "about" ? "active" : ""}`}
          onClick={() => setBottomTab("about")}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="16" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12.01" y2="8" />
          </svg>
          <span>Acerca de</span>
        </button>

        {hasRACredentials && (
          <button
            type="button"
            role="tab"
            aria-selected={bottomTab === "achievements"}
            className={`modal-row-tab-btn ${bottomTab === "achievements" ? "active" : ""}`}
            onClick={() => setBottomTab("achievements")}
          >
            <TrophyIcon size={14} />
            <span>
              RetroAchievements
              {achievements && achievements.total > 0
                ? ` (${achievements.unlocked}/${achievements.total})`
                : ""}
            </span>
          </button>
        )}

        <button
          type="button"
          role="tab"
          aria-selected={bottomTab === "saves"}
          className={`modal-row-tab-btn ${bottomTab === "saves" ? "active" : ""}`}
          onClick={() => setBottomTab("saves")}
        >
          <SaveIcon size={14} />
          <span>Partidas Guardadas ({saveSlots.length})</span>
        </button>
      </div>

      {bottomTab === "about" ? (
        <div className="modal-tab-scroll-panel">
          <DetailSummaryReviews gameId={gameId} />
        </div>
      ) : bottomTab === "saves" ? (
        <div className="modal-tab-scroll-panel">
          <SlotList
            slots={saveSlots}
            onLoad={onLoadSlot}
            onDelete={onDeleteSlot}
          />
        </div>
      ) : hasRACredentials ? (
        achievementsLoading ? (
          <div className="achievements-loading-box">
            <span className="meta-loading">Cargando logros de RetroAchievements...</span>
          </div>
        ) : achievements && achievements.total > 0 ? (
          <div style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex" }}>
            <AchievementList
              progress={achievements}
              onRefresh={onRefreshAchievements}
              refreshing={achievementsLoading}
            />
          </div>
        ) : (
          <div className="no-achievements-notice">
            <div className="no-achievements-icon-wrap">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
                <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
                <path d="M4 22h16"/>
                <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/>
                <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/>
                <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
              </svg>
            </div>
            <div className="no-achievements-info">
              <span className="no-achievements-title">RetroAchievements</span>
              <span className="no-achievements-desc">
                Este juego no cuenta actualmente con un set de logros publicado en RetroAchievements.
              </span>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}
