/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Home,
  MessageSquare,
  Moon,
  Play,
  RotateCcw,
  Send,
  Shuffle,
  Star,
  Terminal,
  Trophy,
  X,
} from 'lucide-react';
import { AppTitleBar } from './components/AppTitleBar';
import { GoogliumMenu } from './components/GoogliumMenu';
import { LunarMenu, type LunarTab } from './components/LunarMenu';
import { DEFAULT_TRACKS, type MusicTrack } from './components/YouTubeMusicPlayer';
import { ObbyEngine } from './game/engine';
import { generateRandomSeed } from './game/rng';
import {
  DEFAULT_CHEAT_SETTINGS,
  DEFAULT_COSMETIC_SETTINGS,
  DEFAULT_VIDEO_SETTINGS,
  type CheatSettings,
  type CosmeticSettings,
  type Difficulty,
  type GraphicsPreset,
  type HubLabelAnchor,
  type HudSnapshot,
  type VideoSettings,
} from './game/types';
import { usePWAInstall } from './hooks/usePWAInstall';

const STORAGE_VIDEO_KEY = 'blockrun_video_v1';
const STORAGE_COSMETIC_KEY = 'blockrun_cosmetics_v2';
const STORAGE_CHEATS_KEY = 'blockrun_cheats_v1';
const STORAGE_MUSIC_KEY = 'blockrun_music_v1';

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ObbyEngine | null>(null);
  const { isInstalled, isWco } = usePWAInstall();

  const [seedInput, setSeedInput] = useState<string>(() => generateRandomSeed());
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [showControls, setShowControls] = useState(true);
  const [showSeedModal, setShowSeedModal] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [googliumOpen, setGoogliumOpen] = useState(false);
  const [menuTab, setMenuTab] = useState<LunarTab>('quick');
  const [webglError, setWebglError] = useState<string | null>(null);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [hubLabels, setHubLabels] = useState<HubLabelAnchor[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [showRecentChat, setShowRecentChat] = useState(false);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const lastChatIdRef = useRef<string | null>(null);

  const [video, setVideo] = useState<VideoSettings>(() =>
    loadJson(STORAGE_VIDEO_KEY, DEFAULT_VIDEO_SETTINGS)
  );
  const [cosmetics, setCosmetics] = useState<CosmeticSettings>(() =>
    loadJson(STORAGE_COSMETIC_KEY, DEFAULT_COSMETIC_SETTINGS)
  );
  const [cheats, setCheats] = useState<CheatSettings>(() =>
    loadJson(STORAGE_CHEATS_KEY, DEFAULT_CHEAT_SETTINGS)
  );

  // YouTube Music player state (persists playlist & continues playing cleanly while jumping!)
  const [musicTracks, setMusicTracks] = useState<MusicTrack[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_MUSIC_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as MusicTrack[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_TRACKS;
  });
  const [musicIndex, setMusicIndex] = useState(0);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [musicMuted, setMusicMuted] = useState(false);

  const [hud, setHud] = useState<HudSnapshot>({
    mode: 'hub',
    bedfightsVariant: 'solo',
    stage: 0,
    bestStage: 0,
    checkpointStage: 0,
    stars: 0,
    falls: 0,
    elapsedSeconds: 0,
    biomeName: 'Sky Lobby',
    biomeId: 'meadow',
    seed: seedInput,
    difficulty: 'normal',
    cameraMode: 'third',
    cameraStyle: 'default',
    muted: false,
    pointerLocked: false,
    shiftLockActive: false,
    isSprinting: false,
    fps: 60,
    cheatsEnabled: false,
    runTainted: false,
    playerHp: 100,
    playerMaxHp: 100,
    minigameAlert: null,
    minigameOutcome: null,
    nearComputer: false,
    computerFocused: false,
    wasmShadersActive: video.shaders,
    multiplayer: {
      mode: 'offline',
      room: '',
      count: 1,
      selfName: 'Runner',
      peers: [],
      error: null,
    },
    chatMessages: [],
    toast: null,
  });

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    setIsTouchDevice(mq.matches || hasTouch);
    const onChange = (e: MediaQueryListEvent) => setIsTouchDevice(e.matches || hasTouch);
    const onFirstTouch = () => setIsTouchDevice(true);
    mq.addEventListener?.('change', onChange);
    window.addEventListener('touchstart', onFirstTouch, { once: true, passive: true });
    return () => {
      mq.removeEventListener?.('change', onChange);
      window.removeEventListener('touchstart', onFirstTouch);
    };
  }, []);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new ObbyEngine(mount, seedInput, difficulty, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onWebglError: (msg) => setWebglError(msg),
      onOpenSeedModal: () => setShowSeedModal(true),
      onOpenComputer: () => {
        setMenuOpen(false);
        setGoogliumOpen(false);
        setShowSeedModal(false);
        engineRef.current?.focusComputer();
      },
      onPortalLabelsUpdate: (labels) => setHubLabels(labels),
    });
    engineRef.current = engine;
    engine.applyVideoSettings(video);
    engine.applyCosmeticSettings(cosmetics);
    engine.applyCheatSettings(cheats);

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync overlay open state to engine (pauses camera look & clears stuck keys cleanly)
  useEffect(() => {
    engineRef.current?.setMenuOpen(
      menuOpen || googliumOpen || showSeedModal || Boolean(hud.minigameOutcome)
    );
  }, [menuOpen, googliumOpen, showSeedModal, hud.minigameOutcome]);

  // Sync chat open state to engine & auto-focus chat input
  useEffect(() => {
    engineRef.current?.setChatOpen(chatOpen);
    if (chatOpen) {
      requestAnimationFrame(() => {
        chatInputRef.current?.focus();
        if (chatListRef.current) {
          chatListRef.current.scrollTop = chatListRef.current.scrollHeight;
        }
      });
    }
  }, [chatOpen]);

  // Auto-show recent incoming chat messages briefly, and scroll open chat to bottom
  useEffect(() => {
    const msgs = hud.chatMessages;
    if (msgs.length === 0) {
      lastChatIdRef.current = null;
      setShowRecentChat(false);
      return;
    }
    const latestId = msgs[msgs.length - 1].id;
    if (latestId !== lastChatIdRef.current) {
      lastChatIdRef.current = latestId;
      setShowRecentChat(true);
    }
    if (chatOpen && chatListRef.current) {
      chatListRef.current.scrollTop = chatListRef.current.scrollHeight;
    }
  }, [hud.chatMessages, chatOpen]);

  useEffect(() => {
    if (!showRecentChat) return;
    const timer = window.setTimeout(() => setShowRecentChat(false), 9000);
    return () => window.clearTimeout(timer);
  }, [showRecentChat, hud.chatMessages]);

  // Global hotkeys: RightShift (Lunar menu), G (Googlium V2 cheats GUI), T (Multiplayer Chat), H (controls bar), Esc (close)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && chatOpen) {
        e.preventDefault();
        setChatOpen(false);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'KeyT' && !menuOpen && !googliumOpen && !showSeedModal && !hud.computerFocused && !hud.minigameOutcome) {
        e.preventDefault();
        setChatOpen(true);
      } else if (e.code === 'KeyH') {
        setShowControls((prev) => !prev);
      } else if (e.code === 'KeyG') {
        e.preventDefault();
        setChatOpen(false);
        setShowSeedModal(false);
        engineRef.current?.exitComputer();
        setMenuOpen(false);
        setGoogliumOpen((prev) => !prev);
      } else if (e.code === 'ShiftRight') {
        e.preventDefault();
        setChatOpen(false);
        setShowSeedModal(false);
        engineRef.current?.exitComputer();
        setGoogliumOpen(false);
        setMenuOpen((prev) => !prev);
      } else if (e.code === 'Escape') {
        if (hud.computerFocused) {
          engineRef.current?.exitComputer();
        } else if (googliumOpen) {
          setGoogliumOpen(false);
        } else if (showSeedModal) {
          setShowSeedModal(false);
        } else if (menuOpen) {
          setMenuOpen(false);
        } else if (!hud.shiftLockActive && hud.mode === 'playing') {
          setMenuOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen, googliumOpen, showSeedModal, chatOpen, hud.computerFocused, hud.shiftLockActive, hud.mode, hud.minigameOutcome]);

  const handleUpdateVideo = useCallback((patch: Partial<VideoSettings>) => {
    setVideo((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_VIDEO_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      engineRef.current?.applyVideoSettings(next);
      return next;
    });
  }, []);

  const handleApplyPreset = useCallback(
    (preset: GraphicsPreset) => {
      const presets: Record<GraphicsPreset, Partial<VideoSettings>> = {
        low: {
          preset: 'low',
          renderDistance: 65,
          resolutionScale: 0.7,
          shadows: false,
          clouds: false,
          particles: false,
          fogEnabled: true,
        },
        medium: {
          preset: 'medium',
          renderDistance: 92,
          resolutionScale: 0.9,
          shadows: true,
          clouds: true,
          particles: true,
          fogEnabled: true,
        },
        high: {
          preset: 'high',
          renderDistance: 118,
          resolutionScale: 1.0,
          shadows: true,
          clouds: true,
          particles: true,
          fogEnabled: true,
        },
        ultra: {
          preset: 'ultra',
          renderDistance: 145,
          resolutionScale: 1.3,
          shadows: true,
          clouds: true,
          particles: true,
          fogEnabled: true,
        },
      };
      handleUpdateVideo(presets[preset]);
    },
    [handleUpdateVideo]
  );

  const handleUpdateCosmetics = useCallback((patch: Partial<CosmeticSettings>) => {
    setCosmetics((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_COSMETIC_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      engineRef.current?.applyCosmeticSettings(next);
      return next;
    });
  }, []);

  const handleUpdateCheats = useCallback((patch: Partial<CheatSettings>) => {
    setCheats((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_CHEATS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      engineRef.current?.applyCheatSettings(next);
      return next;
    });
  }, []);

  const handleAddMusicTrack = useCallback((track: MusicTrack) => {
    setMusicTracks((prev) => {
      const next = [...prev, track];
      try {
        localStorage.setItem(STORAGE_MUSIC_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      setMusicIndex(next.length - 1);
      setMusicPlaying(true);
      return next;
    });
  }, []);

  const handleRemoveMusicTrack = useCallback((id: string) => {
    setMusicTracks((prev) => {
      const next = prev.filter((t) => t.id !== id);
      try {
        localStorage.setItem(STORAGE_MUSIC_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      if (next.length === 0) setMusicPlaying(false);
      setMusicIndex((cur) => Math.max(0, Math.min(cur, next.length - 1)));
      return next;
    });
  }, []);

  const handleLaunchCustomSeed = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      const cleaned = seedInput.trim() || generateRandomSeed();
      setSeedInput(cleaned);
      setShowSeedModal(false);
      engineRef.current?.startGame(cleaned, difficulty);
    },
    [seedInput, difficulty]
  );

  const handleNewRandomRun = useCallback(() => {
    const next = generateRandomSeed();
    setSeedInput(next);
    setShowSeedModal(false);
    engineRef.current?.rebuildWorld(next, difficulty, 'playing');
  }, [difficulty]);

  const handleReturnToHub = useCallback(() => {
    setShowSeedModal(false);
    engineRef.current?.enterHub();
  }, []);

  const movePointerIdRef = useRef<number | null>(null);
  const sprintPointerIdRef = useRef<number | null>(null);
  const jumpPointerIdRef = useRef<number | null>(null);

  const handleMoveDown =
    (x: number, z: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      movePointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      engineRef.current?.setTouchMove(x, z);
    };

  const handleMoveUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (movePointerIdRef.current === null || movePointerIdRef.current === e.pointerId) {
      movePointerIdRef.current = null;
      engineRef.current?.setTouchMove(0, 0);
    }
  };

  const handleSprintDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    sprintPointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    engineRef.current?.setTouchSprint(true);
  };

  const handleSprintUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (sprintPointerIdRef.current === null || sprintPointerIdRef.current === e.pointerId) {
      sprintPointerIdRef.current = null;
      engineRef.current?.setTouchSprint(false);
    }
  };

  const handleJumpDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    jumpPointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    engineRef.current?.setTouchJump(true);
  };

  const handleJumpUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (jumpPointerIdRef.current === null || jumpPointerIdRef.current === e.pointerId) {
      jumpPointerIdRef.current = null;
      engineRef.current?.setTouchJump(false);
    }
  };

  const anyOverlayOpen =
    menuOpen || googliumOpen || showSeedModal || hud.computerFocused || Boolean(hud.minigameOutcome);

  const isOnlineMp = hud.multiplayer.mode === 'code' || hud.multiplayer.mode === 'public';

  useEffect(() => {
    if (anyOverlayOpen) {
      setChatOpen(false);
    }
  }, [anyOverlayOpen]);

  const handleSendChat = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!isOnlineMp) return;
      const trimmed = chatInput.trim();
      if (!trimmed) {
        setChatOpen(false);
        return;
      }
      const sent = engineRef.current?.sendChatMessage(trimmed);
      if (sent) {
        setChatInput('');
        setChatOpen(false);
      }
    },
    [chatInput, isOnlineMp]
  );

  // Block native browser multi-finger pinch-zoom & Safari gesture zoom during active mobile play
  useEffect(() => {
    if (anyOverlayOpen || chatOpen) return;
    const blockGesture = (e: Event) => {
      e.preventDefault();
    };
    const blockMultiTouchPinch = (e: TouchEvent) => {
      if (e.touches.length >= 2 && e.cancelable) {
        e.preventDefault();
      }
    };
    document.addEventListener('gesturestart', blockGesture, { passive: false });
    document.addEventListener('gesturechange', blockGesture, { passive: false });
    document.addEventListener('gestureend', blockGesture, { passive: false });
    document.addEventListener('touchmove', blockMultiTouchPinch, {
      passive: false,
      capture: true,
    });
    return () => {
      document.removeEventListener('gesturestart', blockGesture);
      document.removeEventListener('gesturechange', blockGesture);
      document.removeEventListener('gestureend', blockGesture);
      document.removeEventListener('touchmove', blockMultiTouchPinch, true);
    };
  }, [anyOverlayOpen, chatOpen]);

  // Persistent hidden YouTube audio bridge so music never stops when closing the Lunar menu
  const bgTrack = musicTracks[musicIndex] ?? null;
  const bgEmbedUrl = useMemo(() => {
    if (!musicPlaying || menuOpen || !bgTrack) return null;
    const base = bgTrack.isPlaylist
      ? `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(bgTrack.embedId)}`
      : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(bgTrack.embedId)}`;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}autoplay=1&rel=0&modestbranding=1${musicMuted ? '&mute=1' : ''}`;
  }, [musicPlaying, menuOpen, bgTrack, musicMuted]);

  // Offset top HUD cleanly beneath custom title bar when running installed as an app
  const topOffsetClass = isInstalled ? 'top-[46px]' : 'top-4';

  return (
    <div
      className={`relative h-screen w-screen overflow-hidden bg-[#0b0d12] text-slate-50 select-none ${
        anyOverlayOpen || chatOpen ? 'touch-manipulation' : 'touch-none'
      }`}
    >
      {/* Custom PWA App Title Bar (visible when installed as standalone / WCO app) */}
      <AppTitleBar
        visible={isInstalled}
        isWco={isWco}
        modeLabel={hud.mode === 'hub' ? 'Sky Lobby' : `Block ${hud.stage}`}
        fps={hud.fps}
        isInCourse={hud.mode !== 'hub'}
        onGoHub={handleReturnToHub}
        onOpenMenu={() => {
          setMenuTab('quick');
          setMenuOpen(true);
        }}
      />

      {/* Dedicated WebGL canvas container (isolated from React HUD re-renders) */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full touch-none" />

      {/* Background YouTube audio iframe (keeps playing seamlessly while the menu is closed) */}
      {bgEmbedUrl && (
        <iframe
          key={bgEmbedUrl}
          src={bgEmbedUrl}
          title="Background YouTube Audio"
          allow="autoplay; encrypted-media"
          className="pointer-events-none fixed bottom-0 right-0 h-[1px] w-[1px] opacity-0 border-0"
        />
      )}

      {webglError && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950 p-6 text-center">
          <div className="max-w-md border border-white/15 bg-slate-900 p-8">
            <h1 className="font-display text-2xl font-bold text-white">Graphics unavailable</h1>
            <p className="mt-2 text-sm text-slate-300">{webglError}</p>
          </div>
        </div>
      )}

      {/* Roblox-style ShiftLock / First-Person reticle */}
      {!anyOverlayOpen && (hud.shiftLockActive || hud.cameraMode === 'first') && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
        >
          {hud.shiftLockActive ? (
            <div className="relative flex h-6 w-6 items-center justify-center">
              <div className="h-5 w-5 rounded-full border-2 border-white/95 shadow-[0_0_6px_rgba(15,23,42,0.85)]" />
              <div className="absolute h-1.5 w-1.5 rounded-full bg-white shadow-[0_0_4px_rgba(15,23,42,0.95)]" />
            </div>
          ) : (
            <div className="h-2 w-2 border border-slate-900/70 bg-white/90" />
          )}
        </div>
      )}

      {/* Hypixel-style 3D-projected Portal Holograms + Remote/CPU Nametags */}
      {(hud.mode === 'hub' || hubLabels.some((l) => l.isNametag)) && !anyOverlayOpen && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {hubLabels.map((lbl) => {
            if (!lbl.visible) return null;
            if (lbl.isNametag) {
              return (
                <div
                  key={lbl.id}
                  style={{
                    transform: `translate(${lbl.x}px, ${lbl.y}px) translate(-50%, -50%)`,
                  }}
                  className="pointer-events-none absolute top-0 left-0 bg-[#0b0d12]/72 px-2 py-0.5 text-center"
                >
                  <div
                    className="font-mono-num text-[11px] font-bold whitespace-nowrap"
                    style={{ color: lbl.color }}
                  >
                    {lbl.title}
                  </div>
                </div>
              );
            }
            if (hud.mode !== 'hub') return null;
            const isBoard = lbl.id === 'leaderboard';
            return (
              <div
                key={lbl.id}
                style={{
                  transform: `translate(${lbl.x}px, ${lbl.y}px) translate(-50%, -50%)`,
                  borderColor: lbl.color,
                }}
                className={`absolute top-0 left-0 border px-3 py-1 text-center bg-[#0b0d12]/84 ${
                  isBoard
                    ? 'pointer-events-none'
                    : 'pointer-events-auto cursor-pointer hover:bg-[#141926] transition-colors'
                }`}
                onClick={
                  isBoard
                    ? undefined
                    : () =>
                        engineRef.current?.triggerPortalById(
                          lbl.id as
                            | 'normal'
                            | 'hard'
                            | 'seed'
                            | 'splash'
                            | 'slip'
                            | 'prison'
                            | 'bedfights_solo'
                            | 'bedfights_duo'
                            | 'bedfights_triplet'
                            | 'bedfights_4v4v4'
                            | 'computer'
                        )
                }
              >
                <div
                  className="font-display text-xs font-extrabold tracking-wide whitespace-nowrap"
                  style={{ color: lbl.color }}
                >
                  {lbl.title}
                </div>
                <div className="text-[11px] font-medium text-slate-200 whitespace-nowrap font-mono-num">
                  {lbl.subtitle}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Minimal Lunar Client Top-Left HUD Module (clean, unboxed obsidian bar) */}
      <div className={`pointer-events-none absolute left-4 z-20 flex flex-col gap-1 border border-white/12 bg-[#0b0d12]/82 px-3.5 py-2 ${topOffsetClass}`}>
        <div className="flex items-center gap-2.5">
          <Moon className="h-3.5 w-3.5 text-sky-300 fill-sky-300/25 shrink-0" />
          <span className="font-display text-base font-extrabold tracking-tight text-white">
            {hud.mode === 'hub'
              ? 'Blockrun'
              : hud.mode === 'splash'
                ? "Don't Splash"
                : hud.mode === 'slip'
                  ? "Don't Slip"
                  : hud.mode === 'prison'
                    ? 'Prison Escape'
                    : hud.mode === 'bedfights'
                      ? 'BedFights'
                      : `Block ${hud.stage}`}
          </span>
          <span className="text-[11px] font-semibold text-sky-300">
            {hud.biomeName}
          </span>
          {(hud.cheatsEnabled || hud.runTainted) && (
            <span className="bg-[#6750a4] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#eaddff]">
              Cheats
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-300 font-mono-num">
          {video.showFps && (
            <>
              <span className="text-emerald-300">{hud.fps} FPS</span>
              <span aria-hidden="true" className="text-white/25">·</span>
            </>
          )}
          <span>Best {hud.bestStage}</span>
          {hud.mode !== 'hub' && (
            <>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>{formatTimer(hud.elapsedSeconds)}</span>
            </>
          )}
          <span aria-hidden="true" className="text-white/25">·</span>
          <span className="inline-flex items-center gap-1 text-amber-300">
            <Star className="h-3 w-3 fill-amber-300" />
            {hud.stars}
          </span>
          {hud.multiplayer.mode !== 'offline' && (
            <>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span className="text-emerald-300 font-semibold">
                {hud.multiplayer.mode === 'bots'
                  ? `BOTS (${hud.multiplayer.count})`
                  : hud.multiplayer.mode === 'connecting'
                    ? 'SYNC...'
                    : `${hud.multiplayer.room} · ${hud.multiplayer.count}`}
              </span>
            </>
          )}
        </div>
        {hud.mode === 'bedfights' && (
          <div className="mt-1 flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase text-rose-300 font-mono-num">
              HP {hud.playerHp}/{hud.playerMaxHp}
            </span>
            <div className="h-1.5 w-24 bg-slate-800 border border-white/10 overflow-hidden">
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${Math.max(0, Math.min(100, (hud.playerHp / hud.playerMaxHp) * 100))}%`,
                  backgroundColor: hud.playerHp > 45 ? '#22c55e' : hud.playerHp > 22 ? '#f59e0b' : '#ef4444',
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Top-Right Chat + Lunar Client Menu Triggers */}
      <div className={`absolute right-4 z-20 flex items-center gap-2 ${topOffsetClass}`}>
        <button
          type="button"
          onClick={() => setChatOpen((prev) => !prev)}
          title="Multiplayer Chat (T)"
          className={`flex h-9 items-center gap-1.5 border bg-[#0b0d12]/82 px-2.5 text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
            chatOpen
              ? 'border-sky-400/70 text-white'
              : 'border-white/14 text-slate-200 hover:border-sky-400/50 hover:text-white'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5 text-sky-300" />
          <span className="hidden sm:inline">Chat</span>
          {!isTouchDevice && (
            <span className="font-mono-num text-[9px] text-slate-400 border border-white/10 px-1 py-0.5">
              T
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setChatOpen(false);
            setMenuTab('quick');
            setMenuOpen(true);
          }}
          title="Open Lunar Client Menu (Right Shift)"
          className="flex h-9 items-center gap-2 border border-white/14 bg-[#0b0d12]/82 px-3 text-[11px] font-bold uppercase tracking-wider text-slate-200 transition-colors hover:border-sky-400/50 hover:text-white cursor-pointer"
        >
          <Moon className="h-3.5 w-3.5 text-sky-300 fill-sky-300/20" />
          <span className="hidden sm:inline">Menu</span>
          <span className="font-mono-num text-[9px] text-slate-400 border border-white/10 px-1 py-0.5">
            RShift
          </span>
        </button>
      </div>

      {/* Minigame Live Alert (Valves / Keycard / Beds / Danger) */}
      {hud.minigameAlert && !anyOverlayOpen && (
        <div
          className={`pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 border px-4 py-1 text-center text-xs font-extrabold uppercase tracking-wider whitespace-nowrap ${
            hud.minigameAlert.includes('SAFE') ||
            hud.minigameAlert.includes('UNLOCKED') ||
            hud.minigameAlert.includes('VICTORY')
              ? 'border-emerald-400/60 bg-emerald-950/90 text-emerald-200'
              : hud.minigameAlert.includes('VALVES') || hud.minigameAlert.includes('KEYCARD')
                ? 'border-amber-400/60 bg-amber-950/88 text-amber-100'
                : hud.minigameAlert.includes('BLUE BED') && !hud.minigameAlert.includes('DEFEAT')
                  ? 'border-sky-400/60 bg-[#0b0d12]/90 text-sky-100'
                  : 'border-rose-400/70 bg-rose-950/90 text-rose-100'
          } ${isInstalled ? 'top-[48px]' : 'top-4'}`}
        >
          {hud.minigameAlert}
        </div>
      )}

      {/* Checkpoint / Biome toast */}
      {hud.toast && !anyOverlayOpen && (
        <div
          key={hud.toast.id}
          className="pointer-events-none absolute top-20 left-1/2 z-20 -translate-x-1/2 border border-sky-400/40 bg-[#0b0d12]/88 px-5 py-2 text-center"
        >
          <div className="font-display text-sm font-extrabold uppercase tracking-wide text-white">
            {hud.toast.title}
          </div>
          {hud.toast.subtitle && (
            <div className="text-[11px] text-sky-300 font-mono-num">{hud.toast.subtitle}</div>
          )}
        </div>
      )}

      {/* Hub Computer Interaction Prompt */}
      {hud.mode === 'hub' && hud.nearComputer && !anyOverlayOpen && (
        <button
          type="button"
          onClick={() => engineRef.current?.focusComputer()}
          className="absolute bottom-20 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 border border-emerald-400/60 bg-[#071910]/92 px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-emerald-200 hover:bg-[#0f3320] cursor-pointer"
        >
          <Terminal className="h-4 w-4 text-emerald-400" />
          <span>Press E or Click Screen to Use Computer</span>
        </button>
      )}

      {/* Subtle Bottom Hint while Focused in First-Person on the 3D Computer Screen */}
      {hud.computerFocused && !menuOpen && !googliumOpen && (
        <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 border border-emerald-400/50 bg-[#06140c]/90 px-4 py-1.5 font-mono text-xs text-emerald-200">
          <span>Click directly on the monitor screen or type</span>
          <span aria-hidden="true" className="text-emerald-400/40">·</span>
          <button
            type="button"
            onClick={() => engineRef.current?.exitComputer()}
            className="border border-emerald-400/60 bg-emerald-950 px-2.5 py-0.5 text-[11px] font-bold uppercase text-white hover:bg-emerald-800 cursor-pointer"
          >
            Exit [Esc]
          </button>
        </div>
      )}

      {/* Collapsible Bottom Keybind Strip (Desktop) */}
      {!isTouchDevice && !anyOverlayOpen && (
        <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center">
          <button
            type="button"
            onClick={() => setShowControls((prev) => !prev)}
            className="flex items-center gap-1 border border-b-0 border-white/12 bg-[#0b0d12]/82 px-3 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300 hover:text-white cursor-pointer"
          >
            {showControls ? (
              <>
                <ChevronDown className="h-3 w-3" />
                <span>Hide</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3 w-3" />
                <span>Keys</span>
              </>
            )}
          </button>
          {showControls && (
            <div className="flex items-center gap-3 border border-white/12 bg-[#0b0d12]/82 px-4 py-1.5 text-[11px] text-slate-300 whitespace-nowrap">
              <span>WASD Move</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>Space Jump</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>Right-Click ShiftLock</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>V Camera</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>T Chat</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span className="text-sky-300 font-semibold">RShift Menu</span>
            </div>
          )}
        </div>
      )}

      {/* Multiplayer Live Chat (Press T or tap Chat) */}
      {!anyOverlayOpen && (chatOpen || (showRecentChat && hud.chatMessages.length > 0)) && (
        <div
          className={`absolute z-30 flex flex-col ${
            isTouchDevice
              ? chatOpen
                ? 'top-16 left-4 right-4 max-w-md'
                : 'pointer-events-none top-24 left-4 w-72 max-w-[calc(100vw-2rem)]'
              : chatOpen
                ? 'bottom-5 left-4 w-96 max-w-[calc(100vw-2rem)]'
                : 'pointer-events-none bottom-5 left-4 w-88 max-w-[calc(100vw-2rem)]'
          }`}
        >
          {chatOpen ? (
            <div className="border border-white/16 bg-[#0b0d12]/90 backdrop-blur-sm text-xs text-slate-100 shadow-lg">
              <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5">
                <div className="flex items-center gap-2 font-mono-num text-[11px] font-semibold">
                  <span className="text-white">Room Chat</span>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  {isOnlineMp ? (
                    <span className="text-emerald-300">
                      {hud.multiplayer.room} · {hud.multiplayer.count} online
                    </span>
                  ) : hud.multiplayer.mode === 'bots' ? (
                    <span className="text-amber-300">Bot Lobby (Offline)</span>
                  ) : (
                    <span className="text-slate-400">Offline</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setChatOpen(false)}
                  aria-label="Close chat"
                  className="flex h-6 w-6 items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div
                ref={chatListRef}
                className="flex max-h-44 min-h-16 flex-col gap-1 overflow-y-auto px-3 py-2"
              >
                {!isOnlineMp && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-white/5 px-2.5 py-2 text-[11px] text-slate-300">
                    <span>Join a Public Match or Room Code to chat with players.</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          engineRef.current?.joinPublicMatch(hud.multiplayer.selfName || 'Runner')
                        }
                        className="border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-200 hover:bg-sky-500/35 cursor-pointer"
                      >
                        Join Public
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChatOpen(false);
                          setMenuTab('multi');
                          setMenuOpen(true);
                        }}
                        className="border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200 hover:bg-white/15 cursor-pointer"
                      >
                        Rooms
                      </button>
                    </div>
                  </div>
                )}

                {isOnlineMp && hud.chatMessages.length === 0 && (
                  <div className="py-2 text-[11px] text-slate-400">
                    No messages yet. Press Enter to send a message.
                  </div>
                )}

                {hud.chatMessages.map((msg) => (
                  <div key={msg.id} className="break-words text-xs leading-snug">
                    {msg.system ? (
                      <span className="italic text-slate-400">{msg.text}</span>
                    ) : (
                      <>
                        <span className="font-bold" style={{ color: msg.color || '#38bdf8' }}>
                          {msg.senderName}
                        </span>
                        <span className="text-slate-400">: </span>
                        <span className="text-slate-100">{msg.text}</span>
                      </>
                    )}
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleSendChat}
                className="flex items-center gap-1.5 border-t border-white/10 p-2"
              >
                <input
                  ref={chatInputRef}
                  type="text"
                  value={chatInput}
                  maxLength={180}
                  disabled={!isOnlineMp}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setChatOpen(false);
                    }
                    e.stopPropagation();
                  }}
                  placeholder={
                    isOnlineMp
                      ? 'Message room... (Enter to send, Esc to close)'
                      : 'Connect to a multiplayer room to chat'
                  }
                  className="min-w-0 flex-1 border border-white/12 bg-[#07090d] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!isOnlineMp || !chatInput.trim()}
                  aria-label="Send chat message"
                  className="flex h-8 items-center gap-1 border border-sky-400/50 bg-sky-500/85 px-2.5 text-[11px] font-bold uppercase text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="flex flex-col gap-1 border border-white/10 bg-[#0b0d12]/72 px-2.5 py-2 backdrop-blur-sm">
              {hud.chatMessages.slice(-5).map((msg) => (
                <div key={msg.id} className="break-words text-xs leading-snug">
                  {msg.system ? (
                    <span className="italic text-slate-400">{msg.text}</span>
                  ) : (
                    <>
                      <span className="font-bold" style={{ color: msg.color || '#38bdf8' }}>
                        {msg.senderName}
                      </span>
                      <span className="text-slate-400">: </span>
                      <span className="text-slate-100">{msg.text}</span>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Touch Controls (Mobile / Tablet) */}
      {isTouchDevice && !anyOverlayOpen && !chatOpen && (
        <>
          <div
            onContextMenu={(e) => e.preventDefault()}
            className="absolute bottom-6 left-5 z-20 grid grid-cols-3 gap-1.5 touch-none select-none"
          >
            <div />
            <button
              type="button"
              onPointerDown={handleMoveDown(0, 1)}
              onPointerUp={handleMoveUp}
              onPointerCancel={handleMoveUp}
              onLostPointerCapture={handleMoveUp}
              aria-label="Move forward"
              className="flex h-12 w-12 items-center justify-center border border-white/20 bg-[#0b0d12]/82 text-sm font-bold text-white touch-none active:bg-sky-500"
            >
              W
            </button>
            <div />
            <button
              type="button"
              onPointerDown={handleMoveDown(-1, 0)}
              onPointerUp={handleMoveUp}
              onPointerCancel={handleMoveUp}
              onLostPointerCapture={handleMoveUp}
              aria-label="Move left"
              className="flex h-12 w-12 items-center justify-center border border-white/20 bg-[#0b0d12]/82 text-sm font-bold text-white touch-none active:bg-sky-500"
            >
              A
            </button>
            <button
              type="button"
              onPointerDown={handleMoveDown(0, -1)}
              onPointerUp={handleMoveUp}
              onPointerCancel={handleMoveUp}
              onLostPointerCapture={handleMoveUp}
              aria-label="Move backward"
              className="flex h-12 w-12 items-center justify-center border border-white/20 bg-[#0b0d12]/82 text-sm font-bold text-white touch-none active:bg-sky-500"
            >
              S
            </button>
            <button
              type="button"
              onPointerDown={handleMoveDown(1, 0)}
              onPointerUp={handleMoveUp}
              onPointerCancel={handleMoveUp}
              onLostPointerCapture={handleMoveUp}
              aria-label="Move right"
              className="flex h-12 w-12 items-center justify-center border border-white/20 bg-[#0b0d12]/82 text-sm font-bold text-white touch-none active:bg-sky-500"
            >
              D
            </button>
          </div>
          <div
            onContextMenu={(e) => e.preventDefault()}
            className="absolute right-5 bottom-6 z-20 flex items-end gap-2.5 touch-none select-none"
          >
            <button
              type="button"
              onPointerDown={handleSprintDown}
              onPointerUp={handleSprintUp}
              onPointerCancel={handleSprintUp}
              onLostPointerCapture={handleSprintUp}
              className="h-12 border border-white/20 bg-[#0b0d12]/82 px-4 text-xs font-semibold text-white touch-none active:bg-amber-500"
            >
              Sprint
            </button>
            <button
              type="button"
              onPointerDown={handleJumpDown}
              onPointerUp={handleJumpUp}
              onPointerCancel={handleJumpUp}
              onLostPointerCapture={handleJumpUp}
              className="h-16 w-20 border border-sky-400/60 bg-sky-500/85 text-sm font-bold text-slate-950 touch-none active:bg-sky-400"
            >
              Jump
            </button>
          </div>
        </>
      )}

      {/* Custom Seed Portal Modal */}
      {showSeedModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#05070a]/70 p-6">
          <div className="w-full max-w-sm border border-sky-400/40 bg-[#0b0d12] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-white">
                Custom Seed Portal
              </h2>
              <button
                type="button"
                onClick={() => setShowSeedModal(false)}
                aria-label="Close seed modal"
                className="flex h-8 w-8 items-center justify-center border border-white/12 bg-white/5 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleLaunchCustomSeed} className="flex flex-col gap-4">
              <div>
                <label
                  htmlFor="seed-input"
                  className="mb-1.5 block text-xs font-semibold text-slate-300"
                >
                  Generator seed
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="seed-input"
                    type="text"
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    placeholder="Enter any seed..."
                    className="min-w-0 flex-1 border border-white/12 bg-[#080a0f] px-3 py-2 text-sm text-white font-mono-num placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setSeedInput(generateRandomSeed())}
                    className="flex items-center gap-1.5 border border-white/12 bg-white/5 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer shrink-0"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>Random</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-300">Difficulty</span>
                <div className="flex items-center gap-1 border border-white/10 bg-[#080a0f] p-1">
                  <button
                    type="button"
                    onClick={() => setDifficulty('normal')}
                    className={`px-3 py-1 text-xs font-bold uppercase cursor-pointer ${
                      difficulty === 'normal'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Normal
                  </button>
                  <button
                    type="button"
                    onClick={() => setDifficulty('hard')}
                    className={`px-3 py-1 text-xs font-bold uppercase cursor-pointer ${
                      difficulty === 'hard'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Hard
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 bg-sky-500 px-5 py-2.5 font-display text-xs font-extrabold uppercase tracking-wider text-slate-950 hover:bg-sky-400 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-slate-950" />
                <span>Enter Course</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Lunar Client Menu Overlay (Video, Cosmetics, Skins, YouTube Music, Quick Mods, PWA Install) */}
      <LunarMenu
        open={menuOpen}
        initialTab={menuTab}
        hud={hud}
        video={video}
        cosmetics={cosmetics}
        cheats={cheats}
        musicTracks={musicTracks}
        musicIndex={musicIndex}
        musicPlaying={musicPlaying}
        musicMuted={musicMuted}
        onClose={() => setMenuOpen(false)}
        onUpdateVideo={handleUpdateVideo}
        onApplyPreset={handleApplyPreset}
        onUpdateCosmetics={handleUpdateCosmetics}
        onUpdateCheats={handleUpdateCheats}
        onOpenGooglium={() => {
          setMenuOpen(false);
          setGoogliumOpen(true);
        }}
        onToggleCamera={() => engineRef.current?.toggleCameraMode()}
        onToggleShiftLock={() => engineRef.current?.toggleShiftLock()}
        onToggleMute={() => engineRef.current?.toggleMute()}
        onGoHub={handleReturnToHub}
        onStartMinigame={(g, v) => engineRef.current?.startMinigame(g, v)}
        onResetCheckpoint={() => engineRef.current?.resetToCheckpoint()}
        onNewRandomSeed={handleNewRandomRun}
        onSelectMusicTrack={(idx) => {
          setMusicIndex(idx);
          setMusicPlaying(true);
        }}
        onToggleMusicPlaying={() => setMusicPlaying((p) => !p)}
        onToggleMusicMute={() => setMusicMuted((m) => !m)}
        onAddMusicTrack={handleAddMusicTrack}
        onRemoveMusicTrack={handleRemoveMusicTrack}
      />

      {/* Googlium V2 Material 3 Expressive Cheats Menu GUI */}
      <GoogliumMenu
        open={googliumOpen}
        cheats={cheats}
        hud={hud}
        onClose={() => setGoogliumOpen(false)}
        onUpdateCheats={handleUpdateCheats}
        onSkipNextBlock={() => engineRef.current?.skipToNextBlock()}
        onTeleportCheckpoint={() => engineRef.current?.teleportToNextCheckpoint()}
        onClearScaffold={() => engineRef.current?.clearScaffold()}
      />

      {/* Minigame Victory / Match Complete Outcome Overlay */}
      {hud.minigameOutcome && !menuOpen && !googliumOpen && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#05070a]/72 p-6">
          <div className="w-full max-w-sm border border-white/15 bg-[#0b0d12] p-6 text-center shadow-2xl">
            <div
              className={`mx-auto mb-3 flex h-12 w-12 items-center justify-center border ${
                hud.minigameOutcome.won
                  ? 'border-emerald-400/60 bg-emerald-950/70 text-emerald-300'
                  : 'border-rose-400/60 bg-rose-950/70 text-rose-300'
              }`}
            >
              <Trophy className="h-6 w-6" />
            </div>
            <h2 className="font-display text-2xl font-extrabold uppercase tracking-wide text-white">
              {hud.minigameOutcome.title}
            </h2>
            <p className="mt-1.5 text-sm text-slate-300 font-mono-num">
              {hud.minigameOutcome.subtitle}
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => {
                  const m = hud.minigameOutcome?.mode;
                  if (m === 'splash' || m === 'slip' || m === 'prison' || m === 'bedfights') {
                    engineRef.current?.startMinigame(m, hud.minigameOutcome?.variant);
                  }
                }}
                className="flex flex-1 items-center justify-center gap-2 bg-sky-500 px-4 py-2.5 font-display text-xs font-extrabold uppercase tracking-wider text-slate-950 hover:bg-sky-400 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Play Again</span>
              </button>
              <button
                type="button"
                onClick={handleReturnToHub}
                className="flex flex-1 items-center justify-center gap-2 border border-white/18 bg-white/8 px-4 py-2.5 font-display text-xs font-extrabold uppercase tracking-wider text-white hover:bg-white/14 cursor-pointer"
              >
                <Home className="h-4 w-4" />
                <span>Return to Hub</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
