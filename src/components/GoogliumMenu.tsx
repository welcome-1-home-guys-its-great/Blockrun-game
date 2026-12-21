import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Bolt,
  Box,
  Check,
  Edit3,
  FastForward,
  Menu,
  MoreVertical,
  Move,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import type { CheatSettings, HudSnapshot } from '../game/types';

export type GoogliumTab = 'movement' | 'world' | 'player' | 'config';

interface GoogliumMenuProps {
  open: boolean;
  cheats: CheatSettings;
  hud: HudSnapshot;
  onClose: () => void;
  onUpdateCheats: (patch: Partial<CheatSettings>) => void;
  onSkipNextBlock: () => void;
  onTeleportCheckpoint: () => void;
  onClearScaffold: () => void;
}

/** Exact Material 3 pill toggle switch with white thumb & purple checkmark from Googlium V2 HTML */
const M3Switch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}> = ({ checked, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative h-[34px] w-[56px] shrink-0 rounded-full transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
      checked ? 'bg-[#6750a4]' : 'bg-[#e6e0e9] border-2 border-[#79747e]'
    }`}
  >
    <span
      className={`absolute top-1/2 -translate-y-1/2 flex h-[24px] w-[24px] items-center justify-center rounded-full transition-all ${
        checked ? 'right-[5px] bg-white text-[#6750a4]' : 'left-[4px] bg-[#79747e] text-transparent'
      }`}
    >
      {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
    </span>
  </button>
);

const M3Row: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  control: React.ReactNode;
}> = ({ icon, title, subtitle, control }) => (
  <div className="flex items-center justify-between gap-3 bg-[#fef7ff] px-4 py-3 first:rounded-t-[24px] last:rounded-b-[24px] rounded-[4px]">
    <div className="flex items-center gap-3 min-w-0">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-[#eaddff] text-[#21005d]">
        {icon}
      </span>
      <div className="min-w-0">
        <div className="truncate text-[15px] font-semibold text-[#1d1b20]">{title}</div>
        {subtitle && <div className="truncate text-[12px] text-[#49454f]">{subtitle}</div>}
      </div>
    </div>
    <div className="shrink-0">{control}</div>
  </div>
);

const GOOGLIUM_ICON_URL = '/assets/aistudio/image_f382471d.png';

export const GoogliumMenu: React.FC<GoogliumMenuProps> = ({
  open,
  cheats,
  hud,
  onClose,
  onUpdateCheats,
  onSkipNextBlock,
  onTeleportCheckpoint,
  onClearScaffold,
}) => {
  const [tab, setTab] = useState<GoogliumTab>('movement');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  const normQuery = query.trim().toLowerCase();

  const matches = useMemo(
    () => (text: string) => !normQuery || text.toLowerCase().includes(normQuery),
    [normQuery]
  );

  if (!open) return null;

  const tabMeta: Record<
    GoogliumTab,
    {
      label: string;
      bg: string;
      title: string;
      desc: string;
      icon: React.ReactNode;
    }
  > = {
    movement: {
      label: 'Movement',
      bg: '#eaddff',
      title: 'Adaptive Flight & Speed',
      desc: 'Other clients have modules. We have 4,000 recomposables.',
      icon: <Wind className="h-10 w-10 text-white" />,
    },
    world: {
      label: 'World',
      bg: '#ffd8e4',
      title: 'LazyColumn Scaffold',
      desc: 'Auto-bridge beneath your feet and skip blocks on command.',
      icon: <Box className="h-10 w-10 text-white" />,
    },
    player: {
      label: 'Player',
      bg: '#e8def8',
      title: 'Adaptive Jump & Gravity',
      desc: 'Foldables hit other biomes. Multi-jump ignores physics.',
      icon: <Move className="h-10 w-10 text-white" />,
    },
    config: {
      label: 'Config',
      bg: '#f3edf7',
      title: 'Expressive ClickGUI',
      desc: 'Turn cheats on for your run. Legit best score stays protected.',
      icon: <SlidersHorizontal className="h-10 w-10 text-white" />,
    },
  };

  const current = tabMeta[tab];
  const disabled = !cheats.enabled;

  const navItems: { id: GoogliumTab; icon: React.ReactNode; label: string }[] = [
    { id: 'movement', icon: <Wind className="h-5 w-5" />, label: 'Move' },
    { id: 'world', icon: <Box className="h-5 w-5" />, label: 'World' },
    { id: 'player', icon: <Move className="h-5 w-5" />, label: 'Player' },
    { id: 'config', icon: <Settings className="h-5 w-5" />, label: 'Config' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141218]/65 p-3 sm:p-5"
      style={{ fontFamily: '"Google Sans Flex", "Roboto Flex", Roboto, system-ui, sans-serif' }}
    >
      <div className="flex h-[min(640px,92vh)] w-[min(1020px,96vw)] overflow-hidden rounded-[32px] bg-[#fef7ff] text-[#1d1b20] shadow-2xl border border-[#cac4d0]">
        {/* Left Navigation Rail (exact Googlium V2 HTML aesthetic) */}
        <aside className="flex w-[76px] sm:w-[96px] shrink-0 flex-col items-center gap-4 bg-[#fef7ff] py-5 border-r border-[#e6e0e9]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Googlium V2"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#49454f] hover:bg-[#e8def8] cursor-pointer"
          >
            <Menu className="h-6 w-6" />
          </button>

          {/* Attached Googlium V2 Icon */}
          <div
            className="flex h-14 w-14 items-center justify-center rounded-[18px] bg-[#eaddff] p-1 shadow-sm overflow-hidden"
            title="Googlium V2"
          >
            <img
              src={GOOGLIUM_ICON_URL}
              alt="Googlium V2 icon"
              className="h-full w-full object-contain"
            />
          </div>

          <button
            type="button"
            onClick={() => onUpdateCheats({ enabled: !cheats.enabled })}
            title={cheats.enabled ? 'Disable all cheats' : 'Enable cheats in run'}
            className="flex h-12 w-12 items-center justify-center rounded-[16px] bg-[#6750a4] text-white shadow hover:bg-[#5b4596] cursor-pointer transition-colors"
          >
            <Edit3 className="h-5 w-5" />
          </button>

          <nav className="mt-2 flex flex-col items-center gap-3 flex-1">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className="flex flex-col items-center gap-1 cursor-pointer group"
                >
                  <span
                    className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${
                      active
                        ? 'bg-[#e8def8] text-[#21005d]'
                        : 'text-[#49454f] group-hover:bg-[#f3edf7]'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      active ? 'text-[#1d1b20]' : 'text-[#49454f]'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>

          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
              cheats.enabled
                ? 'bg-[#6750a4] text-white'
                : 'bg-[#e6e0e9] text-[#49454f]'
            }`}
          >
            {cheats.enabled ? 'ON' : 'OFF'}
          </span>
        </aside>

        {/* Right Workspace */}
        <section className="flex flex-1 flex-col min-w-0 bg-[#fef7ff]">
          {/* Top App Bar */}
          <header className="flex items-center gap-3 px-4 sm:px-6 pt-4 pb-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to game"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#1d1b20] hover:bg-[#e8def8] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2.5 mr-auto min-w-0">
              <img
                src={GOOGLIUM_ICON_URL}
                alt=""
                className="h-7 w-7 object-contain shrink-0 hidden sm:block"
              />
              <h2 className="truncate text-[22px] sm:text-[26px] font-extrabold tracking-tight text-[#1d1b20]">
                Googlium V2
              </h2>
              <span className="hidden md:inline-block rounded-[8px] border border-[#79747e] bg-[#e8def8] px-2.5 py-0.5 text-[11px] font-semibold text-[#21005d]">
                Material You
              </span>
              {hud.runTainted && (
                <span className="hidden lg:inline-block rounded-[8px] bg-[#ffd8e4] px-2.5 py-0.5 text-[11px] font-bold text-[#31111d]">
                  Cheated Run
                </span>
              )}
            </div>

            {searchOpen ? (
              <div className="flex items-center gap-1.5 rounded-full border border-[#79747e] bg-[#f3edf7] px-3 py-1">
                <Search className="h-4 w-4 text-[#49454f]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter modules..."
                  autoFocus
                  className="w-28 sm:w-40 bg-transparent text-sm text-[#1d1b20] placeholder:text-[#79747e] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSearchOpen(false);
                  }}
                  aria-label="Clear search"
                  className="text-[#49454f] hover:text-[#1d1b20] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search modules"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#49454f] hover:bg-[#e8def8] cursor-pointer"
              >
                <Search className="h-5 w-5" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="More options"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#49454f] hover:bg-[#e8def8] cursor-pointer"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
          </header>

          {/* Expressive Rounded Sheet Container */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-6">
            <div
              className="grid min-h-full grid-cols-1 lg:grid-cols-12 gap-6 rounded-[32px] p-5 sm:p-7 transition-colors"
              style={{ backgroundColor: current.bg }}
            >
              {/* Left Hero Panel (matches trailer's expressive module cards) */}
              <div className="flex flex-col justify-between gap-5 lg:col-span-5">
                <div>
                  <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-[26px_38px_26px_26px] bg-[#6750a4] shadow-md">
                    {current.icon}
                  </div>
                  <h3 className="text-[32px] sm:text-[38px] font-extrabold leading-[1.03] tracking-tight text-[#1d1b20]">
                    {current.title}
                  </h3>
                  <p className="mt-3 text-[15px] leading-relaxed text-[#49454f]">
                    {current.desc}
                  </p>
                </div>

                {/* Master Cheats Enable Pill Card */}
                <div className="flex items-center justify-between gap-3 rounded-[24px] bg-[#fef7ff] p-4 shadow-sm">
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-[#1d1b20]">
                      Enable Cheats in Run
                    </div>
                    <div className="text-[11px] text-[#49454f]">
                      {cheats.enabled
                        ? 'Best score updates paused for fairness.'
                        : 'Toggle on to activate modules below.'}
                    </div>
                  </div>
                  <M3Switch
                    label="Enable cheats in run"
                    checked={cheats.enabled}
                    onChange={(v) => onUpdateCheats({ enabled: v })}
                  />
                </div>
              </div>

              {/* Right Grouped M3 Rows */}
              <div className="flex flex-col justify-center gap-[3px] lg:col-span-7">
                {tab === 'movement' && (
                  <>
                    {matches('fly flight space ascend') && (
                      <M3Row
                        icon={<Wind className="h-5 w-5" />}
                        title="Fly Mode"
                        subtitle="Hold Space to rise, Shift / C / Ctrl to descend"
                        control={
                          <M3Switch
                            label="Fly Mode"
                            disabled={disabled}
                            checked={cheats.fly}
                            onChange={(v) => onUpdateCheats({ fly: v })}
                          />
                        }
                      />
                    )}
                    {matches('speed boost multiplier fast') && (
                      <M3Row
                        icon={<Bolt className="h-5 w-5" />}
                        title={`Speed Boost · ${cheats.speedMultiplier.toFixed(1)}×`}
                        subtitle="Multiply walk, sprint, and fly speed"
                        control={
                          <div className="flex items-center gap-3">
                            <input
                              type="range"
                              min={1.1}
                              max={3.0}
                              step={0.1}
                              disabled={disabled}
                              value={cheats.speedMultiplier}
                              onChange={(e) =>
                                onUpdateCheats({
                                  speedMultiplier: Number(e.target.value),
                                  speedEnabled: true,
                                })
                              }
                              className="w-20 sm:w-24 accent-[#6750a4] cursor-pointer"
                            />
                            <M3Switch
                              label="Speed Boost"
                              disabled={disabled}
                              checked={cheats.speedEnabled}
                              onChange={(v) => onUpdateCheats({ speedEnabled: v })}
                            />
                          </div>
                        }
                      />
                    )}
                    {matches('auto sprint toggle') && (
                      <M3Row
                        icon={<FastForward className="h-5 w-5" />}
                        title="Auto-Sprint"
                        subtitle="Always run at full sprint velocity"
                        control={
                          <M3Switch
                            label="Auto-Sprint"
                            disabled={disabled}
                            checked={cheats.autoSprint}
                            onChange={(v) => onUpdateCheats({ autoSprint: v })}
                          />
                        }
                      />
                    )}
                  </>
                )}

                {tab === 'world' && (
                  <>
                    {matches('scaffold bridge auto place blocks') && (
                      <M3Row
                        icon={<Box className="h-5 w-5" />}
                        title="Scaffold Bridge"
                        subtitle="Places solid purple blocks beneath you in mid-air"
                        control={
                          <M3Switch
                            label="Scaffold Bridge"
                            disabled={disabled}
                            checked={cheats.scaffold}
                            onChange={(v) => onUpdateCheats({ scaffold: v })}
                          />
                        }
                      />
                    )}
                    {matches('clear scaffold remove blocks') && (
                      <M3Row
                        icon={<Trash2 className="h-5 w-5" />}
                        title="Clear Scaffold Blocks"
                        subtitle="Garbage-collect every placed bridge block"
                        control={
                          <button
                            type="button"
                            onClick={onClearScaffold}
                            className="rounded-full bg-[#e8def8] px-4 py-2 text-[13px] font-bold text-[#21005d] hover:bg-[#d0bcff] cursor-pointer"
                          >
                            Clear
                          </button>
                        }
                      />
                    )}
                    {matches('skip next block teleport') && (
                      <M3Row
                        icon={<ArrowUpRight className="h-5 w-5" />}
                        title="Skip Next Block"
                        subtitle={
                          hud.mode === 'hub'
                            ? 'Enter a course portal to use Skip'
                            : 'Warp onto the next solid block ahead'
                        }
                        control={
                          <button
                            type="button"
                            disabled={disabled || hud.mode === 'hub'}
                            onClick={() => {
                              onSkipNextBlock();
                              onClose();
                            }}
                            className="rounded-full bg-[#6750a4] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#5b4596] disabled:opacity-40 cursor-pointer"
                          >
                            Skip
                          </button>
                        }
                      />
                    )}
                    {matches('teleport checkpoint warp') && (
                      <M3Row
                        icon={<FastForward className="h-5 w-5" />}
                        title="Next Checkpoint"
                        subtitle={
                          hud.mode === 'hub'
                            ? 'Available inside obby runs'
                            : 'Teleport straight to the next checkpoint'
                        }
                        control={
                          <button
                            type="button"
                            disabled={disabled || hud.mode === 'hub'}
                            onClick={() => {
                              onTeleportCheckpoint();
                              onClose();
                            }}
                            className="rounded-full bg-[#6750a4] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#5b4596] disabled:opacity-40 cursor-pointer"
                          >
                            Warp
                          </button>
                        }
                      />
                    )}
                  </>
                )}

                {tab === 'player' && (
                  <>
                    {matches('nofall anti void hazard immunity') && (
                      <M3Row
                        icon={<Shield className="h-5 w-5" />}
                        title="NoFall / Anti-Void"
                        subtitle="Magma immunity & bounce rescue from the void"
                        control={
                          <M3Switch
                            label="NoFall"
                            disabled={disabled}
                            checked={cheats.noFall}
                            onChange={(v) => onUpdateCheats({ noFall: v })}
                          />
                        }
                      />
                    )}
                    {matches('multi jump air infinite') && (
                      <M3Row
                        icon={<Bolt className="h-5 w-5" />}
                        title="Multi-Jump (Air Jump)"
                        subtitle="Press Space again anytime in mid-air"
                        control={
                          <M3Switch
                            label="Multi-Jump"
                            disabled={disabled}
                            checked={cheats.multiJump}
                            onChange={(v) => onUpdateCheats({ multiJump: v })}
                          />
                        }
                      />
                    )}
                    {matches('jump boost height multiplier') && (
                      <M3Row
                        icon={<ArrowUpRight className="h-5 w-5" />}
                        title={`Jump Boost · ${cheats.jumpMultiplier.toFixed(2)}×`}
                        subtitle="Scale upward jump impulse"
                        control={
                          <div className="flex items-center gap-3">
                            <input
                              type="range"
                              min={1.1}
                              max={2.4}
                              step={0.05}
                              disabled={disabled}
                              value={cheats.jumpMultiplier}
                              onChange={(e) =>
                                onUpdateCheats({
                                  jumpMultiplier: Number(e.target.value),
                                  jumpEnabled: true,
                                })
                              }
                              className="w-20 sm:w-24 accent-[#6750a4] cursor-pointer"
                            />
                            <M3Switch
                              label="Jump Boost"
                              disabled={disabled}
                              checked={cheats.jumpEnabled}
                              onChange={(v) => onUpdateCheats({ jumpEnabled: v })}
                            />
                          </div>
                        }
                      />
                    )}
                    {matches('low gravity moon float') && (
                      <M3Row
                        icon={<Move className="h-5 w-5" />}
                        title="Low Gravity"
                        subtitle="38% moon gravity for huge floaty jumps"
                        control={
                          <M3Switch
                            label="Low Gravity"
                            disabled={disabled}
                            checked={cheats.lowGravity}
                            onChange={(v) => onUpdateCheats({ lowGravity: v })}
                          />
                        }
                      />
                    )}
                  </>
                )}

                {tab === 'config' && (
                  <>
                    <M3Row
                      icon={<Shield className="h-5 w-5" />}
                      title="Allow Cheats in Runs"
                      subtitle="Off by default. Turning on pauses Best Block records."
                      control={
                        <M3Switch
                          label="Allow Cheats"
                          checked={cheats.enabled}
                          onChange={(v) => onUpdateCheats({ enabled: v })}
                        />
                      }
                    />
                    <M3Row
                      icon={<Bolt className="h-5 w-5" />}
                      title="Disable All Modules"
                      subtitle="Quickly reset every Googlium toggle back to off"
                      control={
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateCheats({
                              enabled: false,
                              fly: false,
                              multiJump: false,
                              speedEnabled: false,
                              jumpEnabled: false,
                              autoSprint: false,
                              lowGravity: false,
                              scaffold: false,
                            })
                          }
                          className="rounded-full bg-[#e8def8] px-4 py-2 text-[13px] font-bold text-[#21005d] hover:bg-[#d0bcff] cursor-pointer"
                        >
                          Reset
                        </button>
                      }
                    />
                    <M3Row
                      icon={<SlidersHorizontal className="h-5 w-5" />}
                      title="GUI Hotkey"
                      subtitle="Press G anytime (or open from the Lunar Menu)"
                      control={
                        <span className="rounded-[8px] border border-[#79747e] bg-[#fef7ff] px-3 py-1 text-[12px] font-bold text-[#1d1b20]">
                          G / Esc
                        </span>
                      }
                    />
                    <M3Row
                      icon={<Settings className="h-5 w-5" />}
                      title="Client Status"
                      subtitle="Current run integrity & active mode"
                      control={
                        <span
                          className={`rounded-[8px] px-3 py-1 text-[12px] font-bold ${
                            hud.runTainted
                              ? 'bg-[#ffd8e4] text-[#31111d]'
                              : 'bg-[#eaddff] text-[#21005d]'
                          }`}
                        >
                          {hud.runTainted ? 'Cheats Used' : 'Legit Run'}
                        </span>
                      }
                    />
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
