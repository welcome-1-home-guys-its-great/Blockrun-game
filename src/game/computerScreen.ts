import * as THREE from 'three';
import type { MultiplayerSnapshot } from './types';

type TerminalTab = 'room' | 'match' | 'bots' | 'name';

interface HitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  action: () => void;
}

export interface ComputerTerminalCallbacks {
  onJoinCode: (code: string, name: string) => void;
  onJoinPublic: (name: string) => void;
  onStartBotLobby: (name: string) => void;
  onDisconnect: () => void;
  onExit: () => void;
}

const KEY_ROWS: string[][] = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
];

const CANVAS_W = 1024;
const CANVAS_H = 640;

/**
 * Interactive 3D CRT monitor screen rendered directly onto the computer mesh in the Sky Lobby.
 * Supports direct UV raycast clicking on the 3D screen AND physical keyboard input.
 */
export class ComputerTerminal3D {
  public readonly screenMesh: THREE.Mesh;
  public readonly bezelGroup: THREE.Group;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly hitRects: HitRect[] = [];
  private readonly callbacks: ComputerTerminalCallbacks;

  private tab: TerminalTab = 'room';
  private code = 'SKY1';
  private playerName = 'Runner';
  private lastSnapshot: MultiplayerSnapshot = {
    mode: 'offline',
    room: '',
    count: 1,
    selfName: 'Runner',
    peers: [],
    error: null,
  };
  private dirty = true;
  private blinkOn = true;
  private blinkTimer = 0;

  // Screen physical dimensions inside the bezel
  public static readonly SCREEN_W = 2.68;
  public static readonly SCREEN_H = 1.68;

