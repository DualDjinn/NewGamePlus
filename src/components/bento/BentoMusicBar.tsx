import { useCallback } from "react";
import { useMusic } from "../../context/MusicContext";
import { formatPlatformName } from "./bentoUtils";

const WAVE_BARS: ReadonlyArray<{ height: number; duration: number; delay: number }> = [
  { height: 26, duration: 0.94, delay: 0.04 },
  { height: 38, duration: 0.82, delay: 0.19 },
  { height: 52, duration: 0.76, delay: 0.34 },
  { height: 42, duration: 0.88, delay: 0.11 },
  { height: 68, duration: 0.72, delay: 0.46 },
  { height: 84, duration: 0.91, delay: 0.25 },
  { height: 58, duration: 0.78, delay: 0.07 },
  { height: 92, duration: 0.85, delay: 0.39 },
  { height: 74, duration: 0.69, delay: 0.16 },
  { height: 98, duration: 0.93, delay: 0.51 },
  { height: 64, duration: 0.74, delay: 0.28 },
  { height: 88, duration: 0.86, delay: 0.03 },
  { height: 100, duration: 0.71, delay: 0.42 },
  { height: 78, duration: 0.89, delay: 0.21 },
  { height: 94, duration: 0.77, delay: 0.36 },
  { height: 62, duration: 0.95, delay: 0.12 },
  { height: 86, duration: 0.73, delay: 0.48 },
  { height: 96, duration: 0.84, delay: 0.29 },
  { height: 70, duration: 0.79, delay: 0.08 },
  { height: 90, duration: 0.92, delay: 0.44 },
  { height: 82, duration: 0.75, delay: 0.18 },
  { height: 98, duration: 0.87, delay: 0.33 },
  { height: 66, duration: 0.70, delay: 0.54 },
  { height: 88, duration: 0.83, delay: 0.23 },
  { height: 74, duration: 0.91, delay: 0.06 },
  { height: 92, duration: 0.76, delay: 0.38 },
  { height: 60, duration: 0.88, delay: 0.15 },
  { height: 80, duration: 0.74, delay: 0.49 },
  { height: 54, duration: 0.85, delay: 0.27 },
  { height: 68, duration: 0.79, delay: 0.09 },
  { height: 48, duration: 0.93, delay: 0.41 },
  { height: 58, duration: 0.77, delay: 0.22 },
  { height: 40, duration: 0.86, delay: 0.35 },
  { height: 32, duration: 0.90, delay: 0.14 },
  { height: 24, duration: 0.84, delay: 0.45 },
];

function formatTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "0:00";
  const whole = Math.floor(secs);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export default function BentoMusicBar() {
  const {
    currentTrack,
    isPlaying,
    volume,
    isMuted,
    coverUrl,
    currentTime,
    duration,
    togglePlay,
    handleNextTrack,
    handlePrevTrack,
    handleVolumeChange,
    toggleMute,
    seekTo,
  } = useMusic();

  const title = currentTrack?.title || "Sin pista seleccionada";
  const gameName = currentTrack?.game || "Soundtrack";
  const platform = formatPlatformName(currentTrack?.platform) || "OST";
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const handleProgressClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (duration <= 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      seekTo(ratio * duration);
    },
    [duration, seekTo]
  );

  const handleProgressKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (duration <= 0) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        seekTo(Math.min(duration, currentTime + 5));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekTo(Math.max(0, currentTime - 5));
      }
    },
    [currentTime, duration, seekTo]
  );

  return (
    <section className="bento-activity-section" aria-label="Reproductor de música">
      <div className={`bento-activity-card bento-music-card ${isPlaying ? "is-playing" : ""}`}>
        {/* 1. Ambient blurred cover backdrop + subtle accent aurora */}
        <div className="bento-music-ambient" aria-hidden="true">
          {coverUrl && <img src={coverUrl} alt="" className="bento-music-ambient-img" />}
          <span className="bento-music-ambient-glow" />
        </div>

        {/* 2. Spinning vinyl disc with real grooves, sheen & center label */}
        <div className="bento-activity-thumb bento-music-vinyl">
          <span className="bento-music-vinyl-grooves" aria-hidden="true" />
          <div className="bento-music-vinyl-label">
            {coverUrl ? (
              <img src={coverUrl} alt={gameName} loading="lazy" />
            ) : (
              <span className="bento-music-vinyl-label-ring" aria-hidden="true" />
            )}
          </div>
          <span className="bento-music-vinyl-spindle" aria-hidden="true" />
        </div>

        <div className="bento-activity-info">
          <span className="bento-activity-title" title={title}>
            {title}
          </span>
          <span className="bento-music-sub">
            {gameName} • {platform}
          </span>
        </div>

        {/* 3. Subtle 18-bar spectrum visualizer in center gap */}
        <div className="bento-music-wave" aria-hidden="true">
          {WAVE_BARS.map((bar, idx) => (
            <span
              key={idx}
              className="bento-music-wave-bar"
              style={{
                height: `${bar.height}%`,
                animationDuration: `${bar.duration}s`,
                animationDelay: `${bar.delay}s`,
              }}
            />
          ))}
        </div>

        <div className="bento-music-controls">
          <button
            type="button"
            className="bento-music-btn"
            onClick={handlePrevTrack}
            title="Pista anterior"
            aria-label="Pista anterior"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
            </svg>
          </button>

          <button
            type="button"
            className="bento-music-btn bento-music-btn--play"
            onClick={togglePlay}
            title={isPlaying ? "Pausar" : "Reproducir"}
            aria-label={isPlaying ? "Pausar" : "Reproducir"}
          >
            {isPlaying ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="bento-music-btn"
            onClick={handleNextTrack}
            title="Siguiente pista"
            aria-label="Siguiente pista"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
            </svg>
          </button>
        </div>

        {duration > 0 && (
          <span className="bento-music-time" aria-label="Tiempo de reproducción">
            {formatTime(currentTime)}
            <span className="bento-music-time-sep">/</span>
            {formatTime(duration)}
          </span>
        )}

        <div className="bento-music-vol">
          <button
            type="button"
            className="bento-music-vol-btn"
            onClick={toggleMute}
            title={isMuted || volume === 0 ? "Activar sonido" : "Silenciar"}
            aria-label={isMuted || volume === 0 ? "Activar sonido" : "Silenciar"}
          >
            {isMuted || volume === 0 ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              </svg>
            )}
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.02"
            value={isMuted ? 0 : volume}
            onChange={handleVolumeChange}
            className="bento-music-slider"
            aria-label="Volumen de música"
          />
        </div>

        {/* 4. Interactive hairline progress bar along bottom edge */}
        <div
          className="bento-music-progress"
          role="slider"
          tabIndex={0}
          aria-label="Progreso de la pista"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatTime(currentTime)} de ${formatTime(duration)}`}
          onClick={handleProgressClick}
          onKeyDown={handleProgressKeyDown}
        >
          <div className="bento-music-progress-track">
            <div
              className="bento-music-progress-fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
