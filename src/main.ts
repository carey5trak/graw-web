import './style.css';
import { DEFAULT_SETTINGS, GameEngine } from './game/engine';
import { MISSIONS } from './game/levels';
import { MultiplayerClient, NetworkTransport } from './game/net';
import {
  Difficulty,
  GameSettings,
  MissionStats,
  MultiplayerMode,
  PrimaryRifleId,
  RoomState,
  RoomSummary,
} from './game/types';

const STORAGE_KEY = 'graw_web_completed_v1';
const CAREER_KEY = 'graw_web_career_v1';
const SETTINGS_KEY = 'graw_web_settings_v1';
const CALLSIGN_KEY = 'graw_web_callsign_v1';
const SERVER_URL_KEY = 'graw_web_server_url_v1';

interface CareerStats {
  totalKills: number;
  totalHeadshots: number;
  opsCleared: number;
}

function loadCompleted(): Record<string, { kills: number; bestTime: number }> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function loadCareer(): CareerStats {
  try {
    return {
      totalKills: 0,
      totalHeadshots: 0,
      opsCleared: 0,
      ...JSON.parse(localStorage.getItem(CAREER_KEY) || '{}'),
    };
  } catch {
    return { totalKills: 0, totalHeadshots: 0, opsCleared: 0 };
  }
}

function saveCareerProgress(stats: MissionStats): void {
  const career = loadCareer();
  career.totalKills += stats.kills;
  career.totalHeadshots += stats.headshots;
  if (stats.victory) {
    const data = loadCompleted();
    const prev = data[stats.missionId];
    data[stats.missionId] = {
      kills: Math.max(prev?.kills ?? 0, stats.kills),
      bestTime: prev ? Math.min(prev.bestTime, Math.round(stats.timeSeconds)) : Math.round(stats.timeSeconds),
    };
    career.opsCleared = Object.keys(data).length;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }
  try {
    localStorage.setItem(CAREER_KEY, JSON.stringify(career));
  } catch {
    // ignore
  }
}

function getRankLabel(kills: number, opsCleared: number): string {
  const score = kills + opsCleared * 20;
  if (score >= 160) return 'GHOST LEAD';
  if (score >= 100) return 'CAPTAIN';
  if (score >= 60) return 'LIEUTENANT';
  if (score >= 30) return 'SERGEANT';
  if (score >= 12) return 'CORPORAL';
  return 'OPERATOR';
}

