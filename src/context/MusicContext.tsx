import React, { createContext, useContext, useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Game, MusicTrack } from "../types";
import { getCoverUrl, getMusicTracks, saveMusicVolume, getMusicVolume } from "../lib/tauri";
import { convertFileSrc } from "@tauri-apps/api/core";
import { MUSIC_TRACKS } from "../data/musicTracks";

export interface MusicContextType {
  tracks: MusicTrack[];
  currentTrack: MusicTrack;
  currentIndex: number;
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  coverUrl: string | null;
  currentTime: number;
  duration: number;
  togglePlay: () => void;
  handleNextTrack: () => void;
  handlePrevTrack: () => void;
  handleVolumeChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  toggleMute: () => void;
  seekTo: (seconds: number) => void;
}

const MusicContext = createContext<MusicContextType | null>(null);

export const MusicProvider: React.FC<{ games: Game[]; children: React.ReactNode }> = ({ games, children }) => {
  const [tracks, setTracks] = useState<MusicTrack[]>(MUSIC_TRACKS);
  const [currentIndex, setCurrentIndex] = useState<number>(() =>
    Math.floor(Math.random() * (MUSIC_TRACKS.length || 1))
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(() => {
    const saved = localStorage.getItem("newgameplus_music_volume");
    if (saved !== null) {
      const parsed = parseFloat(saved);
      if (!isNaN(parsed)) return Math.max(0, Math.min(1, parsed));
    }
    return 0.15;
  });
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const wasPlayingBeforeGameRef = useRef<boolean>(false);
  const wasPlayingSessionRef = useRef<number>(0);
  const userInteractedRef = useRef<boolean>(false);
  const fadeIntervalRef = useRef<number | null>(null);
  const isTransitioningRef = useRef<boolean>(false);
  const gameSessionRef = useRef<number>(0); // Tracks current game session

  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const volumeRef = useRef<number>(volume);
  volumeRef.current = volume;
  const isMutedRef = useRef<boolean>(isMuted);
  isMutedRef.current = isMuted;
  const fadeGenRef = useRef<number>(0);
  const pendingFadeInRef = useRef<boolean>(false);

  const clearFade = () => {
    pendingFadeInRef.current = false;
    if (fadeIntervalRef.current !== null) {
      clearInterval(fadeIntervalRef.current);
      fadeIntervalRef.current = null;
    }
  };

  const fadeIn = (audio: HTMLAudioElement, targetVol: number, durationMs: number = 800) => {
    clearFade();
    const gen = ++fadeGenRef.current;
    pendingFadeInRef.current = true;
    const effectiveTarget = isMutedRef.current ? 0 : Math.max(0, Math.min(1, targetVol));
    if (isMutedRef.current || effectiveTarget <= 0) {
      audio.volume = 0;
      audio.play().catch(() => {});
      return;
    }

    const startVol = Math.min(effectiveTarget, Math.max(0.005, effectiveTarget * 0.25));
    audio.volume = startVol;
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          if (fadeGenRef.current !== gen) {
            audio.pause();
            return;
          }
          pendingFadeInRef.current = false;
          setIsPlaying(true);
          const steps = 16;
          const stepTime = durationMs / steps;
          let currentStep = 0;

          fadeIntervalRef.current = window.setInterval(() => {
            if (fadeGenRef.current !== gen) {
              clearFade();
              return;
            }
            currentStep++;
            // Always respect the latest user volume & mute state
            const liveTarget = isMutedRef.current ? 0 : volumeRef.current;
            const progress = Math.min(1, currentStep / steps);
            const nextVol = Math.min(liveTarget, startVol + (liveTarget - startVol) * progress);
            if (audio) audio.volume = Math.max(0, Math.min(1, nextVol));

            if (currentStep >= steps) {
              clearFade();
              if (audio) audio.volume = liveTarget;
            }
          }, stepTime);
        })
        .catch(() => {
          if (fadeGenRef.current === gen) {
            setIsPlaying(false);
            audio.volume = isMutedRef.current ? 0 : volumeRef.current;
          }
        });
    }
  };

  const fadeOut = (audio: HTMLAudioElement, durationMs: number = 600, onComplete?: () => void) => {
    clearFade();
    const gen = ++fadeGenRef.current;
    if (audio.paused || audio.volume <= 0) {
      audio.pause();
      setIsPlaying(false);
      onComplete?.();
      return;
    }

    const startVol = audio.volume;
    const steps = 16;
    const stepTime = durationMs / steps;
    const volStep = startVol / steps;
    let currentStep = 0;

    fadeIntervalRef.current = window.setInterval(() => {
      if (fadeGenRef.current !== gen) {
        clearFade();
        return;
      }
      currentStep++;
      const nextVol = Math.max(0, startVol - volStep * currentStep);
      if (audio) audio.volume = nextVol;

      if (currentStep >= steps || nextVol <= 0) {
        clearFade();
        if (audio) {
          audio.pause();
          audio.volume = isMutedRef.current ? 0 : volumeRef.current;
        }
        setIsPlaying(false);
        onComplete?.();
      }
    }, stepTime);
  };

  useEffect(() => {
    getMusicVolume()
      .then((savedVol) => {
        if (typeof savedVol === "number" && !isNaN(savedVol)) {
          const clamped = Math.max(0, Math.min(1, savedVol));
          setVolume(clamped);
          localStorage.setItem("newgameplus_music_volume", clamped.toString());
          if (audioRef.current && fadeIntervalRef.current === null) {
            audioRef.current.volume = isMuted ? 0 : clamped;
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let isMounted = true;
    function loadTracks() {
      getMusicTracks()
        .then((scanned) => {
          if (isMounted && scanned.length > 0) {
            setTracks(scanned);
          }
        })
        .catch(console.error);
    }
    loadTracks();
    window.addEventListener("music-scanned", loadTracks);
    return () => {
      isMounted = false;
      window.removeEventListener("music-scanned", loadTracks);
    };
  }, []);

  useEffect(() => {
    function handleVolumeSync(e: Event) {
      const customEvent = e as CustomEvent<number>;
      if (typeof customEvent.detail === "number") {
        const val = Math.max(0, Math.min(1, customEvent.detail));
        volumeRef.current = val;
        setVolume(val);
        clearFade();
        ++fadeGenRef.current;
        if (audioRef.current) {
          audioRef.current.volume = isMutedRef.current ? 0 : val;
        }
      }
    }
    window.addEventListener("music-volume-changed", handleVolumeSync);
    return () => {
      window.removeEventListener("music-volume-changed", handleVolumeSync);
    };
  }, []);

  const currentTrack: MusicTrack = tracks[currentIndex] || tracks[0] || MUSIC_TRACKS[0];

  const getTrackAudioSrc = (track: MusicTrack): string => {
    if (track.file_path) {
      try {
        return convertFileSrc(track.file_path);
      } catch {
        // fallback
      }
    }
    return encodeURI(track.file);
  };

  useEffect(() => {
    const targetGameName = (currentTrack.game || "").toLowerCase();

    const matchedGame = targetGameName
      ? games.find((g) => {
          const name = (g.display_name || g.name).toLowerCase();
          return name.includes(targetGameName) || targetGameName.includes(name);
        })
      : null;

    if (matchedGame && matchedGame.cover_path) {
      setCoverUrl(getCoverUrl(matchedGame.cover_path));
    } else {
      setCoverUrl(null);
    }
  }, [currentIndex, games, currentTrack]);

  useEffect(() => {
    if (audioRef.current && fadeIntervalRef.current === null) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  useEffect(() => {
    return () => {
      clearFade();
    };
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;

    let cancelled = false;
    const handleFirstInteraction = () => {
      window.removeEventListener("click", handleFirstInteraction);
      window.removeEventListener("keydown", handleFirstInteraction);
      if (cancelled || userInteractedRef.current || !audioRef.current) return;
      userInteractedRef.current = true;
      fadeIn(audioRef.current, isMutedRef.current ? 0 : volumeRef.current, 800);
    };

    const targetSrc = getTrackAudioSrc(currentTrack);
    clearFade();
    ++fadeGenRef.current;
    setCurrentTime(0);
    setDuration(0);
    audio.src = targetSrc;
    audio.load();
    // Start at 0 before play() so there is never an abrupt volume spike before fadeIn
    audio.volume = 0;

    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          if (cancelled) return;
          userInteractedRef.current = true;
          setIsPlaying(true);
          fadeIn(audio, isMutedRef.current ? 0 : volumeRef.current, 800);
        })
        .catch(() => {
          if (cancelled) return;
          setIsPlaying(false);
          if (!userInteractedRef.current) {
            window.addEventListener("click", handleFirstInteraction);
            window.addEventListener("keydown", handleFirstInteraction);
          }
        });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("click", handleFirstInteraction);
      window.removeEventListener("keydown", handleFirstInteraction);
    };
  }, [currentTrack?.id]);

  useEffect(() => {
    function handleGameLaunched() {
      const audio = audioRef.current;
      if (audio) {
        // Increment session ID for this new game session
        const sessionId = ++gameSessionRef.current;
        // Record if music was actively playing (or fading back in) when THIS game session launched
        const currentlyPlaying =
          (!audio.paused && !audio.ended) || isPlayingRef.current || pendingFadeInRef.current;
        wasPlayingBeforeGameRef.current = currentlyPlaying;
        wasPlayingSessionRef.current = sessionId;
        clearFade();
        ++fadeGenRef.current;
        audio.pause();
        audio.volume = isMutedRef.current ? 0 : volumeRef.current;
        setIsPlaying(false);
      }
    }

    function handleGameClosed() {
      const audio = audioRef.current;
      // Only resume if this game-closed matches the current game session
      if (wasPlayingBeforeGameRef.current && audio && wasPlayingSessionRef.current === gameSessionRef.current) {
        // Reset flag so it only triggers once per game session
        wasPlayingBeforeGameRef.current = false;
        fadeIn(audio, isMutedRef.current ? 0 : volumeRef.current, 800);
      }
    }

    window.addEventListener("game-launched", handleGameLaunched);
    window.addEventListener("game-closed", handleGameClosed);

    return () => {
      window.removeEventListener("game-launched", handleGameLaunched);
      window.removeEventListener("game-closed", handleGameClosed);
    };
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      fadeOut(audio, 600);
    } else {
      fadeIn(audio, isMuted ? 0 : volume, 800);
    }
  }, [isPlaying, isMuted, volume]);

  const changeTrack = useCallback((direction: 1 | -1) => {
    const audio = audioRef.current;
    const applyNext = () => {
      isTransitioningRef.current = false;
      setCurrentIndex((prev) => {
        const len = tracks.length || 1;
        return (prev + direction + len) % len;
      });
    };

    if (audio && !audio.paused && isPlaying && !isTransitioningRef.current) {
      isTransitioningRef.current = true;
      fadeOut(audio, 600, applyNext);
    } else {
      clearFade();
      applyNext();
    }
  }, [tracks.length, isPlaying]);

  const handleNextTrack = useCallback(() => {
    changeTrack(1);
  }, [changeTrack]);

  const handlePrevTrack = useCallback(() => {
    changeTrack(-1);
  }, [changeTrack]);

  const handleVolumeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const newVol = parseFloat(e.target.value);
    setVolume(newVol);
    localStorage.setItem("newgameplus_music_volume", newVol.toString());
    saveMusicVolume(newVol).catch(console.error);
    window.dispatchEvent(new CustomEvent("music-volume-changed", { detail: newVol }));
    if (newVol > 0 && isMuted) {
      setIsMuted(false);
    }
    if (audioRef.current) {
      clearFade();
      audioRef.current.volume = isMuted ? 0 : newVol;
    }
  }, [isMuted]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const seekTo = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const maxDur = Number.isFinite(audio.duration) ? audio.duration : 0;
    const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, seconds) : seconds);
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const contextValue = useMemo<MusicContextType>(
    () => ({
      tracks,
      currentTrack,
      currentIndex,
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
    }),
    [
      tracks,
      currentTrack,
      currentIndex,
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
    ]
  );

  return (
    <MusicContext.Provider value={contextValue}>
      <audio
        ref={audioRef}
        onEnded={handleNextTrack}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          setDuration(Number.isFinite(d) ? d : 0);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          setDuration(Number.isFinite(d) ? d : 0);
        }}
        preload="auto"
      />
      {children}
    </MusicContext.Provider>
  );
};

export function useMusic(): MusicContextType {
  const context = useContext(MusicContext);
  if (!context) {
    throw new Error("useMusic must be used within a MusicProvider");
  }
  return context;
}
