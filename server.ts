import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MAX_ROOM_SIZE = 8;

interface PlayerState {
  id: string;
  name: string;
  color: string;
  room: string;
  mode: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  sprinting: boolean;
}

interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  color: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

interface ClientSession {
  ws: WebSocket;
  id: string;
  room: string | null;
  lastChatAt: number;
  state: PlayerState;
}

const rooms = new Map<string, Map<string, ClientSession>>();
const roomChatHistory = new Map<string, ChatMessage[]>();
const PUBLIC_PREFIX = 'PUBLIC-';
const PLAYER_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa', '#fb923c'];
const MAX_CHAT_HISTORY = 40;

let nextClientId = 1;
let nextChatId = 1;

function sanitizeCode(raw: unknown): string {
  const s = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 10);
  return s || 'LOBBY';
}

function sanitizeName(raw: unknown, fallbackId: string): string {
  const s = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .slice(0, 14);
  return s || `Player${fallbackId}`;
}

function sanitizeChatText(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 180);
}

function pushRoomChat(roomCode: string, message: ChatMessage, exceptId?: string): void {
  let history = roomChatHistory.get(roomCode);
  if (!history) {
    history = [];
    roomChatHistory.set(roomCode, history);
  }
  history.push(message);
  if (history.length > MAX_CHAT_HISTORY) {
    history.splice(0, history.length - MAX_CHAT_HISTORY);
  }
  broadcastToRoom(roomCode, { type: 'chat:message', message }, exceptId);
}

function findPublicRoom(): string {
  for (let i = 1; i <= 99; i++) {
    const code = `${PUBLIC_PREFIX}${i}`;
    const r = rooms.get(code);
    if (!r || r.size < MAX_ROOM_SIZE) return code;
  }
  return `${PUBLIC_PREFIX}${Math.floor(Math.random() * 900) + 100}`;
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(roomCode: string, payload: unknown, exceptId?: string): void {
  const room = rooms.get(roomCode);
  if (!room) return;
  const raw = JSON.stringify(payload);
  room.forEach((client) => {
    if (client.id !== exceptId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(raw);
    }
  });
}

function removeFromRoom(session: ClientSession): void {
  if (!session.room) return;
  const code = session.room;
  const room = rooms.get(code);
  if (room) {
    room.delete(session.id);
    broadcastToRoom(code, { type: 'player:left', id: session.id });
    if (room.size === 0) {
      rooms.delete(code);
      roomChatHistory.delete(code);
    } else {
      pushRoomChat(code, {
        id: `chat-${nextChatId++}`,
        senderId: 'system',
        senderName: 'System',
        color: '#94a3b8',
        text: `${session.state.name} left the room`,
        timestamp: Date.now(),
        system: true,
      });
    }
  }
  session.room = null;
}

function joinRoom(session: ClientSession, roomCode: string, matchType: 'code' | 'public', name?: unknown): void {
  removeFromRoom(session);
  const code = matchType === 'public' ? findPublicRoom() : sanitizeCode(roomCode);

  let room = rooms.get(code);
  if (!room) {
    room = new Map();
    rooms.set(code, room);
  }
  if (room.size >= MAX_ROOM_SIZE) {
    sendJson(session.ws, { type: 'error', message: `Room ${code} is full (${MAX_ROOM_SIZE}/${MAX_ROOM_SIZE}).` });
    return;
  }

  session.room = code;
  session.state.room = code;
  session.state.name = sanitizeName(name, session.id);
  session.state.color = PLAYER_COLORS[(Number(session.id) || 0) % PLAYER_COLORS.length];

  room.set(session.id, session);

  const peers: PlayerState[] = [];
  room.forEach((peer) => {
    if (peer.id !== session.id) peers.push(peer.state);
  });

  sendJson(session.ws, {
    type: 'room:joined',
    selfId: session.id,
    room: code,
    matchType,
    count: room.size,
    peers,
    chatHistory: roomChatHistory.get(code) ?? [],
  });

  broadcastToRoom(
    code,
    {
      type: 'player:joined',
      player: session.state,
      count: room.size,
    },
    session.id
  );

  pushRoomChat(
    code,
    {
      id: `chat-${nextChatId++}`,
      senderId: 'system',
      senderName: 'System',
      color: '#94a3b8',
      text: `${session.state.name} joined the room`,
      timestamp: Date.now(),
      system: true,
    },
    session.id
  );
}

async function start() {
  const app = express();
  app.use(express.json());

  app.get('/api/rooms', (_req, res) => {
    const summary = Array.from(rooms.entries()).map(([code, members]) => ({
      code,
      count: members.size,
    }));
    res.json({ rooms: summary });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const id = String(nextClientId++);
    const session: ClientSession = {
      ws,
      id,
      room: null,
      lastChatAt: 0,
      state: {
        id,
        name: `Player${id}`,
        color: PLAYER_COLORS[Number(id) % PLAYER_COLORS.length],
        room: '',
        mode: 'hub',
        x: 0,
        y: 0.1,
        z: 8,
        yaw: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        sprinting: false,
      },
    };

    sendJson(ws, { type: 'welcome', selfId: id });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));
        if (msg.type === 'join') {
          const matchType = msg.matchType === 'public' ? 'public' : 'code';
          joinRoom(session, msg.code, matchType, msg.name);
        } else if (msg.type === 'leave') {
          removeFromRoom(session);
          sendJson(ws, { type: 'room:left' });
        } else if (msg.type === 'state' && session.room) {
          const num = (v: unknown, fallback: number) =>
            typeof v === 'number' && Number.isFinite(v) ? v : fallback;
          session.state.x = num(msg.x, session.state.x);
          session.state.y = num(msg.y, session.state.y);
          session.state.z = num(msg.z, session.state.z);
          session.state.yaw = num(msg.yaw, session.state.yaw);
          session.state.vx = num(msg.vx, 0);
          session.state.vy = num(msg.vy, 0);
          session.state.vz = num(msg.vz, 0);
          session.state.grounded = Boolean(msg.grounded);
          session.state.sprinting = Boolean(msg.sprinting);
          if (typeof msg.mode === 'string') {
            session.state.mode = msg.mode.slice(0, 16);
          }
          broadcastToRoom(
            session.room,
            { type: 'player:state', state: session.state },
            session.id
          );
        } else if (msg.type === 'chat:send' && session.room) {
          const now = Date.now();
          if (now - session.lastChatAt < 250) return;
          const text = sanitizeChatText(msg.text);
          if (!text) return;
          session.lastChatAt = now;
          pushRoomChat(session.room, {
            id: `chat-${nextChatId++}`,
            senderId: session.id,
            senderName: session.state.name,
            color: session.state.color,
            text,
            timestamp: now,
          });
        } else if (msg.type === 'world:event' && session.room && typeof msg.event === 'string') {
          broadcastToRoom(
            session.room,
            {
              type: 'world:event',
              senderId: session.id,
              senderName: session.state.name,
              event: String(msg.event).slice(0, 32),
              payload: msg.payload ?? {},
            },
            session.id
          );
        }
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      removeFromRoom(session);
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Blockrun server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
