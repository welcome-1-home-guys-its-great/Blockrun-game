# Blockrun

An infinite procedural 3D voxel parkour obby, minigame arcade, and real-time multiplayer playground built with React, TypeScript, Three.js, Tailwind CSS, and Express/WebSockets.

---

## Features

### Sky Lobby Hub & Procedural Obby
- **Sky Lobby Hub**: Central plaza featuring 10 themed portals across the North Obby Promenade, West Minigame Arcade Wing, and East BedFights Pavilion, plus a warm-up parkour tower, leaderboard monument, and interactive 3D computer terminal.
- **Seeded Infinite Obby**: Deterministic course generator (`Normal` and `Hard` difficulties) with five cycling biomes (**Emerald Meadow**, **Golden Mesa**, **Frost Peaks**, **Crimson Ridge**, **Sky Citadel**), moving platforms, crumbling tiles, slime bounce pads, ice physics, magma hazards, and glowing checkpoints.

### Minigames
- **Don't Splash (Poolrooms)**: Navigate a tiled Poolrooms chamber, turn all 3 red valves to unlock the exit magma barrier, and avoid the water-patrolling Lightspeed Shark.
- **Don't Slip**: Cross narrow iron bars suspended over dark ocean water; touching water awakens a multi-legged inverse-kinematics (IK) bar monster that hunts players across the grid.
- **Prison Escape**: Sneak out of a Max Security prison past patrolling raycasting guards with live vision cones, steal the East Wing keycard, and reach the extraction zone.
- **BedFights** (`Solo 1v1`, `Duo 2v2`, `Triplet 3v3`, `4v4v4`): Battle across sky bridges with swords and knockback to shatter opposing teams' beds and eliminate rivals.

### Multiplayer, Bots & 3D Computer Terminal
- **In-World 3D CRT Computer**: Walk up to the South-East Hub desk and press `E` (or click the terminal prompt) to switch smoothly into first-person view and interact directly with the 3D screen.
- **Room Codes, Public Matchmaking & Bot Lobbies**: Host or join private rooms with custom codes, auto-match into `PUBLIC-*` rooms (up to 8 players per room via WebSocket relay), or launch a **Bot Lobby** populated by CPU players that follow minigame objectives and obby paths independently.

### Camera, Customization, Audio & Optional Shaders
- **Camera Modes & Styles**: Cycle between Third-Person, First-Person, and Front view (`V` / `F5`), zoom with mouse wheel, right-click drag/mouselock (Roblox-style shiftlock), and switch camera behavior between `Default`, `Minecraft`, and `Roblox` styles.
- **Settings & Cosmetics Menu (`Right Shift`)**: Video presets, render distance, FOV, resolution scale, shadows, clouds, particles, fog, custom skin/cape PNG upload, optional outer/3D skin layers, and a built-in music player.
- **Run Cheats (`G`)**: Optional client-side run modifiers (Fly, Multi-Jump, Speed, Jump Boost, Low Gravity, Auto-Sprint, Scaffold). Enabling cheats marks the active run as tainted so best-stage records remain fair.
- **Optional WASM RTX Shaders**: Disabled by default (`OG` mode keeps classic flat materials and daylight). Enabling **Shaders** in Video Settings (after page refresh) activates a WebAssembly-driven golden-hour pipeline featuring sun shafts, warm directional shadows, procedural tangent normal maps on all blocks, clearcoat physical surfaces (`quartz`, `ice`, `gold`, `emerald`, `obsidian`, `slime`), pooled point lights with crisp emissive halos, and planar mirror reflections for Poolrooms water and the Hub quartz plaza.

---

## Controls