  constructor(callbacks: ComputerTerminalCallbacks) {
    this.callbacks = callbacks;

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create 2D canvas for computer screen');
    this.ctx = ctx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;

    this.bezelGroup = new THREE.Group();

    const bezelMat = new THREE.MeshLambertMaterial({ color: 0x1e2521, side: THREE.FrontSide });
    const trimMat = new THREE.MeshLambertMaterial({ color: 0x2f3c34, side: THREE.FrontSide });
    const deskMat = new THREE.MeshLambertMaterial({ color: 0x7c5333, side: THREE.FrontSide });
    const keyMat = new THREE.MeshLambertMaterial({ color: 0x323b36, side: THREE.FrontSide });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });

    // Chunky Gorilla Tag–style wooden desk table
    const desk = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.0, 2.2), deskMat);
    desk.position.set(0, 0.5, 0);
    this.bezelGroup.add(desk);

    // Desk legs
    for (const sx of [-1.9, 1.9]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.9, 1.85), trimMat);
      leg.position.set(sx, 0.45, 0);
      this.bezelGroup.add(leg);
    }

    // Thick CRT monitor cabinet sitting atop the desk
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(3.15, 2.1, 1.35), bezelMat);
    cabinet.position.set(0, 2.05, -0.32);
    this.bezelGroup.add(cabinet);

    // Subtle monitor stand neck
    const stand = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.2, 0.8), trimMat);
    stand.position.set(0, 1.08, -0.25);
    this.bezelGroup.add(stand);

    // Raised inner bezel frame around screen
    const topLip = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.14, 0.16), trimMat);
    topLip.position.set(0, 2.98, 0.34);
    const botLip = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.18, 0.16), trimMat);
    botLip.position.set(0, 1.12, 0.34);
    const leftLip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.88, 0.16), trimMat);
    leftLip.position.set(-1.45, 2.05, 0.34);
    const rightLip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.88, 0.16), trimMat);
    rightLip.position.set(1.45, 2.05, 0.34);
    this.bezelGroup.add(topLip, botLip, leftLip, rightLip);

    // Power LED indicator
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.05), glowMat);
    led.position.set(1.25, 1.12, 0.43);
    this.bezelGroup.add(led);

    // Physical 3D keyboard resting on the desk in front of the monitor
    const kbBase = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.72), trimMat);
    kbBase.position.set(0, 1.06, 0.72);
    kbBase.rotation.x = 0.08;
    this.bezelGroup.add(kbBase);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 9; c++) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.06, 0.14), keyMat);
        cap.position.set(-0.8 + c * 0.2, 1.14, 0.52 + r * 0.19);
        cap.rotation.x = 0.08;
        this.bezelGroup.add(cap);
      }
    }

    // Actual interactive CRT screen mesh (faces +Z straight out!)
    const screenGeo = new THREE.PlaneGeometry(
      ComputerTerminal3D.SCREEN_W,
      ComputerTerminal3D.SCREEN_H
    );
    const screenMat = new THREE.MeshBasicMaterial({
      map: this.texture,
      side: THREE.FrontSide,
    });
    this.screenMesh = new THREE.Mesh(screenGeo, screenMat);
    this.screenMesh.position.set(0, 2.05, 0.37);
    this.screenMesh.userData.isComputerScreen = true;
    this.bezelGroup.add(this.screenMesh);

    this.render(this.lastSnapshot);
  }

  public getWorldScreenCenter(out: THREE.Vector3): THREE.Vector3 {
    this.screenMesh.getWorldPosition(out);
    return out;
  }

  public setSnapshot(snapshot: MultiplayerSnapshot): void {
    const prevKey = `${this.lastSnapshot.mode}|${this.lastSnapshot.room}|${this.lastSnapshot.count}|${this.lastSnapshot.error}|${this.lastSnapshot.peers.map((p) => p.name).join(',')}`;
    const nextKey = `${snapshot.mode}|${snapshot.room}|${snapshot.count}|${snapshot.error}|${snapshot.peers.map((p) => p.name).join(',')}`;
    this.lastSnapshot = snapshot;
    if (prevKey !== nextKey) {
      this.dirty = true;
    }
  }

  public update(dt: number, focused: boolean): void {
    if (focused) {
      this.blinkTimer += dt;
      if (this.blinkTimer >= 0.52) {
        this.blinkTimer = 0;
        this.blinkOn = !this.blinkOn;
        this.dirty = true;
      }
    } else if (!this.blinkOn) {
      this.blinkOn = true;
      this.dirty = true;
    }
    if (this.dirty) {
      this.render(this.lastSnapshot);
    }
  }

  /**
   * Maps a Three.js UV hit (0..1, bottom-left origin) on the CRT plane directly to a button or key.
   */
  public handleClickUV(uv: THREE.Vector2): boolean {
    const px = uv.x * CANVAS_W;
    const py = (1 - uv.y) * CANVAS_H;
    for (let i = 0; i < this.hitRects.length; i++) {
      const r = this.hitRects[i];
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
        r.action();
        this.dirty = true;
        this.render(this.lastSnapshot);
        return true;
      }
    }
    return false;
  }

  /**
   * Handles physical keyboard typing directly onto the 3D CRT terminal screen!
   */
  public handleKeyDown(e: KeyboardEvent): boolean {
    if (e.code === 'Escape') {
      this.callbacks.onExit();
      return true;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      const order: TerminalTab[] = ['room', 'match', 'bots', 'name'];
      const nextIdx = (order.indexOf(this.tab) + 1) % order.length;
      this.tab = order[nextIdx];
      this.dirty = true;
      return true;
    }
    if (e.code === 'Backspace') {
      e.preventDefault();
      this.backspace();
      this.dirty = true;
      return true;
    }
    if (e.code === 'Enter') {
      e.preventDefault();
      if (this.tab === 'room') this.submitRoom();
      else if (this.tab === 'match') this.callbacks.onJoinPublic(this.playerName.trim() || 'Runner');
      else if (this.tab === 'bots') this.callbacks.onStartBotLobby(this.playerName.trim() || 'Runner');
      this.dirty = true;
      return true;
    }
    if (e.key.length === 1 && /^[a-zA-Z0-9 _-]$/.test(e.key)) {
      e.preventDefault();
      const ch = e.key.toUpperCase();
      if (this.tab === 'room' && /[A-Z0-9_-]/.test(ch)) {
        if (this.code.length < 10) this.code += ch;
        this.dirty = true;
        return true;
      }
      if (this.tab === 'name') {
        if (this.playerName.length < 14) this.playerName += e.key;
        this.dirty = true;
        return true;
      }
    }
    return false;
  }

  private pushKey(ch: string): void {
    if (this.tab === 'room') {
      if (this.code.length < 10) this.code += ch;
    } else if (this.tab === 'name') {
      if (this.playerName.length < 14) this.playerName += ch;
    }
  }

  private backspace(): void {
    if (this.tab === 'room') this.code = this.code.slice(0, -1);
    else if (this.tab === 'name') this.playerName = this.playerName.slice(0, -1);
  }

  private submitRoom(): void {
    const cleaned = this.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'LOBBY';
    this.code = cleaned;
    this.callbacks.onJoinCode(cleaned, this.playerName.trim() || 'Runner');
  }

  private drawBtn(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    bg: string,
    border: string,
    fg: string,
    fontSize: number,
    action: () => void
  ): void {
    const ctx = this.ctx;
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = border;
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = fg;
    ctx.font = `bold ${fontSize}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    this.hitRects.push({ x, y, w, h, action });
  }

  private render(mp: MultiplayerSnapshot): void {
    this.dirty = false;
    this.hitRects.length = 0;
    const ctx = this.ctx;

    // Deep CRT phosphor background
    ctx.fillStyle = '#06120b';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle scanlines
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    for (let y = 0; y < CANVAS_H; y += 6) {
      ctx.fillRect(0, y, CANVAS_W, 2);
    }

    // Outer CRT border
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 5;
    ctx.strokeRect(10, 10, CANVAS_W - 20, CANVAS_H - 20);

    // Header bar
    ctx.fillStyle = '#0c2416';
    ctx.fillRect(14, 14, CANVAS_W - 28, 62);
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 26px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('> BLOCKRUN TERMINAL V2', 32, 46);

    const status =
      mp.mode === 'offline'
        ? 'OFFLINE'
        : mp.mode === 'connecting'
          ? 'SYNCING...'
          : mp.mode === 'bots'
            ? `BOTS (${mp.count})`
            : mp.mode === 'public'
              ? `PUB:${mp.room}`
              : `RM:${mp.room}`;
    ctx.fillStyle = '#052e16';
    ctx.fillRect(610, 26, 210, 38);
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    ctx.strokeRect(610, 26, 210, 38);
    ctx.fillStyle = '#bbf7d0';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(status, 715, 46);

    this.drawBtn(838, 25, 152, 40, 'DONE [ESC]', '#14532d', '#86efac', '#ffffff', 18, () => {
      this.callbacks.onExit();
    });

    // Mode Tabs
    const tabs: { id: TerminalTab; label: string }[] = [
      { id: 'room', label: 'ROOM CODE' },
      { id: 'match', label: 'MATCHMAKING' },
      { id: 'bots', label: 'BOT LOBBY' },
      { id: 'name', label: 'NAME' },
    ];
    const tabW = 236;
    tabs.forEach((t, i) => {
      const tx = 28 + i * (tabW + 8);
      const active = this.tab === t.id;
      this.drawBtn(
        tx,
        92,
        tabW,
        48,
        t.label,
        active ? '#4ade80' : '#0b1f14',
        active ? '#bbf7d0' : '#1f4d30',
        active ? '#052e16' : '#86efac',
        20,
        () => {
          this.tab = t.id;
        }
      );
    });

    // Main screen panel
    ctx.fillStyle = '#040b07';
    ctx.fillRect(28, 154, CANVAS_W - 56, 218);
    ctx.strokeStyle = '#1f4d30';
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 154, CANVAS_W - 56, 218);

    ctx.textAlign = 'left';
    const cursor = this.blinkOn ? '_' : ' ';

    if (this.tab === 'room') {
      ctx.fillStyle = '#86efac';
      ctx.font = 'bold 21px monospace';
      ctx.fillText('TYPE A ROOM CODE TO PLAY WITH FRIENDS:', 54, 188);

      // Code input box
      ctx.fillStyle = '#071b10';
      ctx.fillRect(54, 214, 650, 66);
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 3;
      ctx.strokeRect(54, 214, 650, 66);
      ctx.fillStyle = '#d1fae5';
      ctx.font = 'bold 40px monospace';
      ctx.fillText((this.code || '') + cursor, 76, 249);

      this.drawBtn(724, 214, 242, 66, 'JOIN ROOM', '#166534', '#4ade80', '#ffffff', 26, () => {
        this.submitRoom();
      });

      ctx.fillStyle = '#4ade80';
      ctx.font = '18px monospace';
      ctx.fillText(
        `ROOM: ${mp.room || 'NONE'}   |   PLAYERS: ${mp.count}   |   NAME: ${this.playerName}`,
        54,
        318
      );
    } else if (this.tab === 'match') {
      ctx.fillStyle = '#bbf7d0';
      ctx.font = 'bold 26px monospace';
      ctx.fillText('PUBLIC MATCHMAKING', 54, 194);
      ctx.fillStyle = '#86efac';
      ctx.font = '20px monospace';
      ctx.fillText('Connects you to an open online Sky Lobby room.', 54, 232);

      this.drawBtn(
        54,
        266,
        380,
        62,
        'FIND PUBLIC MATCH',
        '#166534',
        '#4ade80',
        '#ffffff',
        23,
        () => {
          this.callbacks.onJoinPublic(this.playerName.trim() || 'Runner');
        }
      );
      if (mp.mode !== 'offline') {
        this.drawBtn(
          456,
          266,
          260,
          62,
          'LEAVE ROOM',
          '#4c0519',
          '#fb7185',
          '#ffe4e6',
          22,
          () => {
            this.callbacks.onDisconnect();
          }
        );
      }
    } else if (this.tab === 'bots') {
      ctx.fillStyle = '#bbf7d0';
      ctx.font = 'bold 26px monospace';
      ctx.fillText('CPU BOT LOBBY (PLAY TOGETHER)', 54, 194);
      ctx.fillStyle = '#86efac';
      ctx.font = '19px monospace';
      ctx.fillText('Spawns 3 CPU players who actually jump Obby,', 54, 228);
      ctx.fillText('run minigames, and fight with you in BedFights!', 54, 252);

      this.drawBtn(
        54,
        278,
        340,
        58,
        'START BOT LOBBY',
        '#166534',
        '#4ade80',
        '#ffffff',
        22,
        () => {
          this.callbacks.onStartBotLobby(this.playerName.trim() || 'Runner');
        }
      );
      if (mp.mode === 'bots') {
        this.drawBtn(
          414,
          278,
          240,
          58,
          'CLEAR BOTS',
          '#4c0519',
          '#fb7185',
          '#ffe4e6',
          22,
          () => {
            this.callbacks.onDisconnect();
          }
        );
      }
    } else {
      ctx.fillStyle = '#86efac';
      ctx.font = 'bold 21px monospace';
      ctx.fillText('DISPLAY NAME SHOWN ABOVE YOUR PLAYER:', 54, 188);
      ctx.fillStyle = '#071b10';
      ctx.fillRect(54, 214, 720, 66);
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 3;
      ctx.strokeRect(54, 214, 720, 66);
      ctx.fillStyle = '#d1fae5';
      ctx.font = 'bold 38px monospace';
      ctx.fillText((this.playerName || '') + cursor, 76, 249);
      ctx.fillStyle = '#4ade80';
      ctx.font = '18px monospace';
      ctx.fillText('Use the keyboard below or your real keyboard!', 54, 316);
    }

    if (mp.error) {
      ctx.fillStyle = '#fda4af';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(`ERR: ${mp.error}`, 54, 352);
    } else if (mp.peers.length > 0) {
      ctx.fillStyle = '#86efac';
      ctx.font = '18px monospace';
      const peerList = mp.peers.map((p) => (p.isBot ? `${p.name}[CPU]` : p.name)).join('  ·  ');
      ctx.fillText(`CONNECTED: ${mp.selfName}  ·  ${peerList}`.slice(0, 74), 54, 352);
    }

    // Bottom Gorilla Tag On-Screen Clickable Keyboard
    ctx.fillStyle = '#0e1712';
    ctx.fillRect(28, 386, CANVAS_W - 56, 224);
    ctx.strokeStyle = '#27382e';
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 386, CANVAS_W - 56, 224);

    KEY_ROWS.forEach((row, rIdx) => {
      const keyW = 78;
      const keyH = 44;
      const gap = 8;
      const totalRowW =
        row.length * keyW +
        (row.length - 1) * gap +
        (rIdx === KEY_ROWS.length - 1 ? 156 : 0);
      const startX = (CANVAS_W - totalRowW) / 2;
      const y = 402 + rIdx * 52;

      row.forEach((k, cIdx) => {
        const kx = startX + cIdx * (keyW + gap);
        this.drawBtn(kx, y, keyW, keyH, k, '#1b2821', '#385444', '#d1fae5', 22, () => {
          this.pushKey(k);
        });
      });

      if (rIdx === KEY_ROWS.length - 1) {
        const bx = startX + row.length * (keyW + gap);
        this.drawBtn(bx, y, 72, keyH, 'DEL', '#3b1d1d', '#fb7185', '#fecdd3', 18, () => {
          this.backspace();
        });
        this.drawBtn(bx + 80, y, 72, keyH, 'GO', '#14532d', '#4ade80', '#ffffff', 18, () => {
          if (this.tab === 'room') this.submitRoom();
          else if (this.tab === 'match') this.callbacks.onJoinPublic(this.playerName.trim() || 'Runner');
          else if (this.tab === 'bots') this.callbacks.onStartBotLobby(this.playerName.trim() || 'Runner');
        });
      }
    });

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
    this.bezelGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
}
