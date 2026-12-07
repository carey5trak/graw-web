import Peer, { DataConnection } from 'peerjs';
import { P2PHostAuthority } from './p2p-host';
import { Difficulty, KillFeedEntry, MultiplayerMode, RoomState, RoomSummary, WeaponId } from './types';

export type NetworkTransport = 'p2p' | 'ws';

const P2P_PREFIX = 'graw-op-v1-';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function genRoomCode(): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return out;
}

export function normalizeServerWsUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/mp`;
  }
  let url = trimmed;
  if (!/^wss?:\/\//i.test(url) && !/^https?:\/\//i.test(url)) {
    // Default bare hostnames to wss:// unless localhost/LAN IP
    const isLocal = /^(localhost|127\.|192\.168\.|10\.|172\.)/i.test(url);
    url = `${isLocal ? 'ws://' : 'wss://'}${url}`;
  }
  url = url.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
  url = url.replace(/\/+$/, '');
  if (!url.endsWith('/mp')) url += '/mp';
  return url;
}

export interface NetCallbacks {
  onConnectionChange?: (connected: boolean, pingMs: number, statusText?: string) => void;
  onRoomList?: (rooms: RoomSummary[]) => void;
  onRoomJoined?: (room: RoomState, selfId: string) => void;
  onRoomState?: (room: RoomState) => void;
  onRoomLeft?: (rooms: RoomSummary[]) => void;
  onError?: (message: string) => void;
  onChat?: (speaker: string, text: string, tone: 'cyan' | 'amber' | 'red') => void;
  onMatchStart?: (room: RoomState) => void;
  onMatchOver?: (winner: string, scores: { ghost: number; rebel: number }, players: RoomState['players']) => void;
  onPlayerState?: (msg: {
    id: string;
    callsign: string;
    team: 'ghost' | 'rebel' | 'ffa';
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    crouching: boolean;
    moving: boolean;
    weaponId: WeaponId;
    hp: number;
    alive: boolean;
    downed: boolean;
  }) => void;
  onPlayerLeft?: (id: string, callsign: string) => void;
  onShot?: (msg: { id: string; from: [number, number, number]; to: [number, number, number]; weaponId: WeaponId; tracerColor: number }) => void;
  onGrenade?: (msg: { id: string; callsign: string; origin: [number, number, number]; dir: [number, number, number] }) => void;
  onSmoke?: (msg: { id: string; callsign: string; origin: [number, number, number]; dir: [number, number, number] }) => void;
  onArtillery?: (msg: { id: string; callsign: string; target: [number, number, number] }) => void;
  onUav?: (msg: { id: string; callsign: string; team: 'ghost' | 'rebel' | 'ffa' }) => void;
  onDamaged?: (msg: { attackerId: string; attackerCallsign: string; fromPos: [number, number, number]; damage: number; hp: number; headshot: boolean }) => void;
  onKillEvent?: (entry: KillFeedEntry & { scores: { ghost: number; rebel: number } }) => void;
  onRevived?: (byCallsign: string) => void;
  onCoopWorldState?: (msg: {
    enemies: { id: string; x: number; z: number; yaw: number; hp: number; alive: boolean; crouching: boolean; spotted: boolean }[];
    props: { id: string; hp: number; destroyed: boolean }[];
    objectives: { id: string; completed: boolean; active: boolean; progress: number }[];
  }) => void;
  onCoopDamageEnemy?: (msg: { shooterId: string; shooterCallsign: string; enemyId: string; damage: number; headshot: boolean; weaponId: WeaponId }) => void;
  onCoopDamageProp?: (msg: { shooterId: string; propId: string; damage: number }) => void;
  onCoopMissionEnd?: (victory: boolean, players: RoomState['players']) => void;
}

export class MultiplayerClient {
  // Transport state
  public transport: NetworkTransport = 'p2p';
  public customServerUrl = '';

  // WebSocket state
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;

  // WebRTC P2P state
  private peer: Peer | null = null;
  private p2pHost: P2PHostAuthority | null = null;
  private p2pClientConn: DataConnection | null = null;

  private pingInterval: number | null = null;
  public selfId = '';
  public connected = false;
  public pingMs = 0;
  public currentRoom: RoomState | null = null;
  public callbacks: NetCallbacks = {};

  public get isHost(): boolean {
    return !!this.currentRoom && this.currentRoom.hostId === this.selfId;
  }

  public setTransport(mode: NetworkTransport, customServerUrl?: string): void {
    if (customServerUrl !== undefined) {
      this.customServerUrl = customServerUrl.trim();
    }
    const changed = this.transport !== mode;
    this.transport = mode;

    this.cleanupP2P();
    this.cleanupWs();
    this.currentRoom = null;

    if (mode === 'ws') {
      this.connectWs();
    } else {
      // P2P mode is ready immediately on demand via PeerJS global signaling cloud
      this.connected = true;
      this.pingMs = 0;
      this.callbacks.onConnectionChange?.(true, 0, 'P2P INTERNET READY');
      if (changed) this.callbacks.onRoomList?.([]);
    }
  }

  public connect(): void {
    if (this.transport === 'ws') {
      this.connectWs();
    } else {
      this.connected = true;
      this.callbacks.onConnectionChange?.(true, this.pingMs, 'P2P INTERNET READY');
    }
  }

  private cleanupWs(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopPing();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private cleanupP2P(): void {
    this.stopPing();
    if (this.p2pHost) {
      this.p2pHost.destroy();
      this.p2pHost = null;
    }
    if (this.p2pClientConn) {
      try {
        this.p2pClientConn.close();
      } catch {
        // ignore
      }
      this.p2pClientConn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
  }

  private connectWs(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const url = normalizeServerWsUrl(this.customServerUrl);
    this.callbacks.onConnectionChange?.(false, 0, 'CONNECTING WS...');
    try {
      this.ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      this.connected = true;
      this.callbacks.onConnectionChange?.(true, this.pingMs, 'WS SERVER ONLINE');
      this.startPing();
    };

    this.ws.onmessage = (ev) => {
      let msg: any;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      this.handleMessage(msg);
    };

    this.ws.onclose = () => {
      this.connected = false;
      this.currentRoom = null;
      this.stopPing();
      this.callbacks.onConnectionChange?.(false, 0, 'SERVER OFFLINE');
      if (this.transport === 'ws') this.scheduleReconnect();
    };

    this.ws.onerror = () => {
      // handled on close
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.transport !== 'ws') return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.transport === 'ws') this.connectWs();
    }, 2800);
  }

  private startPing(): void {
    this.stopPing();
    this.pingInterval = window.setInterval(() => {
      this.send({ type: 'ping', ts: performance.now() });
    }, 3000);
  }

  private stopPing(): void {
    if (this.pingInterval !== null) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  public send(payload: Record<string, unknown>): void {
    if (this.transport === 'p2p') {
      if (this.p2pHost) {
        this.p2pHost.handleLocalMessage(payload);
      } else if (this.p2pClientConn && this.p2pClientConn.open) {
        try {
          this.p2pClientConn.send(payload);
        } catch {
          // ignore
        }
      }
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private handleMessage(msg: any): void {
    switch (msg.type) {
      case 'welcome':
        this.selfId = msg.id;
        this.callbacks.onRoomList?.(msg.rooms || []);
        break;
      case 'pong':
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.ts));
        this.callbacks.onConnectionChange?.(
          true,
          this.pingMs,
          this.transport === 'p2p' ? `P2P ${this.pingMs}MS` : `WS ${this.pingMs}MS`
        );
        break;
      case 'room_list':
        this.callbacks.onRoomList?.(msg.rooms || []);
        break;
      case 'room_joined':
        this.selfId = msg.selfId || this.selfId;
        this.currentRoom = msg.room;
        this.callbacks.onRoomJoined?.(msg.room, this.selfId);
        break;
      case 'room_state':
        this.currentRoom = msg.room;
        this.callbacks.onRoomState?.(msg.room);
        break;
      case 'room_left':
        this.currentRoom = null;
        this.callbacks.onRoomLeft?.(msg.rooms || []);
        break;
      case 'error':
        this.callbacks.onError?.(msg.message || 'Multiplayer error');
        break;
      case 'chat':
        this.callbacks.onChat?.(msg.speaker, msg.text, msg.tone || 'cyan');
        break;
      case 'match_start':
        this.currentRoom = msg.room;
        this.callbacks.onMatchStart?.(msg.room);
        break;
      case 'match_over':
        this.callbacks.onMatchOver?.(msg.winner, msg.scores, msg.players);
        break;
      case 'player_state':
        this.callbacks.onPlayerState?.(msg);
        break;
      case 'player_left':
        this.callbacks.onPlayerLeft?.(msg.id, msg.callsign);
        break;
      case 'shot':
        this.callbacks.onShot?.(msg);
        break;
      case 'grenade':
        this.callbacks.onGrenade?.(msg);
        break;
      case 'smoke':
        this.callbacks.onSmoke?.(msg);
        break;
      case 'artillery':
        this.callbacks.onArtillery?.(msg);
        break;
      case 'uav':
        this.callbacks.onUav?.(msg);
        break;
      case 'damaged':
        this.callbacks.onDamaged?.(msg);
        break;
      case 'kill_event':
        this.callbacks.onKillEvent?.(msg);
        break;
      case 'revived':
        this.callbacks.onRevived?.(msg.byCallsign);
        break;
      case 'coop_world_state':
        this.callbacks.onCoopWorldState?.(msg);
        break;
      case 'coop_damage_enemy':
        this.callbacks.onCoopDamageEnemy?.(msg);
        break;
      case 'coop_damage_prop':
        this.callbacks.onCoopDamageProp?.(msg);
        break;
      case 'coop_mission_end':
        this.callbacks.onCoopMissionEnd?.(msg.victory, msg.players);
        break;
    }
  }

  public requestRoomList(): void {
    if (this.transport === 'ws') {
      this.send({ type: 'list_rooms' });
    }
  }

  public createRoom(opts: {
    callsign: string;
    name: string;
    mode: MultiplayerMode;
    missionId: string;
    difficulty: Difficulty;
    scoreLimit: number;
    botCount?: number;
  }): void {
    if (this.transport === 'ws') {
      this.send({ type: 'create_room', ...opts });
      return;
    }

    // Create Internet P2P Room via PeerJS WebRTC
    this.cleanupP2P();
    const code = genRoomCode();
    const peerId = `${P2P_PREFIX}${code}`;
    this.callbacks.onConnectionChange?.(false, 0, 'OPENING P2P ROOM...');

    const peer = new Peer(peerId, {
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      this.connected = true;
      this.selfId = `host_${code}`;
      this.p2pHost = new P2PHostAuthority({
        code,
        name: opts.name,
        mode: opts.mode,
        missionId: opts.missionId,
        difficulty: opts.difficulty,
        scoreLimit: opts.scoreLimit,
        botCount: opts.botCount || 0,
        hostId: this.selfId,
        hostCallsign: opts.callsign,
        emitLocal: (m) => this.handleMessage(m),
      });
      this.callbacks.onConnectionChange?.(true, 0, `P2P HOST [${code}]`);
      const state = this.p2pHost.getRoomState();
      this.handleMessage({ type: 'room_joined', room: state, selfId: this.selfId });
    });

    peer.on('connection', (conn) => {
      this.p2pHost?.attachPeer(conn);
    });

    peer.on('error', (err) => {
      this.callbacks.onConnectionChange?.(false, 0, 'P2P ERROR');
      this.callbacks.onError?.(`Internet P2P signaling error: ${err.message || err.type}. Try again or use Server Relay mode.`);
    });
  }

  public joinRoom(code: string, callsign: string): void {
    const cleanCode = code.trim().toUpperCase();
    if (this.transport === 'ws') {
      this.send({ type: 'join_room', code: cleanCode, callsign });
      return;
    }

    // Join Internet P2P Room via PeerJS WebRTC
    this.cleanupP2P();
    const hostPeerId = `${P2P_PREFIX}${cleanCode}`;
    this.callbacks.onConnectionChange?.(false, 0, `JOINING P2P ${cleanCode}...`);

    const peer = new Peer({
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    let joined = false;
    const timeout = window.setTimeout(() => {
      if (!joined) {
        this.cleanupP2P();
        this.callbacks.onConnectionChange?.(true, 0, 'P2P INTERNET READY');
        this.callbacks.onError?.(`Could not reach Internet P2P room "${cleanCode}". Verify the host is still open or switch to Server Relay mode.`);
      }
    }, 10000);

    peer.on('open', () => {
      const conn = peer.connect(hostPeerId, { reliable: true });
      this.p2pClientConn = conn;

      conn.on('open', () => {
        joined = true;
        clearTimeout(timeout);
        this.connected = true;
        this.callbacks.onConnectionChange?.(true, 0, `P2P LINKED [${cleanCode}]`);
        conn.send({ type: 'join_room', code: cleanCode, callsign });
        this.startPing();
      });

      conn.on('data', (data: any) => {
        if (data && typeof data === 'object') {
          this.handleMessage(data);
        }
      });

      conn.on('close', () => {
        clearTimeout(timeout);
        this.stopPing();
        const wasInRoom = !!this.currentRoom;
        this.currentRoom = null;
        this.p2pClientConn = null;
        this.callbacks.onConnectionChange?.(true, 0, 'P2P INTERNET READY');
        if (wasInRoom) {
          this.callbacks.onError?.('Disconnected from Internet P2P host.');
          this.callbacks.onRoomLeft?.([]);
        }
      });

      conn.on('error', (err) => {
        clearTimeout(timeout);
        this.callbacks.onError?.(`P2P connection error: ${err.message || err.type}`);
      });
    });

    peer.on('error', (err) => {
      clearTimeout(timeout);
      this.callbacks.onConnectionChange?.(true, 0, 'P2P INTERNET READY');
      this.callbacks.onError?.(`Could not connect to P2P room "${cleanCode}" (${err.type || err.message}).`);
    });
  }

  public leaveRoom(): void {
    if (this.transport === 'p2p') {
      this.cleanupP2P();
      this.currentRoom = null;
      this.callbacks.onConnectionChange?.(true, 0, 'P2P INTERNET READY');
      this.callbacks.onRoomLeft?.([]);
      return;
    }
    this.send({ type: 'leave_room' });
  }

  public updateRoom(opts: {
    mode?: MultiplayerMode;
    missionId?: string;
    difficulty?: Difficulty;
    scoreLimit?: number;
    botCount?: number;
  }): void {
    this.send({ type: 'update_room', ...opts });
  }

  public switchTeam(): void {
    this.send({ type: 'switch_team' });
  }

  public startMatch(): void {
    this.send({ type: 'start_match' });
  }

  public sendChat(text: string): void {
    this.send({ type: 'chat', text });
  }

  public buildInviteLink(): string {
    const base = `${window.location.origin}${window.location.pathname}`;
    if (!this.currentRoom) return base;
    const params = new URLSearchParams();
    params.set('transport', this.transport);
    params.set('room', this.currentRoom.code);
    if (this.transport === 'ws' && this.customServerUrl) {
      params.set('server', this.customServerUrl);
    }
    return `${base}?${params.toString()}`;
  }
}
