import React, { useMemo, useState } from 'react';
import {
  Disc3,
  Plus,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';

export interface MusicTrack {
  id: string;
  title: string;
  embedId: string;
  isPlaylist?: boolean;
}

export const DEFAULT_TRACKS: MusicTrack[] = [
  { id: 'lofi-1', title: 'Lofi Hip Hop Radio (Chill)', embedId: 'jfKfPfyJRdk' },
  { id: 'mc-1', title: 'Minecraft Calm Piano & Synth', embedId: 'Dg0IjOzopYU' },
  { id: 'synth-1', title: 'Synthwave Focus Mix', embedId: '4xDzrJKXOOY' },
];

export function parseYouTubeInput(raw: string): { embedId: string; isPlaylist: boolean } | null {
  const input = raw.trim();
  if (!input) return null;

  try {
    if (input.includes('youtube.com') || input.includes('youtu.be')) {
      const url = new URL(input.startsWith('http') ? input : `https://${input}`);
      const list = url.searchParams.get('list');
      const v = url.searchParams.get('v');
      if (v) return { embedId: v, isPlaylist: false };
      if (list) return { embedId: list, isPlaylist: true };
      if (url.hostname.includes('youtu.be')) {
        const id = url.pathname.replace('/', '').split('/')[0];
        if (id) return { embedId: id, isPlaylist: false };
      }
      const embedMatch = url.pathname.match(/\/embed\/([^/?]+)/);
      if (embedMatch?.[1]) return { embedId: embedMatch[1], isPlaylist: false };
      const shortsMatch = url.pathname.match(/\/shorts\/([^/?]+)/);
      if (shortsMatch?.[1]) return { embedId: shortsMatch[1], isPlaylist: false };
    }
  } catch {
    // Fall through to raw ID check
  }

  // Raw 11-char video ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) {
    return { embedId: input, isPlaylist: false };
  }
  return null;
}

interface YouTubeMusicPlayerProps {
  tracks: MusicTrack[];
  currentIndex: number;
  playing: boolean;
  muted: boolean;
  onSelectTrack: (idx: number) => void;
  onTogglePlaying: () => void;
  onToggleMute: () => void;
  onAddTrack: (track: MusicTrack) => void;
  onRemoveTrack: (id: string) => void;
}

export const YouTubeMusicPlayer: React.FC<YouTubeMusicPlayerProps> = ({
  tracks,
  currentIndex,
  playing,
  muted,
  onSelectTrack,
  onTogglePlaying,
  onToggleMute,
  onAddTrack,
  onRemoveTrack,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const currentTrack = tracks[currentIndex] ?? null;

  const embedUrl = useMemo(() => {
    if (!currentTrack || !playing) return null;
    const base = currentTrack.isPlaylist
      ? `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(currentTrack.embedId)}`
      : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(currentTrack.embedId)}`;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}autoplay=1&rel=0&modestbranding=1${muted ? '&mute=1' : ''}`;
  }, [currentTrack, playing, muted]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseYouTubeInput(urlInput);
    if (!parsed) {
      setError('Paste a valid YouTube link or 11-character video ID.');
      return;
    }
    setError(null);
    const label = titleInput.trim() || `Custom Track ${tracks.length + 1}`;
    onAddTrack({
      id: `yt-${Date.now()}`,
      title: label,
      embedId: parsed.embedId,
      isPlaylist: parsed.isPlaylist,
    });
    setUrlInput('');
    setTitleInput('');
  };

  const prev = () => {
    if (tracks.length === 0) return;
    onSelectTrack((currentIndex - 1 + tracks.length) % tracks.length);
  };

  const next = () => {
    if (tracks.length === 0) return;
    onSelectTrack((currentIndex + 1) % tracks.length);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 border border-white/10 bg-[#0f131b] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Disc3 className={`h-4 w-4 shrink-0 text-sky-400 ${playing ? 'animate-spin' : ''}`} style={{ animationDuration: '5s' }} />
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-white">
                {currentTrack ? currentTrack.title : 'No track selected'}
              </div>
              <div className="text-[10px] text-slate-400">
                {playing ? 'Now playing via YouTube' : 'Stopped — press Play to listen'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={prev}
              title="Previous track"
              className="flex h-8 w-8 items-center justify-center border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onTogglePlaying}
              className={`h-8 border px-3 text-[11px] font-bold uppercase tracking-wide cursor-pointer ${
                playing
                  ? 'border-sky-400/50 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30'
                  : 'border-emerald-400/50 bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              }`}
            >
              {playing ? 'Stop' : 'Play'}
            </button>
            <button
              type="button"
              onClick={next}
              title="Next track"
              className="flex h-8 w-8 items-center justify-center border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? 'Unmute player' : 'Mute player'}
              className="flex h-8 w-8 items-center justify-center border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Interactive embedded preview (keeps playing cleanly when menu closes via mounted hidden iframe in App) */}
        <div className="mt-1 aspect-video w-full overflow-hidden border border-white/10 bg-black flex items-center justify-center">
          {embedUrl ? (
            <iframe
              key={embedUrl}
              src={embedUrl}
              title={currentTrack?.title ?? 'YouTube Music Player'}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              className="h-full w-full border-0"
            />
          ) : (
            <div className="px-4 text-center text-xs text-slate-400">
              Press <span className="font-semibold text-white">Play</span> or pick a track below to load YouTube audio.
            </div>
          )}
        </div>
      </div>

      {/* Add any YouTube video or playlist URL */}
      <form onSubmit={handleAdd} className="flex flex-col gap-2 border border-white/10 bg-[#0f131b] p-3">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
          Add YouTube URL or Playlist
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://youtube.com/watch?v=... or ID"
            className="min-w-0 flex-1 border border-white/12 bg-[#090b0f] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <input
            type="text"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="Label (optional)"
            className="w-full sm:w-36 border border-white/12 bg-[#090b0f] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <button
            type="submit"
            className="flex items-center justify-center gap-1 border border-sky-400/50 bg-sky-500/20 px-3 py-1.5 text-xs font-bold text-sky-200 hover:bg-sky-500/30 cursor-pointer shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </div>
        {error && <div className="text-[11px] text-amber-300">{error}</div>}
      </form>

      {/* Queue list */}
      <div className="flex flex-col gap-1">
        <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Playlist ({tracks.length})
        </div>
        {tracks.map((t, idx) => {
          const active = idx === currentIndex;
          return (
            <div
              key={t.id}
              className={`flex items-center justify-between gap-2 border px-3 py-2 text-xs transition-colors ${
                active
                  ? 'border-sky-400/50 bg-sky-500/15 text-white'
                  : 'border-white/8 bg-[#0f131b] text-slate-300 hover:bg-white/5'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectTrack(idx)}
                className="flex flex-1 items-center gap-2 text-left min-w-0 cursor-pointer"
              >
                <span className="font-mono-num text-[10px] text-slate-400 w-4 shrink-0">
                  {idx + 1}
                </span>
                <span className="truncate font-medium">{t.title}</span>
                {t.isPlaylist && (
                  <span className="border border-white/15 px-1 text-[9px] uppercase text-slate-400">
                    List
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => onRemoveTrack(t.id)}
                title="Remove track"
                className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