| Action | Key / Input |
| --- | --- |
| Move | `W` `A` `S` `D` / Arrow Keys |
| Jump | `Space` |
| Sprint | `Left Shift` / `Left Ctrl` |
| Look / Shiftlock | Right-Click Drag (or Click to Toggle) / Pointer Lock |
| Zoom Camera | Mouse Wheel |
| Switch Camera View (3rd / 1st / Front) | `V` or `F5` |
| Attack (BedFights) | `Left Click` or `F` |
| Use Hub Computer Terminal | `E` (near desk) |
| Respawn / Restart Minigame | `R` |
| Toggle Audio Mute | `M` |
| Open Settings & Cosmetics Menu | `Right Shift` |
| Open Cheats GUI | `G` |
| Toggle Controls Overlay | `H` |
| Close Active Modal / Exit Computer | `Esc` |

Mobile and touch devices automatically display an on-screen virtual joystick, sprint toggle, look drag area, and jump button.

---

## Getting Started

### Prerequisites
- **Node.js** `>= 20`
- **npm** (or compatible package manager)

### Installation & Development

```bash
# 1. Install dependencies
npm install

# 2. Start the Express + Vite + WebSocket dev server on port 3000
npm run dev
```

Open `http://localhost:3000` in your browser.

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts `server.ts` with Vite middleware and WebSocket multiplayer server on port `3000`. |
| `npm run build` | Builds the production client bundle into `dist/` via Vite. |
| `npm start` | Runs the production server (`node server.ts`), serving `dist/` and WebSocket rooms. |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`). |
| `npm run clean` | Removes build artifacts (`dist` and `server.js`). |

---

## Project Structure

```text
├── server.ts                  # Express app, Vite dev/prod static serving, and WebSocket room relay
├── index.html                 # HTML entry point & metadata
├── metadata.json              # Applet name, description, and capabilities
├── vite.config.ts             # Vite + React + Tailwind CSS + PWA configuration
├── public/                    # Static assets (icons, media)
└── src/
    ├── App.tsx                # Root HUD, hotkeys, seed/outcome modals, and mobile touch controls
    ├── components/
    │   ├── AppTitleBar.tsx    # Window title bar for installed PWA window controls overlay
    │   ├── LunarMenu.tsx      # Settings, Video/Shaders, Camera, Cosmetics & Music modal
    │   ├── GoogliumMenu.tsx   # Optional run cheats overlay
    │   └── YouTubeMusicPlayer.tsx
    ├── hooks/
    │   └── usePWAInstall.ts   # PWA install & Window Controls Overlay hook
    └── game/
        ├── engine.ts          # Core Three.js render loop, physics, AI bots, multiplayer sync & cameras
        ├── hub.ts             # Sky Lobby Hub layout, portals, parkour tower & plaza props
        ├── generator.ts       # Seeded infinite obby generator & biome definitions
        ├── minigames.ts       # Don't Splash, Don't Slip, Prison Escape & BedFights generators/actors
        ├── computerScreen.ts  # Interactive 3D CRT computer canvas texture & raycast terminal
        ├── rig.ts             # Articulated voxel character rig & physics animations
        ├── skins.ts           # Default/custom Minecraft-format skin & cape UV texture loader
        ├── textures.ts        # Procedural 16x16 voxel textures & shader-only normal/PBR builders
        ├── rtxShaders.ts      # Golden-hour sun shafts, pooled point lights, halos & planar Reflectors
        ├── wasmShaders.ts     # Compiled WebAssembly frame uniform kernel for shader mode
        ├── compactGeo.ts      # Quantized geometry & hidden-face culling helpers
        ├── models.ts          # Merged voxel trees, cacti, pillars, lanterns & floating islands
        ├── audio.ts           # Web Audio procedural SFX synthesizer
        ├── rng.ts             # Seeded PRNG utilities
        └── types.ts           # Shared state, block, biome & settings TypeScript definitions
```

---

## Configuration & Storage

- **Environment Variables**: See `.env.example` for optional runtime variables (such as `PORT` and `NODE_ENV`).
- **Client Persistence**: Best stage, video/shader preferences, camera style, cosmetics, cheat settings, and music playlist state are stored in browser `localStorage` (`blockrun_best_stage_v1`, `blockrun_video_v1`, `blockrun_cosmetics_v2`, `blockrun_cheats_v1`, `blockrun_music_v1`).
