import type { DataConnection } from 'peerjs';
import { Difficulty, MultiplayerMode, MultiplayerTeam, RoomPlayer, RoomState, WeaponId } from './types';

interface HostPeerPlayer extends RoomPlayer {
  conn: DataConnection | null; // null for the local host player
}

function safeStr(v: unknown, maxLen = 24, fallback = 'GHOST'): string {
  if (typeof v !== 'string') return fallback;
  const cleaned = v.replace(/[<>]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

/**
 * Runs the authoritative multiplayer room inside the Host's browser over WebRTC DataChannels,
 * implementing the exact same protocol as server/mp-core.mjs for zero-server Internet P2P play.
 */
export class P2PHostAuthority {
  private players = new Map<string, HostPeerPlayer>();
  private scores = { ghost: 0, rebel: 0 };
  private status: 'lobby' | 'playing' = 'lobby';
  private code: string;
  private name: string;
  private mode: MultiplayerMode;
  private missionId: string;
  private difficulty: Difficulty;
  private scoreLimit: number;
  private botCount: number;
  private hostId: string;
  private emitLocal: (msg: any) => void;

  constructor(opts: {
    code: string;
    name: string;
    mode: MultiplayerMode;
    missionId: string;
    difficulty: Difficulty;
    scoreLimit: number;
    botCount?: number;
    hostId: string;
    hostCallsign: string;
    emitLocal: (msg: any) => void;
  }) {
    this.code = opts.code;
    this.name = opts.name;
    this.mode = opts.mode;
    this.missionId = opts.missionId;
    this.difficulty = opts.difficulty;
    this.scoreLimit = opts.scoreLimit;
    this.botCount = Math.max(0, Math.min(6, opts.botCount || 0));
    this.hostId = opts.hostId;
    this.emitLocal = opts.emitLocal;

    this.players.set(opts.hostId, {
      id: opts.hostId,
      callsign: safeStr(opts.hostCallsign, 16, 'MITCHELL').toUpperCase(),
      team: opts.mode === 'ffa' ? 'ffa' : 'ghost',
      ready: true,
      kills: 0,
      deaths: 0,
      headshots: 0,
      hp: 100,
      alive: true,
      downed: false,
      weaponId: 'scarl',
      conn: null,
    });
  }

  public getRoomState(): RoomState {
    return {
      code: this.code,
      name: this.name,
      mode: this.mode,
      missionId: this.missionId,
      difficulty: this.difficulty,
      scoreLimit: this.scoreLimit,
      botCount: this.botCount,
      status: this.status,
      playerCount: this.players.size,
      maxPlayers: this.mode === 'coop' ? 4 : 8,
      hostCallsign: this.players.get(this.hostId)?.callsign || 'HOST',
      hostId: this.hostId,
      scores: { ...this.scores },
      players: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        callsign: p.callsign,
        team: p.team,
        ready: p.ready,
        kills: p.kills,
        deaths: p.deaths,
        headshots: p.headshots,
        hp: p.hp,
        alive: p.alive,
        downed: p.downed,
        weaponId: p.weaponId,
      })),
    };
  }

  private sendTo(player: HostPeerPlayer, msg: any): void {
    if (!player.conn) {
      this.emitLocal(msg);
    } else if (player.conn.open) {
      try {
        player.conn.send(msg);
      } catch {
        // ignore transient send errors
      }
    }
  }

  private broadcast(msg: any, excludeId?: string): void {
    for (const p of this.players.values()) {
      if (excludeId && p.id === excludeId) continue;
      this.sendTo(p, msg);
    }
  }

  private pickTeam(): MultiplayerTeam {
    if (this.mode === 'coop') return 'ghost';
    if (this.mode === 'ffa') return 'ffa';
    let ghosts = 0;
    let rebels = 0;
    for (const p of this.players.values()) {
      if (p.team === 'ghost') ghosts++;
      else rebels++;
    }
    return ghosts <= rebels ? 'ghost' : 'rebel';
  }

  public attachPeer(conn: DataConnection): void {
    const peerId = `p2p_${conn.peer.slice(-7)}`;

    conn.on('data', (raw: any) => {
      if (!raw || typeof raw !== 'object' || typeof raw.type !== 'string') return;
      if (raw.type === 'join_room') {
        const maxP = this.mode === 'coop' ? 4 : 8;
        if (this.players.size >= maxP) {
          conn.send({ type: 'error', message: `Room "${this.code}" is full (${maxP}/${maxP}).` });
          return;
        }
        const player: HostPeerPlayer = {
          id: peerId,
          callsign: safeStr(raw.callsign, 16, `GHOST-${peerId.slice(-3)}`).toUpperCase(),
          team: this.pickTeam(),
          ready: true,
          kills: 0,
          deaths: 0,
          headshots: 0,
          hp: 100,
          alive: true,
          downed: false,
          weaponId: 'scarl',
          conn,
        };
        this.players.set(peerId, player);
        const state = this.getRoomState();
        this.sendTo(player, { type: 'room_joined', room: state, selfId: peerId });
        this.broadcast({ type: 'room_state', room: state });
        this.broadcast({
          type: 'chat',
          speaker: 'CROSS-COM',
          text: `${player.callsign} connected via Internet P2P!`,
          tone: 'cyan',
        });
        if (this.status === 'playing') {
          this.sendTo(player, {
            type: 'match_start',
            room: state,
            missionId: this.missionId,
            mode: this.mode,
            difficulty: this.difficulty,
            scoreLimit: this.scoreLimit,
          });
        }
        return;
      }

      this.handleMessageFrom(peerId, raw);
    });

    conn.on('close', () => {
      this.removePeer(peerId);
    });
    conn.on('error', () => {
      this.removePeer(peerId);
    });
  }

  private removePeer(peerId: string): void {
    const p = this.players.get(peerId);
    if (!p) return;
    this.players.delete(peerId);
    this.broadcast({ type: 'player_left', id: p.id, callsign: p.callsign });
    this.broadcast({ type: 'room_state', room: this.getRoomState() });
  }

  public handleLocalMessage(msg: any): void {
    this.handleMessageFrom(this.hostId, msg);
  }

  private checkVictory(): void {
    if (this.status !== 'playing' || this.mode === 'coop') return;
    let winner: string | null = null;
    if (this.mode === 'tdm') {
      if (this.scores.ghost >= this.scoreLimit) winner = 'GHOST TEAM';
      else if (this.scores.rebel >= this.scoreLimit) winner = 'AGUILA REBELS';
    } else if (this.mode === 'ffa') {
      for (const p of this.players.values()) {
        if (p.kills >= this.scoreLimit) {
          winner = p.callsign;
          break;
        }
      }
    }
    if (winner) {
      this.status = 'lobby';
      const st = this.getRoomState();
      this.broadcast({ type: 'match_over', winner, scores: st.scores, players: st.players });
      this.broadcast({ type: 'room_state', room: st });
    }
  }

  private handleMessageFrom(senderId: string, msg: any): void {
    const sender = this.players.get(senderId);
    if (!sender) return;

    switch (msg.type) {
      case 'ping':
        this.sendTo(sender, { type: 'pong', ts: msg.ts });
        break;

      case 'set_callsign':
        sender.callsign = safeStr(msg.callsign, 16, sender.callsign).toUpperCase();
        this.broadcast({ type: 'room_state', room: this.getRoomState() });
        break;

      case 'update_room': {
        if (senderId !== this.hostId || this.status === 'playing') return;
        if (['coop', 'tdm', 'ffa'].includes(msg.mode)) {
          this.mode = msg.mode;
          let idx = 0;
          for (const p of this.players.values()) {
            p.team = this.mode === 'coop' ? 'ghost' : this.mode === 'ffa' ? 'ffa' : idx % 2 === 0 ? 'ghost' : 'rebel';
            idx++;
          }
        }
        if (typeof msg.missionId === 'string') this.missionId = safeStr(msg.missionId, 32, this.missionId);
        if (['normal', 'veteran', 'ghost'].includes(msg.difficulty)) this.difficulty = msg.difficulty;
        if (msg.scoreLimit) this.scoreLimit = Math.max(5, Math.min(50, Number(msg.scoreLimit) || 15));
        if (msg.botCount !== undefined) this.botCount = Math.max(0, Math.min(6, Number(msg.botCount) || 0));
        this.broadcast({ type: 'room_state', room: this.getRoomState() });
        break;
      }

      case 'switch_team': {
        if (this.mode !== 'tdm' || this.status === 'playing') return;
        sender.team = sender.team === 'ghost' ? 'rebel' : 'ghost';
        this.broadcast({ type: 'room_state', room: this.getRoomState() });
        break;
      }

      case 'start_match': {
        if (senderId !== this.hostId) return;
        this.status = 'playing';
        this.scores = { ghost: 0, rebel: 0 };
        for (const p of this.players.values()) {
          p.kills = 0;
          p.deaths = 0;
          p.headshots = 0;
          p.hp = 100;
          p.alive = true;
          p.downed = false;
        }
        const st = this.getRoomState();
        this.broadcast({
          type: 'match_start',
          room: st,
          missionId: this.missionId,
          mode: this.mode,
          difficulty: this.difficulty,
          scoreLimit: this.scoreLimit,
        });
        break;
      }

      case 'chat': {
        const text = safeStr(msg.text, 140, '');
        if (!text) return;
        this.broadcast({
          type: 'chat',
          speaker: sender.callsign,
          text,
          tone: sender.team === 'rebel' ? 'amber' : 'cyan',
        });
        break;
      }

      case 'player_state': {
        if (this.status !== 'playing') return;
        sender.hp = typeof msg.hp === 'number' ? msg.hp : sender.hp;
        sender.alive = typeof msg.alive === 'boolean' ? msg.alive : sender.alive;
        sender.downed = typeof msg.downed === 'boolean' ? msg.downed : sender.downed;
        sender.weaponId = (typeof msg.weaponId === 'string' ? msg.weaponId : sender.weaponId) as WeaponId;
        this.broadcast(
          {
            type: 'player_state',
            id: sender.id,
            callsign: sender.callsign,
            team: sender.team,
            x: msg.x,
            y: msg.y,
            z: msg.z,
            yaw: msg.yaw,
            pitch: msg.pitch,
            crouching: !!msg.crouching,
            moving: !!msg.moving,
            weaponId: sender.weaponId,
            hp: sender.hp,
            alive: sender.alive,
            downed: sender.downed,
          },
          sender.id
        );
        break;
      }

      case 'shot':
      case 'grenade':
      case 'smoke':
      case 'artillery':
      case 'uav': {
        if (this.status !== 'playing') return;
        this.broadcast(
          {
            ...msg,
            id: sender.id,
            callsign: sender.callsign,
            team: sender.team,
          },
          sender.id
        );
        break;
      }

      case 'bot_kill_event': {
        if (this.status !== 'playing' || senderId !== this.hostId) return;
        if (this.mode === 'tdm') {
          if (msg.killerTeam === 'ghost') this.scores.ghost++;
          else if (msg.killerTeam === 'rebel') this.scores.rebel++;
        }
        if (msg.killerPlayerId) {
          const kp = this.players.get(msg.killerPlayerId);
          if (kp) {
            kp.kills++;
            if (msg.headshot) kp.headshots++;
          }
        }
        this.broadcast({
          type: 'kill_event',
          killerId: msg.killerPlayerId || 'bot',
          killerCallsign: safeStr(msg.killerCallsign, 18, 'BOT'),
          killerTeam: msg.killerTeam || 'ghost',
          victimId: msg.victimId || 'bot',
          victimCallsign: safeStr(msg.victimCallsign, 18, 'BOT'),
          victimTeam: msg.victimTeam || 'rebel',
          weaponId: msg.weaponId || 'scarl',
          headshot: !!msg.headshot,
          scores: { ...this.scores },
        });
        this.broadcast({ type: 'room_state', room: this.getRoomState() });
        this.checkVictory();
        break;
      }

      case 'hit_player': {
        if (this.status !== 'playing' || this.mode === 'coop') return;
        const victim = this.players.get(msg.targetId);
        if (!victim || !victim.alive || victim.id === sender.id) return;
        if (this.mode === 'tdm' && victim.team === sender.team) return;

        const dmg = Math.max(1, Math.min(350, Number(msg.damage) || 20));
        victim.hp = Math.max(0, victim.hp - dmg);
        this.sendTo(victim, {
          type: 'damaged',
          attackerId: sender.id,
          attackerCallsign: sender.callsign,
          fromPos: msg.fromPos,
          damage: dmg,
          hp: victim.hp,
          headshot: !!msg.headshot,
        });

        if (victim.hp <= 0) {
          victim.alive = false;
          victim.deaths++;
          sender.kills++;
          if (msg.headshot) sender.headshots++;
          if (this.mode === 'tdm') {
            if (sender.team === 'ghost') this.scores.ghost++;
            else this.scores.rebel++;
          }
          this.broadcast({
            type: 'kill_event',
            killerId: sender.id,
            killerCallsign: sender.callsign,
            killerTeam: sender.team,
            victimId: victim.id,
            victimCallsign: victim.callsign,
            victimTeam: victim.team,
            weaponId: msg.weaponId || sender.weaponId,
            headshot: !!msg.headshot,
            scores: { ...this.scores },
          });
          this.broadcast({ type: 'room_state', room: this.getRoomState() });
          this.checkVictory();
        }
        break;
      }

      case 'respawned': {
        sender.hp = 100;
        sender.alive = true;
        sender.downed = false;
        this.broadcast({ type: 'room_state', room: this.getRoomState() });
        break;
      }

      case 'revive_player': {
        if (this.mode !== 'coop') return;
        const target = this.players.get(msg.targetId);
        if (!target) return;
        target.downed = false;
        target.hp = 75;
        this.sendTo(target, { type: 'revived', byCallsign: sender.callsign });
        this.broadcast({
          type: 'chat',
          speaker: 'CROSS-COM',
          text: `${sender.callsign} revived ${target.callsign}!`,
          tone: 'cyan',
        });
        break;
      }

      case 'coop_world_state': {
        if (senderId !== this.hostId) return;
        this.broadcast(msg, this.hostId);
        break;
      }

      case 'coop_damage_enemy':
      case 'coop_damage_prop': {
        if (this.mode !== 'coop') return;
        const host = this.players.get(this.hostId);
        if (host && senderId !== this.hostId) {
          this.sendTo(host, { ...msg, shooterId: sender.id, shooterCallsign: sender.callsign });
        }
        break;
      }

      case 'coop_kill_credit': {
        if (senderId !== this.hostId) return;
        const shooter = this.players.get(msg.shooterId);
        if (shooter) {
          shooter.kills++;
          if (msg.headshot) shooter.headshots++;
          this.broadcast({
            type: 'kill_event',
            killerId: shooter.id,
            killerCallsign: shooter.callsign,
            killerTeam: 'ghost',
            victimId: msg.enemyId,
            victimCallsign: msg.enemyRole || 'HOSTILE',
            victimTeam: 'rebel',
            weaponId: msg.weaponId || shooter.weaponId,
            headshot: !!msg.headshot,
            scores: { ...this.scores },
          });
          this.broadcast({ type: 'room_state', room: this.getRoomState() });
        }
        break;
      }

      case 'coop_mission_end': {
        if (senderId !== this.hostId) return;
        this.status = 'lobby';
        const st = this.getRoomState();
        this.broadcast({ type: 'coop_mission_end', victory: !!msg.victory, players: st.players });
        this.broadcast({ type: 'room_state', room: st });
        break;
      }
    }
  }

  public destroy(): void {
    for (const p of this.players.values()) {
      try {
        p.conn?.close();
      } catch {
        // ignore
      }
    }
    this.players.clear();
  }
}
