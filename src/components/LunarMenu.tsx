import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Eye,
  Home,
  Lock,
  Monitor,
  Moon,
  Music,
  Palette,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Shirt,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { paintDefaultSkin, renderSkinPreviewDataUrl } from '../game/skins';
import type {
  BedfightsVariant,
  CameraStyle,
  CheatSettings,
  CosmeticSettings,
  GraphicsPreset,
  HudSnapshot,
  VideoSettings,
} from '../game/types';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { YouTubeMusicPlayer, type MusicTrack } from './YouTubeMusicPlayer';

export type LunarTab = 'quick' | 'video' | 'cosmetics' | 'skins' | 'music';

const GOOGLIUM_ICON_URL = '/assets/aistudio/image_f382471d.png';

interface LunarMenuProps {
  open: boolean;
  initialTab: LunarTab;
  hud: HudSnapshot;
  video: VideoSettings;
  cosmetics: CosmeticSettings;
  cheats: CheatSettings;
  musicTracks: MusicTrack[];
  musicIndex: number;
  musicPlaying: boolean;
  musicMuted: boolean;
  onClose: () => void;
  onUpdateVideo: (patch: Partial<VideoSettings>) => void;
  onApplyPreset: (preset: GraphicsPreset) => void;
  onUpdateCosmetics: (patch: Partial<CosmeticSettings>) => void;
  onUpdateCheats: (patch: Partial<CheatSettings>) => void;
  onOpenGooglium: () => void;
  onToggleCamera: () => void;
  onToggleShiftLock: () => void;
  onToggleMute: () => void;
  onGoHub: () => void;
  onStartMinigame: (
    game: 'splash' | 'slip' | 'prison' | 'bedfights',
    variant?: BedfightsVariant
  ) => void;
  onResetCheckpoint: () => void;
  onNewRandomSeed: () => void;
  onSelectMusicTrack: (idx: number) => void;
  onToggleMusicPlaying: () => void;
  onToggleMusicMute: () => void;
  onAddMusicTrack: (track: MusicTrack) => void;
  onRemoveMusicTrack: (id: string) => void;
}

const ToggleRow: React.FC<{
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, description, checked, onChange }) => (
  <button
    type="button"
    onClick={() => onChange(!checked)}
    className={`flex items-center justify-between gap-4 border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
      checked
        ? 'border-sky-400/45 bg-sky-500/12'
        : 'border-white/8 bg-[#0f131b] hover:bg-white/5'
    }`}
  >
    <div className="min-w-0">
      <div className="text-xs font-bold text-white">{label}</div>
      <div className="text-[11px] text-slate-400">{description}</div>
    </div>
    <span
      className={`px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider shrink-0 border ${
        checked
          ? 'border-sky-400/60 bg-sky-500 text-slate-950'
          : 'border-white/15 bg-slate-800 text-slate-400'
      }`}
    >
      {checked ? 'ON' : 'OFF'}
    </span>
  </button>
);

