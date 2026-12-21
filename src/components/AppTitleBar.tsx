import React from 'react';
import { Moon, Home, SlidersHorizontal } from 'lucide-react';

interface AppTitleBarProps {
  visible: boolean;
  isWco: boolean;
  modeLabel: string;
  fps: number;
  onOpenMenu: () => void;
  onGoHub: () => void;
  isInCourse: boolean;
}

/**
 * Custom Lunar Client-styled draggable title bar rendered when installed as a PWA
 * (supports Window Controls Overlay env(titlebar-area-*) and standalone app mode).
 */
export const AppTitleBar: React.FC<AppTitleBarProps> = ({
  visible,
  isWco,
  modeLabel,
  fps,
  onOpenMenu,
  onGoHub,
  isInCourse,
}) => {
  if (!visible) return null;

  return (
    <header
      className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between border-b border-white/10 bg-[#0b0d12] text-slate-200 select-none"
      style={{
        height: isWco ? 'env(titlebar-area-height, 34px)' : '34px',
        paddingLeft: isWco ? 'calc(env(titlebar-area-x, 0px) + 12px)' : '12px',
        paddingRight: isWco
          ? 'calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw) + 10px)'
          : '10px',
        WebkitAppRegion: 'drag',
      } as React.CSSProperties}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex h-5 w-5 items-center justify-center rounded-sm bg-sky-500/20 border border-sky-400/40 shrink-0">
          <Moon className="h-3 w-3 text-sky-300 fill-sky-300/30" />
        </div>
        <span className="font-display text-xs font-bold tracking-wide text-white truncate">
          BLOCKRUN
        </span>
        <span className="text-[10px] font-medium uppercase tracking-widest text-sky-300/85 border border-sky-400/25 bg-sky-500/10 px-1.5 py-0.5 whitespace-nowrap">
          {modeLabel}
        </span>
      </div>

      <div
        className="flex items-center gap-2"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <span className="hidden sm:inline font-mono-num text-[10px] text-slate-400">
          {fps} FPS
        </span>
        {isInCourse && (
          <button
            type="button"
            onClick={onGoHub}
            className="flex h-6 items-center gap-1 border border-white/10 bg-white/5 px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <Home className="h-3 w-3" />
            <span>Hub</span>
          </button>
        )}
        <button
          type="button"
          onClick={onOpenMenu}
          className="flex h-6 items-center gap-1 border border-sky-400/35 bg-sky-500/15 px-2 text-[10px] font-semibold uppercase tracking-wide text-sky-200 hover:bg-sky-500/25 cursor-pointer"
        >
          <SlidersHorizontal className="h-3 w-3" />
          <span>Client</span>
        </button>
      </div>
    </header>
  );
};
