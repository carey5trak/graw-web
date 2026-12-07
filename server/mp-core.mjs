import { WebSocketServer, WebSocket } from 'ws';

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeId(prefix = 'p') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function makeRoomCode(existing) {
  for (let tries = 0; tries < 50; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!existing.has(code)) return code;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

function safeStr(v, maxLen = 24, fallback = 'GHOST') {
  if (typeof v !== 'string') return fallback;
  const cleaned = v.replace(/[<>]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

export function attachMultiplayerServer(httpServer, path = '/mp') {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Map(); // ws -> clientObj
  const rooms = new Map(); // code -> roomObj

  // Keepalive heartbeat every 25s so cloud proxies (Cloudflare/Render/Railway/Fly) never drop idle WebSockets
  const heartbeat = setInterval(() => {
    for (const [ws] of clients.entries()) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        // ignore
      }
    }
  }, 25000);
  wss.on('close', () => clearInterval(heartbeat));

  httpServer.on('upgrade', (req, socket, head) => {
    const urlPath = (req.url || '').split('?')[0];
    if (urlPath !== path) return;
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  function send(ws, msg) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  function broadcastRoom(room, msg, excludeId = null) {
    const raw = JSON.stringify(msg);
    for (const p of room.players.values()) {
      if (excludeId && p.id === excludeId) continue;
      if (p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(raw);
      }
    }
  }

  function serializeRoomSummary(room) {
    return {
      code: room.code,
      name: room.name,
      mode: room.mode,
      missionId: room.missionId,
      difficulty: room.difficulty,
      scoreLimit: room.scoreLimit,
      botCount: room.botCount || 0,
      status: room.status,
      playerCount: room.players.size,
      maxPlayers: room.mode === 'coop' ? 4 : 8,
      hostCallsign: room.players.get(room.hostId)?.callsign || 'HOST',
    };
  }

  function serializeRoomState(room) {
    return {
      ...serializeRoomSummary(room),
      hostId: room.hostId,
      scores: room.scores,
      players: Array.from(room.players.values()).map((p) => ({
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

  function broadcastRoomList() {
    const list = Array.from(rooms.values()).map(serializeRoomSummary);
    const raw = JSON.stringify({ type: 'room_list', rooms: list });
    for (const c of clients.values()) {
      if (!c.roomCode && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(raw);
      }
    }
  }

  function pickTeam(room) {
    if (room.mode === 'coop') return 'ghost';
    if (room.mode === 'ffa') return 'ffa';
    let ghosts = 0;
    let rebels = 0;
    for (const p of room.players.values()) {
      if (p.team === 'ghost') ghosts++;
      else rebels++;
    }
    return ghosts <= rebels ? 'ghost' : 'rebel';
  }

  function leaveCurrentRoom(client) {
    if (!client.roomCode) return;
    const room = rooms.get(client.roomCode);
    client.roomCode = null;
    if (!room) return;

    room.players.delete(client.id);
    if (room.players.size === 0) {
      rooms.delete(room.code);
      broadcastRoomList();
      return;
    }

    // Host migration if host left
    if (room.hostId === client.id) {
      const nextHost = room.players.values().next().value;
      room.hostId = nextHost.id;
      broadcastRoom(room, {
        type: 'chat',
        speaker: 'CROSS-COM',
        text: `${nextHost.callsign} is now Squad Host.`,
        tone: 'amber',
      });
    }

    broadcastRoom(room, { type: 'player_left', id: client.id, callsign: client.callsign });
    broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
    broadcastRoomList();
  }

  function checkMatchVictory(room) {
    if (room.status !== 'playing' || room.mode === 'coop') return;
    let winner = null;
    if (room.mode === 'tdm') {
      if (room.scores.ghost >= room.scoreLimit) winner = 'GHOST TEAM';
      else if (room.scores.rebel >= room.scoreLimit) winner = 'AGUILA REBELS';
    } else if (room.mode === 'ffa') {
      for (const p of room.players.values()) {
        if (p.kills >= room.scoreLimit) {
          winner = p.callsign;
          break;
        }
      }
    }
    if (winner) {
      room.status = 'lobby';
      broadcastRoom(room, {
        type: 'match_over',
        winner,
        scores: room.scores,
        players: serializeRoomState(room).players,
      });
      broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
      broadcastRoomList();
    }
  }

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const id = makeId('op');
    const client = {
      id,
      ws,
      callsign: `GHOST-${id.slice(-3).toUpperCase()}`,
      roomCode: null,
      team: 'ghost',
      ready: false,
      kills: 0,
      deaths: 0,
      headshots: 0,
      hp: 100,
      maxHp: 100,
      alive: true,
      downed: false,
      weaponId: 'scarl',
    };
    clients.set(ws, client);

    send(ws, {
      type: 'welcome',
      id,
      rooms: Array.from(rooms.values()).map(serializeRoomSummary),
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'ping': {
          send(ws, { type: 'pong', ts: msg.ts });
          break;
        }

        case 'list_rooms': {
          send(ws, {
            type: 'room_list',
            rooms: Array.from(rooms.values()).map(serializeRoomSummary),
          });
          break;
        }

        case 'set_callsign': {
          client.callsign = safeStr(msg.callsign, 16, client.callsign).toUpperCase();
          if (client.roomCode) {
            const room = rooms.get(client.roomCode);
            if (room) broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
          }
          break;
        }

        case 'create_room': {
          leaveCurrentRoom(client);
          client.callsign = safeStr(msg.callsign, 16, client.callsign).toUpperCase();
          const code = makeRoomCode(rooms);
          const mode = ['coop', 'tdm', 'ffa'].includes(msg.mode) ? msg.mode : 'tdm';
          const room = {
            code,
            name: safeStr(msg.name, 26, `${client.callsign}'S OP`),
            mode,
            missionId: safeStr(msg.missionId, 32, 'op01_contact'),
            difficulty: ['normal', 'veteran', 'ghost'].includes(msg.difficulty) ? msg.difficulty : 'normal',
            scoreLimit: Math.max(5, Math.min(50, Number(msg.scoreLimit) || 15)),
            botCount: Math.max(0, Math.min(6, Number(msg.botCount) || 0)),
            status: 'lobby',
            hostId: client.id,
            scores: { ghost: 0, rebel: 0 },
            players: new Map(),
          };
          client.team = mode === 'ffa' ? 'ffa' : 'ghost';
          client.ready = true;
          client.kills = 0;
          client.deaths = 0;
          client.headshots = 0;
          client.hp = 100;
          client.alive = true;
          client.downed = false;
          client.roomCode = code;
          room.players.set(client.id, client);
          rooms.set(code, room);

          send(ws, { type: 'room_joined', room: serializeRoomState(room), selfId: client.id });
          broadcastRoomList();
          break;
        }

        case 'join_room': {
          const code = safeStr(msg.code, 8, '').toUpperCase();
          const room = rooms.get(code);
          if (!room) {
            send(ws, { type: 'error', message: `Room "${code}" not found.` });
            return;
          }
          const maxP = room.mode === 'coop' ? 4 : 8;
          if (room.players.size >= maxP) {
            send(ws, { type: 'error', message: `Room "${code}" is full (${maxP}/${maxP}).` });
            return;
          }

          leaveCurrentRoom(client);
          client.callsign = safeStr(msg.callsign, 16, client.callsign).toUpperCase();
          client.team = pickTeam(room);
          client.ready = true;
          client.kills = 0;
          client.deaths = 0;
          client.headshots = 0;
          client.hp = 100;
          client.alive = true;
          client.downed = false;
          client.roomCode = code;
          room.players.set(client.id, client);

          send(ws, { type: 'room_joined', room: serializeRoomState(room), selfId: client.id });
          broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
          broadcastRoom(room, {
            type: 'chat',
            speaker: 'CROSS-COM',
            text: `${client.callsign} joined the operation.`,
            tone: 'cyan',
          });

          // Support join-in-progress immediately!
          if (room.status === 'playing') {
            send(ws, {
              type: 'match_start',
              room: serializeRoomState(room),
              missionId: room.missionId,
              mode: room.mode,
              difficulty: room.difficulty,
              scoreLimit: room.scoreLimit,
            });
          }
          broadcastRoomList();
          break;
        }

        case 'leave_room': {
          leaveCurrentRoom(client);
          send(ws, {
            type: 'room_left',
            rooms: Array.from(rooms.values()).map(serializeRoomSummary),
          });
          break;
        }

        case 'update_room': {
          const room = rooms.get(client.roomCode);
          if (!room || room.hostId !== client.id || room.status === 'playing') return;
          if (['coop', 'tdm', 'ffa'].includes(msg.mode)) {
            room.mode = msg.mode;
            // Re-assign teams cleanly when switching mode
            let idx = 0;
            for (const p of room.players.values()) {
              p.team = room.mode === 'coop' ? 'ghost' : room.mode === 'ffa' ? 'ffa' : idx % 2 === 0 ? 'ghost' : 'rebel';
              idx++;
            }
          }
          if (typeof msg.missionId === 'string') room.missionId = safeStr(msg.missionId, 32, room.missionId);
          if (['normal', 'veteran', 'ghost'].includes(msg.difficulty)) room.difficulty = msg.difficulty;
          if (msg.scoreLimit) room.scoreLimit = Math.max(5, Math.min(50, Number(msg.scoreLimit) || 15));
          if (msg.botCount !== undefined) room.botCount = Math.max(0, Math.min(6, Number(msg.botCount) || 0));
          broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
          broadcastRoomList();
          break;
        }

        case 'switch_team': {
          const room = rooms.get(client.roomCode);
          if (!room || room.mode !== 'tdm' || room.status === 'playing') return;
          client.team = client.team === 'ghost' ? 'rebel' : 'ghost';
          broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
          break;
        }

        case 'start_match': {
          const room = rooms.get(client.roomCode);
          if (!room || room.hostId !== client.id) return;
          room.status = 'playing';
          room.scores = { ghost: 0, rebel: 0 };
          for (const p of room.players.values()) {
            p.kills = 0;
            p.deaths = 0;
            p.headshots = 0;
            p.hp = 100;
            p.alive = true;
            p.downed = false;
          }
          broadcastRoom(room, {
            type: 'match_start',
            room: serializeRoomState(room),
            missionId: room.missionId,
            mode: room.mode,
            difficulty: room.difficulty,
            scoreLimit: room.scoreLimit,
          });
          broadcastRoomList();
          break;
        }

        case 'chat': {
          const room = rooms.get(client.roomCode);
          if (!room) return;
          const text = safeStr(msg.text, 140, '');
          if (!text) return;
          broadcastRoom(room, {
            type: 'chat',
            speaker: client.callsign,
            text,
            tone: client.team === 'rebel' ? 'amber' : 'cyan',
          });
          break;
        }

        // ==================== REAL-TIME GAMEPLAY RELAY ====================
        case 'player_state': {
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'playing') return;
          client.hp = typeof msg.hp === 'number' ? msg.hp : client.hp;
          client.alive = typeof msg.alive === 'boolean' ? msg.alive : client.alive;
          client.downed = typeof msg.downed === 'boolean' ? msg.downed : client.downed;
          client.weaponId = typeof msg.weaponId === 'string' ? msg.weaponId : client.weaponId;
          broadcastRoom(
            room,
            {
              type: 'player_state',
              id: client.id,
              callsign: client.callsign,
              team: client.team,
              x: msg.x,
              y: msg.y,
              z: msg.z,
              yaw: msg.yaw,
              pitch: msg.pitch,
              crouching: !!msg.crouching,
              moving: !!msg.moving,
              weaponId: client.weaponId,
              hp: client.hp,
              alive: client.alive,
              downed: client.downed,
            },
            client.id
          );
          break;
        }

        case 'shot': {
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'playing') return;
          broadcastRoom(
            room,
            {
              type: 'shot',
              id: client.id,
              from: msg.from,
              to: msg.to,
              weaponId: msg.weaponId,
              tracerColor: msg.tracerColor,
            },
            client.id
          );
          break;
        }

        case 'grenade':
        case 'smoke':
        case 'artillery':
        case 'uav': {
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'playing') return;
          broadcastRoom(
            room,
            {
              ...msg,
              id: client.id,
              callsign: client.callsign,
              team: client.team,
            },
            client.id
          );
          break;
        }

        case 'bot_kill_event': {
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'playing' || room.hostId !== client.id) return;
          if (room.mode === 'tdm') {
            if (msg.killerTeam === 'ghost') room.scores.ghost++;
            else if (msg.killerTeam === 'rebel') room.scores.rebel++;
          }
          if (msg.killerPlayerId) {
            const kp = room.players.get(msg.killerPlayerId);
            if (kp) {
              kp.kills++;
              if (msg.headshot) kp.headshots++;
            }
          }
          broadcastRoom(room, {
            type: 'kill_event',
            killerId: msg.killerPlayerId || 'bot',
            killerCallsign: safeStr(msg.killerCallsign, 18, 'BOT'),
            killerTeam: msg.killerTeam || 'ghost',
            victimId: msg.victimId || 'bot',
            victimCallsign: safeStr(msg.victimCallsign, 18, 'BOT'),
            victimTeam: msg.victimTeam || 'rebel',
            weaponId: msg.weaponId || 'scarl',
            headshot: !!msg.headshot,
            scores: room.scores,
          });
          broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
          checkMatchVictory(room);
          break;
        }

        case 'hit_player': {
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'playing') return;
          if (room.mode === 'coop') return; // No friendly fire in Co-op
          const victim = room.players.get(msg.targetId);
          if (!victim || !victim.alive || victim.id === client.id) return;
          if (room.mode === 'tdm' && victim.team === client.team) return;

          const dmg = Math.max(1, Math.min(350, Number(msg.damage) || 20));
          victim.hp = Math.max(0, victim.hp - dmg);

          send(victim.ws, {
            type: 'damaged',
            attackerId: client.id,
            attackerCallsign: client.callsign,
            fromPos: msg.fromPos,
            damage: dmg,
            hp: victim.hp,
            headshot: !!msg.headshot,
          });

          if (victim.hp <= 0) {
            victim.alive = false;
            victim.deaths++;
            client.kills++;
            if (msg.headshot) client.headshots++;
            if (room.mode === 'tdm') {
              if (client.team === 'ghost') room.scores.ghost++;
              else room.scores.rebel++;
            }

            broadcastRoom(room, {
              type: 'kill_event',
              killerId: client.id,
              killerCallsign: client.callsign,
              killerTeam: client.team,
              victimId: victim.id,
              victimCallsign: victim.callsign,
              victimTeam: victim.team,
              weaponId: msg.weaponId || client.weaponId,
              headshot: !!msg.headshot,
              scores: room.scores,
            });
            broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
            checkMatchVictory(room);
          }
          break;
        }

        case 'respawned': {
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'playing') return;
          client.hp = 100;
          client.alive = true;
          client.downed = false;
          broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
          break;
        }

        case 'revive_player': {
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'playing' || room.mode !== 'coop') return;
          const target = room.players.get(msg.targetId);
          if (!target) return;
          target.downed = false;
          target.hp = 75;
          send(target.ws, { type: 'revived', byCallsign: client.callsign });
          broadcastRoom(room, {
            type: 'chat',
            speaker: 'CROSS-COM',
            text: `${client.callsign} revived ${target.callsign}!`,
            tone: 'cyan',
          });
          break;
        }

        // Co-op host-authoritative world state & client damage forwarding
        case 'coop_world_state': {
          const room = rooms.get(client.roomCode);
          if (!room || room.hostId !== client.id) return;
          broadcastRoom(room, msg, client.id);
          break;
        }

        case 'coop_damage_enemy':
        case 'coop_damage_prop': {
          const room = rooms.get(client.roomCode);
          if (!room || room.mode !== 'coop') return;
          const host = room.players.get(room.hostId);
          if (host && host.id !== client.id) {
            send(host.ws, { ...msg, shooterId: client.id, shooterCallsign: client.callsign });
          }
          break;
        }

        case 'coop_kill_credit': {
          const room = rooms.get(client.roomCode);
          if (!room || room.hostId !== client.id) return;
          const shooter = room.players.get(msg.shooterId);
          if (shooter) {
            shooter.kills++;
            if (msg.headshot) shooter.headshots++;
            broadcastRoom(room, {
              type: 'kill_event',
              killerId: shooter.id,
              killerCallsign: shooter.callsign,
              killerTeam: 'ghost',
              victimId: msg.enemyId,
              victimCallsign: msg.enemyRole || 'HOSTILE',
              victimTeam: 'rebel',
              weaponId: msg.weaponId || shooter.weaponId,
              headshot: !!msg.headshot,
              scores: room.scores,
            });
            broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
          }
          break;
        }

        case 'coop_mission_end': {
          const room = rooms.get(client.roomCode);
          if (!room || room.hostId !== client.id) return;
          room.status = 'lobby';
          broadcastRoom(room, {
            type: 'coop_mission_end',
            victory: !!msg.victory,
            players: serializeRoomState(room).players,
          });
          broadcastRoom(room, { type: 'room_state', room: serializeRoomState(room) });
          broadcastRoomList();
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(client);
      clients.delete(ws);
    });
  });

  return wss;
}