export const LunarMenu: React.FC<LunarMenuProps> = ({
  open,
  initialTab,
  hud,
  video,
  cosmetics,
  cheats,
  musicTracks,
  musicIndex,
  musicPlaying,
  musicMuted,
  onClose,
  onUpdateVideo,
  onApplyPreset,
  onUpdateCosmetics,
  onUpdateCheats,
  onOpenGooglium,
  onToggleCamera,
  onToggleShiftLock,
  onToggleMute,
  onGoHub,
  onStartMinigame,
  onResetCheckpoint,
  onNewRandomSeed,
  onSelectMusicTrack,
  onToggleMusicPlaying,
  onToggleMusicMute,
  onAddMusicTrack,
  onRemoveMusicTrack,
}) => {
  const [tab, setTab] = useState<LunarTab>(initialTab);
  const [skinError, setSkinError] = useState<string | null>(null);
  const [capeError, setCapeError] = useState<string | null>(null);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const skinFileRef = useRef<HTMLInputElement | null>(null);
  const capeFileRef = useRef<HTMLInputElement | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  // Crisp pixelated front-face preview of the plain default skin
  const defaultSkinPreview = useMemo(() => renderSkinPreviewDataUrl(paintDefaultSkin()), []);

  if (!open) return null;

  const handleUploadSkin = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        if (img.width !== 64 || img.height !== 64) {
          setSkinError('Skin PNG must be exactly 64×64 pixels.');
          return;
        }
        setSkinError(null);
        // Auto-detect slim arms using pixel (54,20) alpha == 0
        const tmp = document.createElement('canvas');
        tmp.width = 64;
        tmp.height = 64;
        const ctx = tmp.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const isSlim = ctx.getImageData(54, 20, 1, 1).data[3] === 0;
        onUpdateCosmetics({
          customSkinDataUrl: dataUrl,
          slimArms: isSlim,
        });
      };
      img.onerror = () => setSkinError('Could not read image file.');
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleUploadCape = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const ratio = img.width / Math.max(1, img.height);
        if (Math.abs(ratio - 2) > 0.05) {
          setCapeError('Cape PNG must use standard 64×32 layout (2:1 aspect ratio).');
          return;
        }
        setCapeError(null);
        onUpdateCosmetics({ customCapeDataUrl: dataUrl });
      };
      img.onerror = () => setCapeError('Could not read cape image file.');
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const navItems: { id: LunarTab; label: string; icon: React.ReactNode }[] = [
    { id: 'quick', label: 'Mods', icon: <SlidersHorizontal className="h-4 w-4" /> },
    { id: 'video', label: 'Video', icon: <Monitor className="h-4 w-4" /> },
    { id: 'cosmetics', label: 'Cosmetics', icon: <Palette className="h-4 w-4" /> },
    { id: 'skins', label: 'Skins', icon: <Shirt className="h-4 w-4" /> },
    { id: 'music', label: 'Music (YT)', icon: <Music className="h-4 w-4" /> },
  ];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#05070a]/72 p-4">
      <div className="flex h-[min(600px,90vh)] w-[min(920px,96vw)] overflow-hidden border border-white/12 bg-[#0b0d12] shadow-2xl">
        {/* Left Lunar Client Sidebar */}
        <aside className="flex w-44 sm:w-52 shrink-0 flex-col border-r border-white/8 bg-[#080a0f]">
          <div className="flex items-center gap-2.5 border-b border-white/8 px-4 py-4">
            <div className="flex h-8 w-8 items-center justify-center border border-sky-400/45 bg-sky-500/15">
              <Moon className="h-4 w-4 text-sky-300 fill-sky-300/30" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-extrabold tracking-wide text-white truncate">
                BLOCKRUN
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-sky-300/80">
                Client Menu
              </div>
            </div>
          </div>

          <nav className="flex flex-1 flex-col gap-1 p-2.5 overflow-y-auto">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 border px-3 py-2.5 text-xs font-bold tracking-wide transition-colors cursor-pointer ${
                    active
                      ? 'border-sky-400/45 bg-sky-500/15 text-white'
                      : 'border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-100'
                  }`}
                >
                  <span className={active ? 'text-sky-300' : 'text-slate-500'}>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className="my-2 border-t border-white/8" />

            {/* Googlium V2 Cheats GUI shortcut button with attached icon */}
            <button
              type="button"
              onClick={onOpenGooglium}
              className={`flex items-center gap-2.5 border px-3 py-2 text-xs font-bold tracking-wide transition-colors cursor-pointer ${
                cheats.enabled
                  ? 'border-[#d0bcff]/60 bg-[#6750a4]/25 text-[#eaddff] hover:bg-[#6750a4]/35'
                  : 'border-white/10 bg-[#0f131b] text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <img
                src={GOOGLIUM_ICON_URL}
                alt="Googlium V2"
                className="h-5 w-5 object-contain shrink-0"
              />
              <span className="truncate">Googlium V2</span>
            </button>
          </nav>

          {/* In-app PWA Install section */}
          <div className="flex flex-col gap-2 border-t border-white/8 p-3">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                className="flex w-full items-center justify-center gap-1.5 border border-emerald-400/50 bg-emerald-500 px-3 py-2 text-[11px] font-extrabold uppercase tracking-wide text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install App</span>
              </button>
            )}
            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setShowIOSGuide((p) => !p)}
                className="flex w-full items-center justify-center gap-1.5 border border-white/15 bg-white/5 px-3 py-2 text-[11px] font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install iOS</span>
              </button>
            )}
            {showIOSGuide && (
              <div className="border border-white/10 bg-[#0f131b] p-2 text-[10px] leading-relaxed text-slate-300">
                Tap <strong>Share</strong> in Safari, then choose <strong>Add to Home Screen</strong>.
              </div>
            )}
            <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-500">
              <span>{hud.fps} FPS</span>
              <span>{hud.mode === 'hub' ? 'Sky Lobby' : `Block ${hud.stage}`}</span>
            </div>
          </div>
        </aside>

        {/* Right Main Content Panel */}
        <section className="flex flex-1 flex-col min-w-0">
          <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
            <div>
              <h2 className="font-display text-base font-extrabold uppercase tracking-wider text-white">
                {navItems.find((n) => n.id === tab)?.label}
              </h2>
              <p className="text-[11px] text-slate-400">
                {tab === 'quick' && 'Toggle controls, audio, camera perspective, cheats, and course actions.'}
                {tab === 'video' && 'Tune performance, render distance, shadows, and field of view.'}
                {tab === 'cosmetics' && 'Optional rig layers, Fresh Moves eyes, and custom 64×32 cape upload.'}
                {tab === 'skins' && 'Use the clean default skin or upload your own 64×64 PNG skin.'}
                {tab === 'music' && 'Play YouTube audio, playlists, or custom links while you jump.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close client menu"
              className="flex h-8 w-8 items-center justify-center border border-white/12 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            {/* TAB: MODS / QUICK CONTROLS */}
            {tab === 'quick' && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={onToggleCamera}
                    className={`flex items-center justify-between border px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      hud.cameraMode === 'first'
                        ? 'border-sky-400/50 bg-sky-500/15'
                        : 'border-white/10 bg-[#0f131b] hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Eye className="h-4 w-4 text-sky-300" />
                      <div>
                        <div className="text-xs font-bold text-white">Camera Perspective</div>
                        <div className="text-[11px] text-slate-400">Hotkey: V / F5 · Scroll Zoom</div>
                      </div>
                    </div>
                    <span className="border border-white/15 bg-black/30 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                      {hud.cameraMode === 'third'
                        ? '3rd Back'
                        : hud.cameraMode === 'front'
                          ? 'Front Face'
                          : '1st Person'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleShiftLock}
                    className={`flex items-center justify-between border px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      hud.shiftLockActive
                        ? 'border-emerald-400/50 bg-emerald-500/15'
                        : 'border-white/10 bg-[#0f131b] hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Lock className="h-4 w-4 text-emerald-300" />
                      <div>
                        <div className="text-xs font-bold text-white">Roblox ShiftLock</div>
                        <div className="text-[11px] text-slate-400">Hotkey: Right-Click</div>
                      </div>
                    </div>
                    <span className="border border-white/15 bg-black/30 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                      {hud.shiftLockActive ? 'Locked' : 'Free'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleMute}
                    className={`flex items-center justify-between border px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      !hud.muted
                        ? 'border-sky-400/50 bg-sky-500/15'
                        : 'border-white/10 bg-[#0f131b] hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {hud.muted ? (
                        <VolumeX className="h-4 w-4 text-slate-400" />
                      ) : (
                        <Volume2 className="h-4 w-4 text-sky-300" />
                      )}
                      <div>
                        <div className="text-xs font-bold text-white">Game Audio (SFX)</div>
                        <div className="text-[11px] text-slate-400">Hotkey: M</div>
                      </div>
                    </div>
                    <span className="border border-white/15 bg-black/30 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                      {hud.muted ? 'Muted' : 'ON'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdateVideo({ showFps: !video.showFps })}
                    className={`flex items-center justify-between border px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      video.showFps
                        ? 'border-sky-400/50 bg-sky-500/15'
                        : 'border-white/10 bg-[#0f131b] hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Monitor className="h-4 w-4 text-sky-300" />
                      <div>
                        <div className="text-xs font-bold text-white">FPS Counter HUD</div>
                        <div className="text-[11px] text-slate-400">Show live framerate</div>
                      </div>
                    </div>
                    <span className="border border-white/15 bg-black/30 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                      {video.showFps ? 'ON' : 'OFF'}
                    </span>
                  </button>
                </div>

                {/* Allow Cheats in Runs toggle + Googlium V2 GUI launcher */}
                <div className="flex flex-wrap items-center justify-between gap-3 border border-[#6750a4]/50 bg-[#181326] p-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={GOOGLIUM_ICON_URL}
                      alt="Googlium V2"
                      className="h-9 w-9 object-contain shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#eaddff]">
                        <span>Allow Cheats in Runs (Googlium V2)</span>
                        {cheats.enabled && (
                          <ShieldAlert className="h-3.5 w-3.5 text-[#ffd8e4]" />
                        )}
                      </div>
                      <div className="text-[11px] text-[#cac4d0]">
                        Off by default. Turning on pauses Best Block records for the run.
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateCheats({ enabled: !cheats.enabled })}
                      className={`border px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider cursor-pointer ${
                        cheats.enabled
                          ? 'border-[#d0bcff] bg-[#6750a4] text-white'
                          : 'border-white/20 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {cheats.enabled ? 'Cheats: ON' : 'Cheats: OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={onOpenGooglium}
                      className="border border-[#d0bcff]/60 bg-[#eaddff] px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#21005d] hover:bg-[#d0bcff] cursor-pointer"
                    >
                      Open GUI (G)
                    </button>
                  </div>
                </div>

                <div className="mt-1 border-t border-white/8 pt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onResetCheckpoint();
                      onClose();
                    }}
                    className="flex items-center gap-2 border border-white/12 bg-[#0f131b] px-4 py-2 text-xs font-bold text-white hover:bg-white/10 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{hud.mode === 'hub' ? 'Respawn at Spawn' : 'Reset Checkpoint'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onNewRandomSeed();
                      onClose();
                    }}
                    className="flex items-center gap-2 border border-emerald-400/40 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>New Random Course</span>
                  </button>
                  {hud.mode !== 'hub' && (
                    <button
                      type="button"
                      onClick={() => {
                        onGoHub();
                        onClose();
                      }}
                      className="flex items-center gap-2 border border-white/12 bg-[#0f131b] px-4 py-2 text-xs font-bold text-slate-200 hover:bg-white/10 cursor-pointer"
                    >
                      <Home className="h-3.5 w-3.5" />
                      <span>Return to Hub</span>
                    </button>
                  )}
                </div>

                {/* Minigames Quick Launcher (also accessible via Hub portals!) */}
                <div className="border border-white/10 bg-[#0f131b] p-3.5">
                  <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Minigames (Also in Sky Lobby Portals)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onStartMinigame('splash');
                        onClose();
                      }}
                      className="border border-cyan-400/35 bg-cyan-500/12 px-3 py-2 text-left hover:bg-cyan-500/22 cursor-pointer"
                    >
                      <div className="text-xs font-bold text-cyan-200">Don't Splash</div>
                      <div className="text-[10px] text-slate-400">Poolrooms · Find 3 Valves</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartMinigame('slip');
                        onClose();
                      }}
                      className="border border-rose-400/35 bg-rose-500/12 px-3 py-2 text-left hover:bg-rose-500/22 cursor-pointer"
                    >
                      <div className="text-xs font-bold text-rose-200">Don't Slip</div>
                      <div className="text-[10px] text-slate-400">Iron Bars · Water Monster</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartMinigame('prison');
                        onClose();
                      }}
                      className="border border-amber-400/35 bg-amber-500/12 px-3 py-2 text-left hover:bg-amber-500/22 cursor-pointer"
                    >
                      <div className="text-xs font-bold text-amber-200">Prison Escape</div>
                      <div className="text-[10px] text-slate-400">Max Security · 2 Cops</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartMinigame('bedfights', 'solo');
                        onClose();
                      }}
                      className="border border-rose-400/35 bg-rose-500/12 px-3 py-2 text-left hover:bg-rose-500/22 cursor-pointer"
                    >
                      <div className="text-xs font-bold text-rose-200">BedFights Solo</div>
                      <div className="text-[10px] text-slate-400">1v1 · Break Red Bed</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartMinigame('bedfights', 'duo');
                        onClose();
                      }}
                      className="border border-orange-400/35 bg-orange-500/12 px-3 py-2 text-left hover:bg-orange-500/22 cursor-pointer"
                    >
                      <div className="text-xs font-bold text-orange-200">BedFights Duo</div>
                      <div className="text-[10px] text-slate-400">2v2 · Team Bridge Fight</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartMinigame('bedfights', 'triplet');
                        onClose();
                      }}
                      className="border border-purple-400/35 bg-purple-500/12 px-3 py-2 text-left hover:bg-purple-500/22 cursor-pointer"
                    >
                      <div className="text-xs font-bold text-purple-200">BedFights Triplet</div>
                      <div className="text-[10px] text-slate-400">3v3 · Big Bridge Battle</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartMinigame('bedfights', '4v4v4');
                        onClose();
                      }}
                      className="border border-emerald-400/35 bg-emerald-500/12 px-3 py-2 text-left hover:bg-emerald-500/22 cursor-pointer"
                    >
                      <div className="text-xs font-bold text-emerald-200">BedFights 4v4v4</div>
                      <div className="text-[10px] text-slate-400">Blue vs Red vs Green</div>
                    </button>
                  </div>
                </div>

                <div className="mt-1 border border-white/8 bg-[#0f131b] px-4 py-3 text-[11px] text-slate-400 leading-relaxed">
                  <span className="font-bold text-slate-200">Hotkeys:</span> WASD Move · Space Hold to Jump · Click / F Attack (BedFights) · Scroll Zoom · V / F5 Back/Face/1st · Right-Click ShiftLock · R Respawn · M Audio · G Googlium V2 · <span className="text-sky-300 font-semibold">Right Shift / Esc</span> Client Menu
                </div>
              </div>
            )}

            {/* TAB: VIDEO SETTINGS */}
            {tab === 'video' && (
              <div className="flex flex-col gap-4">
                <div>
                  <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Camera Style
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'default', label: 'Game Camera', desc: 'Smooth orbit' },
                        { id: 'minecraft', label: 'Minecraft', desc: 'Instant F5 lock' },
                        { id: 'roblox', label: 'Roblox Follow', desc: 'Auto-follow + zoom' },
                      ] as { id: CameraStyle; label: string; desc: string }[]
                    ).map((cs) => (
                      <button
                        key={cs.id}
                        type="button"
                        onClick={() => onUpdateVideo({ cameraStyle: cs.id })}
                        className={`border p-2.5 text-left cursor-pointer transition-colors ${
                          video.cameraStyle === cs.id
                            ? 'border-sky-400 bg-sky-500/20 text-white'
                            : 'border-white/10 bg-[#0f131b] text-slate-400 hover:text-white'
                        }`}
                      >
                        <div className="text-xs font-bold">{cs.label}</div>
                        <div className="text-[10px] text-slate-400">{cs.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Graphics Preset
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(['low', 'medium', 'high', 'ultra'] as GraphicsPreset[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onApplyPreset(p)}
                        className={`border py-2 text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                          video.preset === p
                            ? 'border-sky-400 bg-sky-500/20 text-white'
                            : 'border-white/10 bg-[#0f131b] text-slate-400 hover:text-white'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border border-white/8 bg-[#0f131b] p-4">
                  <label className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-white">Render Distance</span>
                      <span className="font-mono-num text-sky-300">{video.renderDistance}m</span>
                    </div>
                    <input
                      type="range"
                      min={45}
                      max={150}
                      step={5}
                      value={video.renderDistance}
                      onChange={(e) =>
                        onUpdateVideo({ renderDistance: Number(e.target.value) })
                      }
                      className="accent-sky-400 cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-white">Field of View (FOV)</span>
                      <span className="font-mono-num text-sky-300">{video.fov}°</span>
                    </div>
                    <input
                      type="range"
                      min={55}
                      max={95}
                      step={1}
                      value={video.fov}
                      onChange={(e) => onUpdateVideo({ fov: Number(e.target.value) })}
                      className="accent-sky-400 cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 sm:col-span-2">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-white">Resolution Scale</span>
                      <span className="font-mono-num text-sky-300">
                        {Math.round(video.resolutionScale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.1}
                      value={video.resolutionScale}
                      onChange={(e) =>
                        onUpdateVideo({ resolutionScale: Number(e.target.value) })
                      }
                      className="accent-sky-400 cursor-pointer"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <ToggleRow
                    label="Dynamic Shadows"
                    description="Directional sun shadow maps"
                    checked={video.shadows}
                    onChange={(v) => onUpdateVideo({ shadows: v })}
                  />
                  <ToggleRow
                    label="Horizon Fog"
                    description="Atmospheric distance blend"
                    checked={video.fogEnabled}
                    onChange={(v) => onUpdateVideo({ fogEnabled: v })}
                  />
                  <ToggleRow
                    label="Blocky Clouds"
                    description="Voxel cloud layer overhead"
                    checked={video.clouds}
                    onChange={(v) => onUpdateVideo({ clouds: v })}
                  />
                  <ToggleRow
                    label="Particles"
                    description="Jump bursts & collectible sparks"
                    checked={video.particles}
                    onChange={(v) => onUpdateVideo({ particles: v })}
                  />
                </div>

                {/* Shaders (WASM Engine — requires page refresh to switch renderer) */}
                <div className="border border-sky-400/30 bg-[#0f131b] p-3.5 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="mt-0.5 flex h-7 w-7 items-center justify-center border border-sky-400/30 bg-sky-500/15 text-sky-300 shrink-0">
                        <Sparkles className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 text-xs font-bold text-white">
                          <span>Shaders (WASM)</span>
                          <span className="border border-sky-400/35 bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-sky-300">
                            {hud.wasmShadersActive ? 'WASM Active' : 'Standard'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Upgrades every level with sun disc glow, rim lighting, soft 2K shadows &amp; water shaders
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateVideo({ shaders: !video.shaders })}
                      className={`h-6 w-11 shrink-0 border transition-colors cursor-pointer relative ${
                        video.shaders
                          ? 'border-sky-400 bg-sky-500/35'
                          : 'border-white/15 bg-black/50'
                      }`}
                    >
                      <span
                        className={`block h-4 w-4 transition-transform ${
                          video.shaders
                            ? 'translate-x-5.5 bg-sky-300'
                            : 'translate-x-1 bg-slate-500'
                        }`}
                      />
                    </button>
                  </div>

                  {video.shaders !== hud.wasmShadersActive && (
                    <div className="flex items-center justify-between gap-3 border border-amber-400/40 bg-amber-500/12 px-3 py-2">
                      <span className="text-[11px] font-semibold text-amber-200">
                        Refresh required to switch renderer to{' '}
                        {video.shaders ? 'WASM Shaders' : 'Standard'}.
                      </span>
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="flex items-center gap-1.5 bg-amber-400 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-950 hover:bg-amber-300 cursor-pointer shrink-0"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Refresh Now</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: COSMETICS (no preset cosmetics, no hats, no trails — only toggles + custom 64x32 cape upload) */}
            {tab === 'cosmetics' && (
              <div className="flex flex-col gap-4">
                <div>
                  <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Optional Rig Features (Off by Default)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <ToggleRow
                      label="Fresh Moves Eyes"
                      description="Animated blinking eyes with gaze tracking"
                      checked={cosmetics.freshMovesEyes}
                      onChange={(v) => onUpdateCosmetics({ freshMovesEyes: v })}
                    />
                    <ToggleRow
                      label="3D Skin Layers"
                      description="Raised mini-voxel blocks on painted outer pixels"
                      checked={cosmetics.layer3d}
                      onChange={(v) => onUpdateCosmetics({ layer3d: v })}
                    />
                    <ToggleRow
                      label="Outer Layer"
                      description="Show skin overlay layer (hat/jacket/sleeves)"
                      checked={cosmetics.outerLayer}
                      onChange={(v) => onUpdateCosmetics({ outerLayer: v })}
                    />
                    <ToggleRow
                      label="Slim Arms (3px)"
                      description="Narrow 3px arm model geometry"
                      checked={cosmetics.slimArms}
                      onChange={(v) => onUpdateCosmetics({ slimArms: v })}
                    />
                  </div>
                </div>

                {/* Custom Cape PNG Upload (64×32 standard UV layout) */}
                <div>
                  <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Custom Cape (64×32 PNG)
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-[#0f131b] p-3.5">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">
                        {cosmetics.customCapeDataUrl ? 'Custom Cape Equipped' : 'No Cape Equipped'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Upload your own standard 64×32 cape PNG (2:1 layout). No built-in presets.
                      </div>
                    </div>
                    <input
                      ref={capeFileRef}
                      type="file"
                      accept="image/png"
                      className="hidden"
                      onChange={handleUploadCape}
                    />
                    <div className="flex items-center gap-2">
                      {cosmetics.customCapeDataUrl && (
                        <button
                          type="button"
                          onClick={() => onUpdateCosmetics({ customCapeDataUrl: null })}
                          className="flex items-center gap-1.5 border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => capeFileRef.current?.click()}
                        className="flex items-center gap-2 border border-sky-400/50 bg-sky-500/20 px-4 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/30 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Upload Cape PNG</span>
                      </button>
                    </div>
                  </div>
                  {capeError && <div className="mt-2 text-xs text-amber-300">{capeError}</div>}
                </div>
              </div>
            )}

            {/* TAB: SKINS (only Default Skin + Custom 64×64 PNG upload) */}
            {tab === 'skins' && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-[#0f131b] p-3.5">
                  <div>
                    <div className="text-xs font-bold text-white">Upload Custom Skin PNG</div>
                    <div className="text-[11px] text-slate-400">
                      Supports standard 64×64 PNG skins (auto-detects slim 3px arms).
                    </div>
                  </div>
                  <input
                    ref={skinFileRef}
                    type="file"
                    accept="image/png"
                    className="hidden"
                    onChange={handleUploadSkin}
                  />
                  <div className="flex items-center gap-2">
                    {cosmetics.customSkinDataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCosmetics({ customSkinDataUrl: null, slimArms: false })
                        }
                        className="flex items-center gap-1.5 border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset to Default</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => skinFileRef.current?.click()}
                      className="flex items-center gap-2 border border-sky-400/50 bg-sky-500/20 px-4 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/30 cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Choose PNG</span>
                    </button>
                  </div>
                </div>
                {skinError && <div className="text-xs text-amber-300">{skinError}</div>}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCosmetics({ customSkinDataUrl: null, slimArms: false })
                    }
                    className={`flex items-center gap-3 border p-3.5 text-left transition-colors cursor-pointer ${
                      !cosmetics.customSkinDataUrl
                        ? 'border-sky-400 bg-sky-500/18'
                        : 'border-white/10 bg-[#0f131b] hover:bg-white/5'
                    }`}
                  >
                    <img
                      src={defaultSkinPreview}
                      alt="Default Skin"
                      className="h-12 w-12 border border-white/20 shrink-0"
                      style={{ imageRendering: 'pixelated' }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-white">Default Skin</div>
                      <div className="text-[10px] text-slate-400">
                        Original plain rig skin (Classic 4px)
                      </div>
                    </div>
                  </button>

                  {cosmetics.customSkinDataUrl && (
                    <div className="flex items-center gap-3 border border-sky-400 bg-sky-500/18 p-3.5">
                      <div className="flex h-12 w-12 items-center justify-center border border-sky-400/35 bg-sky-500/15 text-sky-300 shrink-0 text-[10px] font-bold">
                        PNG
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-white">Custom Skin</div>
                        <div className="text-[10px] text-slate-400">
                          64×64 Uploaded · {cosmetics.slimArms ? 'Slim (3px)' : 'Classic (4px)'}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: YOUTUBE MUSIC PLAYER */}
            {tab === 'music' && (
              <YouTubeMusicPlayer
                tracks={musicTracks}
                currentIndex={musicIndex}
                playing={musicPlaying}
                muted={musicMuted}
                onSelectTrack={onSelectMusicTrack}
                onTogglePlaying={onToggleMusicPlaying}
                onToggleMute={onToggleMusicMute}
                onAddTrack={onAddMusicTrack}
                onRemoveTrack={onRemoveMusicTrack}
              />
            )}
          </div>

          <footer className="flex items-center justify-between border-t border-white/8 bg-[#080a0f] px-5 py-3">
            <span className="text-[11px] text-slate-500">
              Press <span className="font-semibold text-slate-300">Right Shift</span> or{' '}
              <span className="font-semibold text-slate-300">Esc</span> anytime to close
            </span>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 bg-sky-500 px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-950 hover:bg-sky-400 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-slate-950" />
              <span>Resume</span>
            </button>
          </footer>
        </section>
      </div>
    </div>
  );
};