function loadSettings(): GameSettings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(s: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

function bootstrap(): void {
  const container = document.getElementById('canvas-container')!;
  const engine = new GameEngine(container);
  const net = new MultiplayerClient();

  let settings = loadSettings();
  engine.applySettings(settings);

  const mainMenu = document.getElementById('main-menu')!;
  const pauseOverlay = document.getElementById('pause-overlay')!;
  const debriefOverlay = document.getElementById('debrief-overlay')!;
  const settingsOverlay = document.getElementById('settings-overlay')!;
  const missionListEl = document.getElementById('mission-list')!;
  const briefingCardEl = document.getElementById('briefing-card')!;
  const primaryPickerEl = document.getElementById('primary-picker')!;
  const difficultyPickerEl = document.getElementById('difficulty-picker')!;
  const careerBadgeEl = document.getElementById('career-rank-badge')!;

  // Multiplayer DOM refs
  const tabSp = document.getElementById('tab-singleplayer')!;
  const tabMp = document.getElementById('tab-multiplayer')!;
  const spMenuView = document.getElementById('sp-menu-view')!;
  const mpMenuView = document.getElementById('mp-menu-view')!;
  const mpBrowserView = document.getElementById('mp-browser-view')!;
  const mpLobbyView = document.getElementById('mp-lobby-view')!;
  const mpConnPill = document.getElementById('mp-conn-pill')!;
  const mpCallsignInput = document.getElementById('mp-callsign-input') as HTMLInputElement;
  const mpJoinCodeInput = document.getElementById('mp-join-code-input') as HTMLInputElement;
  const mpErrorBanner = document.getElementById('mp-error-banner')!;
  const mpRoomListEl = document.getElementById('mp-room-list')!;
  const mpCreateModePicker = document.getElementById('mp-create-mode-picker')!;
  const mpCreateMapSelect = document.getElementById('mp-create-map-select') as HTMLSelectElement;
  const mpPrimaryPicker = document.getElementById('mp-primary-picker')!;
  const mpScorePicker = document.getElementById('mp-score-picker')!;
  const mpBotPicker = document.getElementById('mp-bot-picker')!;
  const btnTransportP2p = document.getElementById('btn-transport-p2p')!;
  const btnTransportWs = document.getElementById('btn-transport-ws')!;
  const mpServerUrlRow = document.getElementById('mp-server-url-row')!;
  const mpServerUrlInput = document.getElementById('mp-server-url-input') as HTMLInputElement;
  const btnMpConnectServer = document.getElementById('btn-mp-connect-server')!;
  const mpBrowserTitle = document.getElementById('mp-browser-title')!;
  const mpNetworkTip = document.getElementById('mp-network-tip')!;
  const btnMpRefresh = document.getElementById('btn-mp-refresh')!;
  const btnLobbyCopyInvite = document.getElementById('btn-lobby-copy-invite') as HTMLButtonElement;

  const lobbyRoomTitle = document.getElementById('lobby-room-title')!;
  const lobbyRoomCode = document.getElementById('lobby-room-code')!;
  const lobbyPlayerList = document.getElementById('lobby-player-list')!;
  const lobbyChatLog = document.getElementById('lobby-chat-log')!;
  const lobbyChatForm = document.getElementById('lobby-chat-form') as HTMLFormElement;
  const lobbyChatInput = document.getElementById('lobby-chat-input') as HTMLInputElement;
  const lobbyModePicker = document.getElementById('lobby-mode-picker')!;
  const lobbyMapSelect = document.getElementById('lobby-map-select') as HTMLSelectElement;
  const lobbyScorePicker = document.getElementById('lobby-score-picker')!;
  const lobbyBotPicker = document.getElementById('lobby-bot-picker')!;
  const lobbyWeaponPicker = document.getElementById('lobby-weapon-picker')!;
  const btnLobbySwitchTeam = document.getElementById('btn-lobby-switch-team') as HTMLButtonElement;
  const btnLobbyStart = document.getElementById('btn-lobby-start') as HTMLButtonElement;
  const lobbyStartSub = document.getElementById('lobby-start-sub')!;

  const ingameChatBox = document.getElementById('ingame-chat-box')!;
  const ingameChatInput = document.getElementById('ingame-chat-input') as HTMLInputElement;

  // Settings DOM refs
  const setSens = document.getElementById('set-sens') as HTMLInputElement;
  const setSensVal = document.getElementById('set-sens-val')!;
  const setFov = document.getElementById('set-fov') as HTMLInputElement;
  const setFovVal = document.getElementById('set-fov-val')!;
  const setVol = document.getElementById('set-vol') as HTMLInputElement;
  const setVolVal = document.getElementById('set-vol-val')!;
  const setMuted = document.getElementById('set-muted') as HTMLInputElement;
  const setInvertY = document.getElementById('set-invert-y') as HTMLInputElement;
  const setHighQuality = document.getElementById('set-high-quality') as HTMLInputElement;
  const setMiniRadar = document.getElementById('set-mini-radar') as HTMLInputElement;

  let activeMenuTab: 'sp' | 'mp' = 'sp';
  let selectedMissionIdx = 0;
  let selectedPrimary: PrimaryRifleId = 'scarl';
  let selectedDifficulty: Difficulty = 'normal';

  let mpCreateMode: MultiplayerMode = 'tdm';
  let mpCreateMissionId = MISSIONS[0].id;
  let mpCreateScoreLimit = 15;
  let mpCreateBotCount = 4;
  let openRooms: RoomSummary[] = [];

  // Settings Modal Wiring
  const syncSettingsUI = () => {
    setSens.value = String(settings.sensitivity);
    setSensVal.textContent = `${settings.sensitivity.toFixed(1)}x`;
    setFov.value = String(settings.fov);
    setFovVal.textContent = `${settings.fov}°`;
    setVol.value = String(Math.round(settings.volume * 100));
    setVolVal.textContent = `${Math.round(settings.volume * 100)}%`;
    setMuted.checked = settings.muted;
    setInvertY.checked = settings.invertY;
    setHighQuality.checked = settings.highQuality;
    setMiniRadar.checked = settings.showMiniRadar;
  };

  const applyAndSaveSettings = () => {
    settings = {
      sensitivity: Number(setSens.value),
      fov: Number(setFov.value),
      volume: Number(setVol.value) / 100,
      muted: setMuted.checked,
      invertY: setInvertY.checked,
      highQuality: setHighQuality.checked,
      showMiniRadar: setMiniRadar.checked,
    };
    syncSettingsUI();
    saveSettings(settings);
    engine.applySettings(settings);
  };

  [setSens, setFov, setVol, setMuted, setInvertY, setHighQuality, setMiniRadar].forEach((el) => {
    el.addEventListener('input', applyAndSaveSettings);
    el.addEventListener('change', applyAndSaveSettings);
  });

  const openSettings = () => {
    syncSettingsUI();
    settingsOverlay.classList.remove('hidden');
  };
  document.getElementById('btn-open-settings-menu')!.onclick = openSettings;
  document.getElementById('btn-open-settings-pause')!.onclick = openSettings;
  document.getElementById('btn-close-settings')!.onclick = () => {
    applyAndSaveSettings();
    settingsOverlay.classList.add('hidden');
  };

  // Persist callsign
  const savedCallsign = localStorage.getItem(CALLSIGN_KEY);
  if (savedCallsign) mpCallsignInput.value = savedCallsign;
  mpCallsignInput.addEventListener('change', () => {
    const val = mpCallsignInput.value.trim().toUpperCase().slice(0, 16) || 'MITCHELL';
    mpCallsignInput.value = val;
    localStorage.setItem(CALLSIGN_KEY, val);
    net.send({ type: 'set_callsign', callsign: val });
  });

  // Populate map selects
  const mapOptsHtml = MISSIONS.map(
    (m) => `<option value="${m.id}">${m.code}: ${m.title} (${m.timeOfDay.toUpperCase()})</option>`
  ).join('');
  mpCreateMapSelect.innerHTML = mapOptsHtml;
  lobbyMapSelect.innerHTML = mapOptsHtml;
  mpCreateMapSelect.onchange = () => {
    mpCreateMissionId = mpCreateMapSelect.value;
  };
  lobbyMapSelect.onchange = () => {
    if (net.isHost) net.updateRoom({ missionId: lobbyMapSelect.value });
  };

  const PRIMARY_RIFLES: { id: PrimaryRifleId; label: string }[] = [
    { id: 'scarl', label: 'FN SCAR-L' },
    { id: 'mrc', label: 'CRYE MR-C' },
    { id: 'm249', label: 'M249 SAW' },
  ];

  const MP_MODES: { id: MultiplayerMode; label: string }[] = [
    { id: 'tdm', label: 'TEAM DM' },
    { id: 'ffa', label: 'FREE-FOR-ALL' },
    { id: 'coop', label: 'CO-OP OPS' },
  ];

  const SCORE_LIMITS = [15, 25, 40];
  const BOT_OPTIONS = [0, 4, 6];

  const showMpError = (msg: string | null) => {
    if (!msg) {
      mpErrorBanner.classList.add('hidden');
    } else {
      mpErrorBanner.textContent = msg;
      mpErrorBanner.classList.remove('hidden');
    }
  };

  const setTransportUI = (mode: NetworkTransport, serverUrl?: string) => {
    showMpError(null);
    if (serverUrl !== undefined) {
      mpServerUrlInput.value = serverUrl;
      localStorage.setItem(SERVER_URL_KEY, serverUrl);
    }
    net.setTransport(mode, mpServerUrlInput.value);
    btnTransportP2p.classList.toggle('active', mode === 'p2p');
    btnTransportWs.classList.toggle('active', mode === 'ws');
    mpServerUrlRow.classList.toggle('hidden', mode !== 'ws');
    btnMpRefresh.classList.toggle('hidden', mode !== 'ws');
    mpBrowserTitle.textContent =
      mode === 'p2p' ? 'JOIN INTERNET P2P ROOM (WEBRTC)' : 'LIVE MULTIPLAYER ROOMS (WS SERVER)';
    mpNetworkTip.innerHTML =
      mode === 'p2p'
        ? '<b>INTERNET P2P (WEBRTC):</b> Works globally over the internet with zero server hosting or port forwarding. Create a room and share the 4-letter Room Code or Invite Link!'
        : '<b>SERVER RELAY (WS / CLOUD / LAN):</b> Connects via WebSocket (<code>wss://</code>/<code>ws://</code>). Run <code>npm run share</code> for an instant public internet link, or deploy to Render / Railway / Fly.io and paste the server URL above.';
    renderMpMenu();
  };

  btnTransportP2p.onclick = () => setTransportUI('p2p');
  btnTransportWs.onclick = () => setTransportUI('ws');
  btnMpConnectServer.onclick = () => {
    localStorage.setItem(SERVER_URL_KEY, mpServerUrlInput.value.trim());
    setTransportUI('ws', mpServerUrlInput.value.trim());
  };

  const savedServerUrl = localStorage.getItem(SERVER_URL_KEY);
  if (savedServerUrl) mpServerUrlInput.value = savedServerUrl;

  const setMenuTab = (tab: 'sp' | 'mp') => {
    activeMenuTab = tab;
    tabSp.classList.toggle('active', tab === 'sp');
    tabMp.classList.toggle('active', tab === 'mp');
    spMenuView.classList.toggle('hidden', tab !== 'sp');
    mpMenuView.classList.toggle('hidden', tab !== 'mp');
    if (tab === 'mp') {
      net.connect();
      net.requestRoomList();
      renderMpMenu();
    }
  };

  tabSp.onclick = () => setMenuTab('sp');
  tabMp.onclick = () => setMenuTab('mp');

  const renderCareerBadge = () => {
    const career = loadCareer();
    const completedCount = Object.keys(loadCompleted()).length;
    const rank = getRankLabel(career.totalKills, completedCount);
    careerBadgeEl.textContent = `RANK: ${rank} · ${career.totalKills} KILLS · ${completedCount}/${MISSIONS.length} OPS`;
  };

  const renderSpMenu = () => {
    renderCareerBadge();
    const completed = loadCompleted();

    missionListEl.innerHTML = MISSIONS.map((m, idx) => {
      const done = completed[m.id];
      const timeLabel = m.timeOfDay.toUpperCase();
      return `<button class="mission-item ${idx === selectedMissionIdx ? 'selected' : ''}" data-midx="${idx}">
        <div class="mi-top">
          <span>${m.code} // ${timeLabel}</span>
          <span class="mi-badge">${done ? `CLEARED (${done.bestTime}s)` : 'STANDBY'}</span>
        </div>
        <div class="mi-title">${m.title}</div>
        <div class="mi-loc">${m.location}</div>
      </button>`;
    }).join('');

    missionListEl.querySelectorAll<HTMLButtonElement>('.mission-item').forEach((btn) => {
      btn.onclick = () => {
        selectedMissionIdx = Number(btn.dataset.midx);
        renderSpMenu();
      };
    });

    const m = MISSIONS[selectedMissionIdx];
    briefingCardEl.innerHTML = `
      <h3>${m.code}: ${m.title}</h3>
      <p>${m.description}</p>
      <div class="briefing-tip">CROSS-COM INTEL: ${m.tacticalTip}</div>
    `;

    primaryPickerEl.innerHTML = PRIMARY_RIFLES.map(
      (w) => `<button class="pick-pill ${selectedPrimary === w.id ? 'active' : ''}" data-wid="${w.id}">${w.label}</button>`
    ).join('');
    primaryPickerEl.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => {
        selectedPrimary = btn.dataset.wid as PrimaryRifleId;
        renderSpMenu();
      };
    });

    const diffs: { id: Difficulty; label: string }[] = [
      { id: 'normal', label: 'NORMAL' },
      { id: 'veteran', label: 'VETERAN' },
      { id: 'ghost', label: 'GHOST' },
    ];
    difficultyPickerEl.innerHTML = diffs
      .map(
        (d) => `<button class="pick-pill ${selectedDifficulty === d.id ? 'active' : ''}" data-diff="${d.id}">${d.label}</button>`
      )
      .join('');
    difficultyPickerEl.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => {
        selectedDifficulty = btn.dataset.diff as Difficulty;
        renderSpMenu();
      };
    });
  };

  const renderMpMenu = () => {
    const room = net.currentRoom;
    mpBrowserView.classList.toggle('hidden', !!room);
    mpLobbyView.classList.toggle('hidden', !room);

    if (!room) {
      mpCreateModePicker.innerHTML = MP_MODES.map(
        (m) => `<button class="pick-pill ${mpCreateMode === m.id ? 'active' : ''}" data-mpmode="${m.id}">${m.label}</button>`
      ).join('');
      mpCreateModePicker.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
        btn.onclick = () => {
          mpCreateMode = btn.dataset.mpmode as MultiplayerMode;
          renderMpMenu();
        };
      });

      mpPrimaryPicker.innerHTML = PRIMARY_RIFLES.map(
        (w) => `<button class="pick-pill ${selectedPrimary === w.id ? 'active' : ''}" data-wid="${w.id}">${w.label}</button>`
      ).join('');
      mpPrimaryPicker.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
        btn.onclick = () => {
          selectedPrimary = btn.dataset.wid as PrimaryRifleId;
          renderMpMenu();
        };
      });

      mpScorePicker.innerHTML = SCORE_LIMITS.map(
        (s) => `<button class="pick-pill ${mpCreateScoreLimit === s ? 'active' : ''}" data-sc="${s}">${s} KILLS</button>`
      ).join('');
      mpScorePicker.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
        btn.onclick = () => {
          mpCreateScoreLimit = Number(btn.dataset.sc);
          renderMpMenu();
        };
      });

      mpBotPicker.innerHTML = BOT_OPTIONS.map(
        (b) => `<button class="pick-pill ${mpCreateBotCount === b ? 'active' : ''}" data-bots="${b}">${b === 0 ? 'NO BOTS' : `${b} BOTS`}</button>`
      ).join('');
      mpBotPicker.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
        btn.onclick = () => {
          mpCreateBotCount = Number(btn.dataset.bots);
          renderMpMenu();
        };
      });

      if (net.transport === 'p2p') {
        mpRoomListEl.innerHTML = `<div class="mp-room-empty">
          <b>DIRECT INTERNET P2P READY</b><br/><br/>
          Enter a friend's 4-letter Room Code above and click <b>JOIN CODE</b>,<br/>
          or click <b>CREATE MULTIPLAYER ROOM</b> on the right to host over the internet!
        </div>`;
      } else if (openRooms.length === 0) {
        mpRoomListEl.innerHTML = `<div class="mp-room-empty">NO ACTIVE ROOMS FOUND ON THIS SERVER — CREATE ONE ON THE RIGHT!</div>`;
      } else {
        mpRoomListEl.innerHTML = openRooms
          .map((r) => {
            const mDef = MISSIONS.find((m) => m.id === r.missionId);
            const mapName = mDef ? `${mDef.code} ${mDef.title}` : r.missionId;
            return `<div class="mp-room-card ${r.status === 'playing' ? 'playing' : ''}">
              <div>
                <div style="font-weight:700;color:#fff">${r.name} <span style="color:var(--cc-amber);font-family:var(--font-mono)">[${r.code}]</span></div>
                <div style="font-size:11px;font-family:var(--font-mono);color:#9cc4d6">
                  ${r.mode.toUpperCase()} · ${mapName} · ${r.playerCount}/${r.maxPlayers} OPS · ${r.botCount ? `${r.botCount} BOTS · ` : ''}${r.status === 'playing' ? 'IN PROGRESS' : 'IN LOBBY'}
                </div>
              </div>
              <button class="btn-secondary" data-join-room="${r.code}">JOIN</button>
            </div>`;
          })
          .join('');
        mpRoomListEl.querySelectorAll<HTMLButtonElement>('[data-join-room]').forEach((btn) => {
          btn.onclick = () => {
            showMpError(null);
            net.joinRoom(btn.dataset.joinRoom!, mpCallsignInput.value || 'MITCHELL');
          };
        });
      }
      return;
    }

    // Active Lobby View
    lobbyRoomTitle.textContent = `${room.name} (${room.mode.toUpperCase()})`;
    lobbyRoomCode.textContent = room.code;
    lobbyMapSelect.value = room.missionId;
    lobbyMapSelect.disabled = !net.isHost;

    lobbyPlayerList.innerHTML = room.players
      .map((p) => {
        const isHost = p.id === room.hostId;
        const isMe = p.id === net.selfId;
        const teamLabel =
          room.mode === 'coop'
            ? 'GHOST SQUAD'
            : room.mode === 'ffa'
            ? 'FREE-FOR-ALL'
            : p.team === 'ghost'
            ? 'GHOST TEAM'
            : 'AGUILA REBELS';
        return `<div class="lobby-player-row ${p.team === 'rebel' ? 'rebel' : ''}">
          <span>${isHost ? '★ ' : ''}${p.callsign}${isMe ? ' (YOU)' : ''}</span>
          <span>${teamLabel}</span>
        </div>`;
      })
      .join('');

    btnLobbySwitchTeam.classList.toggle('hidden', room.mode !== 'tdm');

    lobbyModePicker.innerHTML = MP_MODES.map(
      (m) =>
        `<button class="pick-pill ${room.mode === m.id ? 'active' : ''}" data-lmode="${m.id}" ${net.isHost ? '' : 'disabled'}>${m.label}</button>`
    ).join('');
    if (net.isHost) {
      lobbyModePicker.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
        btn.onclick = () => net.updateRoom({ mode: btn.dataset.lmode as MultiplayerMode });
      });
    }

    lobbyScorePicker.innerHTML = SCORE_LIMITS.map(
      (s) =>
        `<button class="pick-pill ${room.scoreLimit === s ? 'active' : ''}" data-lsc="${s}" ${net.isHost ? '' : 'disabled'}>${s} KILLS</button>`
    ).join('');
    if (net.isHost) {
      lobbyScorePicker.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
        btn.onclick = () => net.updateRoom({ scoreLimit: Number(btn.dataset.lsc) });
      });
    }

    lobbyBotPicker.innerHTML = BOT_OPTIONS.map(
      (b) =>
        `<button class="pick-pill ${(room.botCount ?? 0) === b ? 'active' : ''}" data-lbots="${b}" ${net.isHost ? '' : 'disabled'}>${b === 0 ? 'NO BOTS' : `${b} BOTS`}</button>`
    ).join('');
    if (net.isHost) {
      lobbyBotPicker.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
        btn.onclick = () => net.updateRoom({ botCount: Number(btn.dataset.lbots) });
      });
    }

    lobbyWeaponPicker.innerHTML = PRIMARY_RIFLES.map(
      (w) => `<button class="pick-pill ${selectedPrimary === w.id ? 'active' : ''}" data-wid="${w.id}">${w.label}</button>`
    ).join('');
    lobbyWeaponPicker.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => {
        selectedPrimary = btn.dataset.wid as PrimaryRifleId;
        renderMpMenu();
      };
    });

    btnLobbyStart.disabled = !net.isHost;
    lobbyStartSub.textContent = net.isHost
      ? 'START MATCH NOW FOR ALL OPERATORS IN ROOM'
      : `WAITING FOR HOST (${room.hostCallsign}) TO DEPLOY...`;
  };

  const appendLobbyChat = (speaker: string, text: string, tone: 'cyan' | 'amber' | 'red') => {
    const line = document.createElement('div');
    const col = tone === 'amber' ? 'var(--cc-amber)' : tone === 'red' ? '#ff7474' : 'var(--cc-cyan-bright)';
    line.innerHTML = `<b style="color:${col};font-family:var(--font-mono)">${speaker}:</b> ${text}`;
    lobbyChatLog.appendChild(line);
    lobbyChatLog.scrollTop = lobbyChatLog.scrollHeight;
  };

  net.callbacks = {
    onConnectionChange: (connected, pingMs, statusText) => {
      mpConnPill.classList.toggle('offline', !connected);
      mpConnPill.textContent =
        statusText || (connected ? (pingMs > 0 ? `ONLINE ${pingMs}MS` : 'ONLINE') : 'OFFLINE');
    },
    onRoomList: (rooms) => {
      openRooms = rooms;
      if (activeMenuTab === 'mp' && !net.currentRoom) renderMpMenu();
    },
    onRoomJoined: (room) => {
      showMpError(null);
      lobbyChatLog.innerHTML = '';
      appendLobbyChat('CROSS-COM', `Connected to room ${room.code}. Share code "${room.code}" with friends!`, 'amber');
      renderMpMenu();
    },
    onRoomState: (room) => {
      engine.syncRoomState(room);
      if (activeMenuTab === 'mp') renderMpMenu();
    },
    onRoomLeft: (rooms) => {
      openRooms = rooms;
      renderMpMenu();
    },
    onError: (msg) => {
      showMpError(msg);
    },
    onChat: (speaker, text, tone) => {
      appendLobbyChat(speaker, text, tone);
      if (engine.isRunning) {
        engine.hud.pushRadio(speaker, text, tone);
      }
    },
    onMatchStart: (room: RoomState) => {
      mainMenu.classList.add('hidden');
      pauseOverlay.classList.add('hidden');
      debriefOverlay.classList.add('hidden');
      settingsOverlay.classList.add('hidden');
      engine.startMultiplayerMatch(net, room, selectedPrimary);
    },
    onMatchOver: (winner, scores, players) => {
      engine.handleMpMatchOver(winner, scores, players);
    },
    onPlayerState: (msg) => engine.handleRemotePlayerState(msg),
    onPlayerLeft: (id, cs) => engine.handleRemotePlayerLeft(id, cs),
    onShot: (msg) => engine.handleRemoteShot(msg),
    onGrenade: (msg) => engine.handleRemoteGrenade(msg),
    onSmoke: (msg) => engine.handleRemoteSmoke(msg),
    onArtillery: (msg) => engine.handleRemoteArtillery(msg),
    onUav: (msg) => engine.handleRemoteUav(msg),
    onDamaged: (msg) => engine.handleNetDamaged(msg),
    onKillEvent: (entry) => engine.hud.pushKillFeed(entry),
    onRevived: (by) => engine.handleNetRevived(by),
    onCoopWorldState: (msg) => engine.handleCoopWorldState(msg),
    onCoopDamageEnemy: (msg) => engine.handleCoopDamageEnemy(msg),
    onCoopDamageProp: (msg) => engine.handleCoopDamageProp(msg),
    onCoopMissionEnd: (victory, players) => engine.handleCoopMissionEndRemote(victory, players),
  };

  document.getElementById('btn-mp-create')!.onclick = () => {
    showMpError(null);
    const cs = (mpCallsignInput.value.trim().toUpperCase() || 'MITCHELL').slice(0, 16);
    net.createRoom({
      callsign: cs,
      name: `${cs}'S SQUAD`,
      mode: mpCreateMode,
      missionId: mpCreateMissionId,
      difficulty: selectedDifficulty,
      scoreLimit: mpCreateScoreLimit,
      botCount: mpCreateMode === 'coop' ? 0 : mpCreateBotCount,
    });
  };

  document.getElementById('btn-mp-join-code')!.onclick = () => {
    showMpError(null);
    const code = mpJoinCodeInput.value.trim().toUpperCase();
    if (!code) {
      showMpError('Enter a 4-character Room Code.');
      return;
    }
    net.joinRoom(code, mpCallsignInput.value.trim().toUpperCase() || 'MITCHELL');
  };

  document.getElementById('btn-mp-refresh')!.onclick = () => net.requestRoomList();
  btnLobbyCopyInvite.onclick = async () => {
    const link = net.buildInviteLink();
    try {
      await navigator.clipboard.writeText(link);
      btnLobbyCopyInvite.textContent = 'INVITE COPIED!';
      setTimeout(() => {
        btnLobbyCopyInvite.textContent = 'COPY INVITE LINK';
      }, 2200);
    } catch {
      window.prompt('Copy this invite link:', link);
    }
  };
  btnLobbySwitchTeam.onclick = () => net.switchTeam();
  document.getElementById('btn-lobby-leave')!.onclick = () => net.leaveRoom();
  btnLobbyStart.onclick = () => {
    if (net.isHost) net.startMatch();
  };

  lobbyChatForm.onsubmit = (e) => {
    e.preventDefault();
    const txt = lobbyChatInput.value.trim();
    if (txt) {
      net.sendChat(txt);
      lobbyChatInput.value = '';
    }
  };

  engine.onOpenChatRequest = () => {
    ingameChatBox.classList.remove('hidden');
    ingameChatInput.value = '';
    setTimeout(() => ingameChatInput.focus(), 20);
  };

  ingameChatInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      const txt = ingameChatInput.value.trim();
      if (txt) net.sendChat(txt);
      ingameChatBox.classList.add('hidden');
      engine.closeChat(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      ingameChatBox.classList.add('hidden');
      engine.closeChat(true);
    }
  });

  const launchSingleplayer = () => {
    mainMenu.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    debriefOverlay.classList.add('hidden');
    settingsOverlay.classList.add('hidden');
    engine.startMission(MISSIONS[selectedMissionIdx], selectedPrimary, selectedDifficulty);
  };

  const returnToMenuOrLobby = () => {
    const wasMp = engine.isMultiplayer;
    engine.stop();
    ingameChatBox.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    debriefOverlay.classList.add('hidden');
    settingsOverlay.classList.add('hidden');
    mainMenu.classList.remove('hidden');
    if (wasMp) {
      if (net.currentRoom && net.currentRoom.status === 'playing') {
        net.leaveRoom();
      }
      setMenuTab('mp');
      renderMpMenu();
    } else {
      setMenuTab('sp');
      renderSpMenu();
    }
  };

  engine.onPauseChange = (paused) => {
    pauseOverlay.classList.toggle('hidden', !paused);
    if (!paused) settingsOverlay.classList.add('hidden');
    const restartBtn = document.getElementById('btn-restart')!;
    restartBtn.classList.toggle('hidden', engine.isMultiplayer);
    document.getElementById('btn-menu')!.textContent = engine.isMultiplayer ? 'LEAVE TO MP LOBBY' : 'RETURN TO HQ';
  };

  engine.onMissionEnd = (stats) => {
    saveCareerProgress(stats);
    pauseOverlay.classList.add('hidden');
    engine.hud.showDebrief(stats, selectedMissionIdx < MISSIONS.length - 1);
  };

  document.getElementById('btn-deploy')!.onclick = launchSingleplayer;
  document.getElementById('btn-resume')!.onclick = () => engine.resume();
  document.getElementById('btn-restart')!.onclick = launchSingleplayer;
  document.getElementById('btn-menu')!.onclick = returnToMenuOrLobby;
  document.getElementById('btn-debrief-retry')!.onclick = () => {
    if (engine.isMultiplayer) returnToMenuOrLobby();
    else launchSingleplayer();
  };
  document.getElementById('btn-debrief-menu')!.onclick = returnToMenuOrLobby;
  document.getElementById('btn-next-mission')!.onclick = () => {
    if (selectedMissionIdx < MISSIONS.length - 1) selectedMissionIdx++;
    launchSingleplayer();
  };

  const urlParams = new URLSearchParams(window.location.search);
  const inviteRoom = urlParams.get('room')?.trim().toUpperCase();
  const inviteServer = urlParams.get('server')?.trim();
  const inviteTransport = urlParams.get('transport') as NetworkTransport | null;

  const isLocalHost = /^(localhost|127\.|192\.168\.|10\.|172\.)/.test(window.location.hostname);
  const initialTransport: NetworkTransport =
    inviteTransport === 'p2p' || inviteTransport === 'ws'
      ? inviteTransport
      : inviteServer
      ? 'ws'
      : isLocalHost
      ? 'p2p'
      : 'ws';

  setTransportUI(initialTransport, inviteServer ?? mpServerUrlInput.value);
  renderSpMenu();

  if (inviteRoom) {
    setMenuTab('mp');
    mpJoinCodeInput.value = inviteRoom;
    const cs = mpCallsignInput.value.trim().toUpperCase() || 'MITCHELL';
    if (initialTransport === 'p2p') {
      net.joinRoom(inviteRoom, cs);
    } else {
      const prevList = net.callbacks.onRoomList;
      let autoJoined = false;
      net.callbacks.onRoomList = (rooms) => {
        prevList?.(rooms);
        if (!autoJoined) {
          autoJoined = true;
          net.joinRoom(inviteRoom, cs);
        }
      };
    }
  }
}

bootstrap();
