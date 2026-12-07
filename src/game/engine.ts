import * as THREE from 'three';
import { AIController, AIShotEvent } from './ai';
import { SoundEngine } from './audio';
import { EffectsManager } from './effects';
import {
  buildUavDroneMesh,
  createEnemyEntity,
  createGhostSquad,
  createPvpBotEntity,
  createRemotePlayerEntity,
  createSupplyPickupMesh,
} from './entities';
import { HUDController } from './hud';
import { MISSIONS } from './levels';
import { MultiplayerClient } from './net';
import {
  CrossComFeedMode,
  DestructibleProp,
  Difficulty,
  GameSettings,
  MissionDef,
  MissionStats,
  MultiplayerMode,
  MultiplayerTeam,
  ObjectiveState,
  PrimaryRifleId,
  RemotePlayerEntity,
  RoomState,
  SoldierEntity,
  SquadOrderType,
  SupplyPickup,
  WeaponId,
  WeaponRuntime,
} from './types';
import {
  ALL_WEAPON_IDS,
  buildWeaponViewModel,
  createInitialArsenal,
  getLoadoutSlots,
  WeaponViewModel,
} from './weapons';
import { BuiltWorld, hasLineOfSight, raycastColliders, resolveCircleColliders, WorldBuilder } from './world';

const MP_SPAWNS: Record<
  string,
  { ghost: [number, number, number][]; rebel: [number, number, number][]; ffa: [number, number, number][] }
> = {
  op01_contact: {
    ghost: [[0, 0, 52], [-7, 0, 50], [7, 0, 50], [0, 0, 46]],
    rebel: [[0, 0, -48], [-8, 0, -44], [8, 0, -44], [0, 0, -39]],
    ffa: [[0, 0, 52], [0, 0, -48], [-24, 0, 2], [24, 0, 2], [-8, 0, 24], [8, 0, -20]],
  },
  op02_zocalo: {
    ghost: [[0, 0, 52], [-6, 0, 50], [6, 0, 50], [0, 0, 44]],
    rebel: [[0, 0, -46], [-8, 0, -43], [8, 0, -43], [0, 0, -36]],
    ffa: [[0, 0, 52], [0, 0, -46], [-28, 0, 0], [28, 0, 0], [-10, 0, 22], [10, 0, -22]],
  },
  op03_shanty: {
    ghost: [[0, 0, 48], [-5, 0, 46], [5, 0, 46], [0, 0, 41]],
    rebel: [[0, 0, -34], [-8, 0, -38], [8, 0, -38], [0, 0, -43]],
    ffa: [[0, 0, 48], [0, 0, -34], [-26, 0, 14], [26, 0, 14], [-10, 0, -18], [10, 0, 18]],
  },
  op04_nightfall: {
    ghost: [[0, 0, 54], [-6, 0, 52], [6, 0, 52], [0, 0, 48]],
    rebel: [[0, 0, -50], [-9, 0, -46], [9, 0, -46], [0, 0, -40]],
    ffa: [[0, 0, 54], [0, 0, -50], [-26, 0, 8], [26, 0, 8], [-10, 0, -24], [10, 0, 24]],
  },
  op05_fortress: {
    ghost: [[0, 0, 54], [-7, 0, 52], [7, 0, 52], [0, 0, 48]],
    rebel: [[0, 0, -48], [-10, 0, -44], [10, 0, -44], [0, 0, -38]],
    ffa: [[0, 0, 54], [0, 0, -48], [-32, 0, 14], [32, 0, 14], [-30, 0, -24], [30, 0, -24]],
  },
};

const BOT_CALLSIGNS = ['BOT-VIPER', 'BOT-HAWK', 'BOT-COBRA', 'BOT-RAVEN', 'BOT-WOLF', 'BOT-APEX'];

export const DEFAULT_SETTINGS: GameSettings = {
  sensitivity: 1.0,
  invertY: false,
  fov: 74,
  volume: 0.6,
  muted: false,
  highQuality: true,
  showMiniRadar: true,
};

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

function pointToSegmentDistance(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a);
  const lenSq = ab.lengthSq();
  if (lenSq < 0.0001) return p.distanceTo(a);
  const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / lenSq));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

export class GameEngine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pipCamera: THREE.PerspectiveCamera;
  private worldBuilder = new WorldBuilder();
  private ai = new AIController();
  public sound = new SoundEngine();
  public hud = new HUDController();

  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private world: BuiltWorld | null = null;
  private effects: EffectsManager | null = null;
  private mission: MissionDef = MISSIONS[0];
  private difficulty: Difficulty = 'normal';

  // Multiplayer state
  private net: MultiplayerClient | null = null;
  private mpMode: MultiplayerMode | null = null;
  private roomState: RoomState | null = null;
  private localTeam: MultiplayerTeam = 'ghost';
  private remotePlayers = new Map<string, RemotePlayerEntity>();
  private pvpBots: (SoldierEntity & { mpTeam: MultiplayerTeam; respawnTimer: number })[] = [];
  private netSendTimer = 0;
  private coopSyncTimer = 0;
  private respawnTimer = 0;
  private lastKillerCallsign = 'HOSTILE';
  private playerDowned = false;
  public chatOpen = false;

  // Entities & Pickups
  private ghosts: SoldierEntity[] = [];
  private enemies: SoldierEntity[] = [];
  private objectives: ObjectiveState[] = [];
  private pickups: SupplyPickup[] = [];
  private uavMesh: THREE.Group | null = null;
  private uavOrbitAngle = 0;

  // Player state
  private playerPos = new THREE.Vector3();
  private playerVelY = 0;
  private playerYaw = 0;
  private playerPitch = 0;
  private playerHp = 100;
  private playerMaxHp = 100;
  private playerAlive = true;
  private crouching = false;
  private leanState = 0;
  private currentLean = 0;
  private medkits = 2;
  private grenades = 3;
  private smokes = 2;
  private stepTimer = 0;
  private bobPhase = 0;
  private heartbeatTimer = 0;
  private isPlayerMoving = false;
  private isPlayerSprinting = false;

  // Weapons & Viewmodel Juice
  private loadoutSlots: WeaponId[] = getLoadoutSlots('scarl');
  private arsenal: Record<WeaponId, WeaponRuntime> = createInitialArsenal();
  private currentWeaponId: WeaponId = 'scarl';
  private viewModels = new Map<WeaponId, WeaponViewModel>();
  private weaponPivot = new THREE.Group();
  private muzzleLight = new THREE.PointLight(0xffbb55, 0, 9);
  private muzzleFlashTimer = 0;
  private adsAlpha = 0;
  private sprintAlpha = 0;
  private recoilKickZ = 0;
  private recoilKickPitch = 0;
  private boltKick = 0;
  private swayX = 0;
  private swayY = 0;
  private screenShake = 0;
  private triggerPulled = false;

  // Squad & Cross-Com Support
  private selectedGhost: string | 'all' = 'all';
  private ccFeedMode: CrossComFeedMode = 'uav';
  private uavActive = false;
  private uavTimer = 0;
  private uavCooldown = 0;
  private artyCooldown = 0;
  private nvgActive = false;
  private orderMarkerPos: THREE.Vector3 | null = null;
  private orderMarkerLabel = '';
  private orderMarkerTimer = 0;

  // Stats, Telemetry & Lifecycle
  private running = false;
  private paused = false;
  private tacMapOpen = false;
  private missionEnded = false;
  private missionTime = 0;
  private kills = 0;
  private headshots = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private animFrameId = 0;
  private lastTime = 0;
  private fpsSmoothed = 60;
  private telemetryTimer = 0;

  // Input state
  private keys = new Set<string>();
  private mouseDownLeft = false;
  private mouseDownRight = false;

  // Callbacks to main UI
  public onPauseChange?: (paused: boolean) => void;
  public onMissionEnd?: (stats: MissionStats) => void;
  public onOpenChatRequest?: () => void;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.08, 340);
    this.pipCamera = new THREE.PerspectiveCamera(58, 264 / 156, 0.2, 260);

    this.camera.add(this.weaponPivot);
    this.muzzleLight.position.set(0.2, -0.1, -0.7);
    this.camera.add(this.muzzleLight);

    for (const id of ALL_WEAPON_IDS) {
      const vm = buildWeaponViewModel(id);
      vm.root.visible = false;
      this.weaponPivot.add(vm.root);
      this.viewModels.set(id, vm);
    }

    this.bindEvents();
  }

  public applySettings(next: GameSettings): void {
    this.settings = { ...next };
    this.sound.setVolume(next.volume, next.muted);
    this.renderer.shadowMap.enabled = next.highQuality;
    this.renderer.setPixelRatio(next.highQuality ? Math.min(window.devicePixelRatio, 2) : 1);
    if (this.effects) this.effects.highQuality = next.highQuality;
    this.hud.setMiniRadarVisible(next.showMiniRadar);
    if (this.adsAlpha < 0.05) {
      this.camera.fov = next.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  public get isMultiplayer(): boolean {
    return this.mpMode !== null;
  }

  public get isRunning(): boolean {
    return this.running;
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      if (!locked && this.running && !this.tacMapOpen && !this.chatOpen && !this.missionEnded) {
        this.paused = true;
        this.mouseDownLeft = false;
        this.mouseDownRight = false;
        this.onPauseChange?.(true);
      } else if (locked && this.running) {
        this.paused = false;
        this.onPauseChange?.(false);
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.running || this.paused || this.tacMapOpen || this.chatOpen || this.missionEnded) return;
      if (document.pointerLockElement !== this.renderer.domElement) return;
      const w = this.arsenal[this.currentWeaponId];
      const baseSens = this.mouseDownRight
        ? w.spec.hasScopeOverlay
          ? 0.00055
          : 0.0012
        : 0.0021;
      const sens = baseSens * this.settings.sensitivity;
      const ySign = this.settings.invertY ? -1 : 1;
      this.playerYaw -= e.movementX * sens;
      this.playerPitch = Math.max(-1.38, Math.min(1.38, this.playerPitch - e.movementY * sens * ySign));

      // Subtle weapon lag sway
      this.swayX = Math.max(-0.028, Math.min(0.028, this.swayX - e.movementX * 0.00014));
      this.swayY = Math.max(-0.022, Math.min(0.022, this.swayY + e.movementY * 0.00014));
    });

    document.addEventListener('mousedown', (e) => {
      if (!this.running || this.paused || this.tacMapOpen || this.chatOpen || this.missionEnded) return;
      if (document.pointerLockElement !== this.renderer.domElement) {
        this.requestPointerLock();
        return;
      }
      if (!this.playerAlive || this.playerDowned) return;
      if (e.button === 0) {
        this.mouseDownLeft = true;
        this.triggerPulled = true;
      } else if (e.button === 2) {
        this.mouseDownRight = true;
      }
    });

    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.mouseDownLeft = false;
        this.triggerPulled = false;
      } else if (e.button === 2) {
        this.mouseDownRight = false;
      }
    });

    document.addEventListener('contextmenu', (e) => {
      if (this.running) e.preventDefault();
    });

    document.addEventListener(
      'wheel',
      (e) => {
        if (!this.running || this.paused || this.tacMapOpen || this.chatOpen || this.missionEnded) return;
        const idx = this.loadoutSlots.indexOf(this.currentWeaponId);
        const dir = e.deltaY > 0 ? 1 : -1;
        const next = this.loadoutSlots[(idx + dir + this.loadoutSlots.length) % this.loadoutSlots.length];
        this.switchWeapon(next);
      },
      { passive: true }
    );

    document.addEventListener('keydown', (e) => {
      if (!this.running) return;
      if (this.chatOpen) return;

      const code = e.code;

      if (code === 'Enter' && this.mpMode && !this.paused && !this.tacMapOpen && !this.missionEnded) {
        e.preventDefault();
        this.openChat();
        return;
      }

      if (code === 'Tab' || code === 'KeyM') {
        e.preventDefault();
        if (!this.missionEnded) this.toggleTacMap();
        return;
      }

      if (code === 'Escape' && this.tacMapOpen) {
        e.preventDefault();
        this.toggleTacMap(false);
        return;
      }

      this.keys.add(code);
      if (this.paused || this.tacMapOpen || this.missionEnded) return;
      if (!this.playerAlive || this.playerDowned) return;

      if (code === 'Digit1') this.switchWeapon(this.loadoutSlots[0]);
      else if (code === 'Digit2') this.switchWeapon(this.loadoutSlots[1]);
      else if (code === 'Digit3') this.switchWeapon(this.loadoutSlots[2]);
      else if (code === 'Digit4') this.switchWeapon(this.loadoutSlots[3]);
      else if (code === 'KeyR') this.startReload();
      else if (code === 'KeyB') this.toggleFireMode();
      else if (code === 'KeyG') this.throwPlayerGrenade('frag');
      else if (code === 'KeyZ') this.throwPlayerGrenade('smoke');
      else if (code === 'ControlLeft' || code === 'ControlRight' || code === 'KeyC') {
        this.crouching = !this.crouching;
      } else if (code === 'KeyN') this.toggleNvg();
      else if (code === 'KeyV') this.deployUav();
      else if (code === 'KeyX') this.callArtilleryAtCrosshair();
      else if (code === 'KeyT') this.cycleCrossComFeed();
      else if (code === 'KeyH') this.useMedkitOrRevive();
      else if (code === 'KeyF' && this.ghosts.length > 0) this.issueContextCrosshairOrder();
      else if (code === 'F1') {
        e.preventDefault();
        this.selectedGhost = 'all';
        this.sound.playRadioBeep('order');
      } else if (code === 'F2') {
        e.preventDefault();
        this.selectedGhost = 'ghost_allen';
        this.sound.playRadioBeep('order');
      } else if (code === 'F3') {
        e.preventDefault();
        this.selectedGhost = 'ghost_brown';
        this.sound.playRadioBeep('order');
      } else if (code === 'F4') {
        e.preventDefault();
        this.selectedGhost = 'ghost_kirkland';
        this.sound.playRadioBeep('order');
      } else if (code === 'Digit5' && this.ghosts.length > 0) this.issueOrderAtCrosshair('move');
      else if (code === 'Digit6' && this.ghosts.length > 0) this.issueSquadCommand('follow', null);
      else if (code === 'Digit7' && this.ghosts.length > 0) this.issueOrderAtCrosshair('attack');
      else if (code === 'Digit8' && this.ghosts.length > 0) this.issueSquadCommand('cover', null);
    });

    document.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    const tacCanvas = document.getElementById('tacmap-canvas')!;
    tacCanvas.addEventListener('mousedown', (e) => {
      if (!this.tacMapOpen || !this.running) return;
      const worldPt = this.hud.mapCanvasPointToWorld(this.mission, e.clientX, e.clientY);
      if (e.button === 2) {
        this.triggerArtilleryAt(worldPt);
      } else if (this.ghosts.length > 0) {
        if (e.shiftKey) this.issueSquadCommand('attack', worldPt);
        else this.issueSquadCommand('move', worldPt);
      }
    });

    document.querySelectorAll<HTMLButtonElement>('[data-tac-order]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ord = btn.dataset.tacOrder;
        if (ord === 'follow' && this.ghosts.length > 0) this.issueSquadCommand('follow', null);
        else if (ord === 'cover' && this.ghosts.length > 0) this.issueSquadCommand('cover', null);
        else if (ord === 'uav') this.deployUav();
      });
    });

    document.getElementById('btn-close-tacmap')?.addEventListener('click', () => {
      this.toggleTacMap(false);
    });
  }

  public openChat(): void {
    this.chatOpen = true;
    this.keys.clear();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.onOpenChatRequest?.();
  }

  public closeChat(relock = true): void {
    this.chatOpen = false;
    if (relock && this.running && !this.paused && !this.tacMapOpen && !this.missionEnded) {
      this.requestPointerLock();
    }
  }

  // =========================================================================
  // MISSION & MULTIPLAYER LIFECYCLE
  // =========================================================================
  public startMission(mission: MissionDef, primaryRifle: PrimaryRifleId, difficulty: Difficulty): void {
    this.mpMode = null;
    this.net = null;
    this.roomState = null;
    this.localTeam = 'ghost';
    this.initSceneForMatch(mission, primaryRifle, difficulty, null);
  }

  public startMultiplayerMatch(
    net: MultiplayerClient,
    room: RoomState,
    primaryRifle: PrimaryRifleId
  ): void {
    this.net = net;
    this.mpMode = room.mode;
    this.roomState = room;
    const me = room.players.find((p) => p.id === net.selfId);
    this.localTeam = me?.team ?? 'ghost';
    const mission = MISSIONS.find((m) => m.id === room.missionId) || MISSIONS[0];
    this.initSceneForMatch(mission, primaryRifle, room.difficulty, room);
  }

  private initSceneForMatch(
    mission: MissionDef,
    primaryRifle: PrimaryRifleId,
    difficulty: Difficulty,
    room: RoomState | null
  ): void {
    this.stop();
    this.sound.unlock();
    this.sound.setVolume(this.settings.volume, this.settings.muted);

    this.mission = mission;
    this.difficulty = difficulty;
    this.mpMode = room ? room.mode : null;
    this.roomState = room;

    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }
    this.remotePlayers.clear();
    this.pvpBots = [];
    this.pickups = [];

    this.scene.fog = new THREE.Fog(mission.fogHex, mission.fogNear, mission.fogFar);
    this.scene.background = new THREE.Color(mission.fogHex);
    this.scene.add(this.camera);

    this.world = this.worldBuilder.build(mission);
    this.scene.add(this.world.group);

    if (this.mpMode === 'tdm' || this.mpMode === 'ffa') {
      for (const prop of this.world.destructibles) {
        if (prop.kind !== 'barrel' && prop.kind !== 'crate') {
          prop.destroyed = true;
          prop.mesh.visible = false;
          if (prop.colliderId) {
            const idx = this.world.colliders.findIndex((c) => c.id === prop.colliderId);
            if (idx !== -1) this.world.colliders.splice(idx, 1);
          }
        }
      }
    }

    this.effects = new EffectsManager(this.scene);
    this.effects.highQuality = this.settings.highQuality;

    this.uavMesh = buildUavDroneMesh();
    this.uavMesh.position.set(0, 34, 0);
    this.scene.add(this.uavMesh);

    this.spawnPlayerAtModePoint();
    this.playerVelY = 0;
    this.playerPitch = 0;
    this.playerMaxHp = this.mpMode ? 100 : difficulty === 'ghost' ? 85 : difficulty === 'veteran' ? 100 : 120;
    this.playerHp = this.playerMaxHp;
    this.playerAlive = true;
    this.playerDowned = false;
    this.respawnTimer = 0;
    this.crouching = false;
    this.currentLean = 0;
    this.medkits = this.mpMode === 'tdm' || this.mpMode === 'ffa' ? 1 : difficulty === 'ghost' ? 2 : 3;
    this.grenades = 3;
    this.smokes = 2;

    // Loadout slots (Slot 1 = selected primary rifle: SCAR-L, CRYE MR-C, or M249 SAW)
    this.loadoutSlots = getLoadoutSlots(primaryRifle);
    this.hud.setLoadoutSlots(this.loadoutSlots);
    this.arsenal = createInitialArsenal();
    this.switchWeapon(primaryRifle, true);

    this.ghosts = [];
    this.enemies = [];
    this.objectives = [];

    if (!this.mpMode) {
      this.ghosts = createGhostSquad(mission.playerSpawn);
      for (const g of this.ghosts) this.scene.add(g.mesh);
      this.enemies = mission.enemies.map((ed) => {
        const e = createEnemyEntity(ed, difficulty);
        this.scene.add(e.mesh);
        return e;
      });
      this.objectives = mission.objectives.map((def, idx) => ({
        def,
        completed: false,
        active: idx === 0,
        progress: 0,
      }));
    } else if (this.mpMode === 'coop') {
      if (this.net?.isHost && (room?.players.length ?? 1) === 1) {
        this.ghosts = createGhostSquad(mission.playerSpawn);
        for (const g of this.ghosts) this.scene.add(g.mesh);
      }
      this.enemies = mission.enemies.map((ed) => {
        const e = createEnemyEntity(ed, difficulty);
        this.scene.add(e.mesh);
        return e;
      });
      this.objectives = mission.objectives.map((def, idx) => ({
        def,
        completed: false,
        active: idx === 0,
        progress: 0,
      }));
    } else if ((this.mpMode === 'tdm' || this.mpMode === 'ffa') && room && (room.botCount ?? 0) > 0 && this.net?.isHost) {
      // Spawn AI Bot Fill for TDM / FFA!
      const pool = MP_SPAWNS[mission.id] || MP_SPAWNS.op01_contact;
      const count = Math.min(6, room.botCount ?? 0);
      for (let i = 0; i < count; i++) {
        const team: MultiplayerTeam = this.mpMode === 'ffa' ? 'ffa' : i % 2 === 0 ? 'rebel' : 'ghost';
        const spawns = team === 'ghost' ? pool.ghost : team === 'rebel' ? pool.rebel : pool.ffa;
        const pt = spawns[i % spawns.length];
        const bot = createPvpBotEntity(`bot_${i}`, BOT_CALLSIGNS[i % BOT_CALLSIGNS.length], team, pt);
        this.scene.add(bot.mesh);
        this.pvpBots.push(bot);
      }
    }

    if (room && this.net) {
      for (const rp of room.players) {
        if (rp.id !== this.net.selfId) {
          this.ensureRemotePlayer(rp.id, rp.callsign, rp.team);
        }
      }
    }

    this.selectedGhost = 'all';
    this.ccFeedMode = 'uav';
    this.uavActive = false;
    this.uavTimer = 0;
    this.uavCooldown = 0;
    this.artyCooldown = 0;
    this.nvgActive = false;
    this.hud.setNvgActive(false);
    this.hud.setScopeOverlay(false);
    this.hud.setRespawnState(false, 0, '');
    this.hud.setMiniRadarVisible(this.settings.showMiniRadar);
    this.hud.clearRadio();
    this.orderMarkerPos = null;
    this.orderMarkerTimer = 0;

    this.missionTime = 0;
    this.kills = 0;
    this.headshots = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.missionEnded = false;
    this.tacMapOpen = false;
    this.chatOpen = false;
    this.paused = false;
    this.running = true;

    this.hud.setVisible(true);
    this.sound.playRadioBeep('objective');

    if (this.mpMode === 'tdm') {
      const botNote = this.pvpBots.length > 0 ? ` + ${this.pvpBots.length} AI BOTS` : '';
      this.hud.pushRadio(
        'CROSS-COM',
        `TDM LIVE (${room?.code}${botNote}) — ${this.localTeam === 'ghost' ? 'GHOST TEAM' : 'AGUILA REBELS'}. Goal: ${room?.scoreLimit} kills!`,
        'amber'
      );
      this.hud.pushRadio('SYSTEM', '[Z] Smoke Grenade · [ENTER] Radio Chat · [M/TAB] Scoreboard.', 'cyan');
    } else if (this.mpMode === 'ffa') {
      this.hud.pushRadio('CROSS-COM', `FREE-FOR-ALL LIVE (${room?.code}) — First to ${room?.scoreLimit} kills wins!`, 'amber');
    } else if (this.mpMode === 'coop') {
      this.hud.pushRadio('OVERLORD', `CO-OP ${mission.code}: ${mission.objectives[0].title}. Press [H] to revive downed teammates!`, 'amber');
    } else {
      this.hud.pushRadio('OVERLORD', `${mission.code} ${mission.title} is live. ${mission.objectives[0].title}.`, 'amber');
      if (mission.timeOfDay === 'night') {
        this.hud.pushRadio('ALLEN', 'Visibility is zero — press [N] for Night Vision or [Z] for Smoke cover.', 'cyan');
      } else {
        this.hud.pushRadio('ALLEN', 'Ghost Team ready for orders [F]. Press [Z] for M18 Smoke cover.', 'cyan');
      }
    }

    this.requestPointerLock();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private spawnPlayerAtModePoint(): void {
    const pool = MP_SPAWNS[this.mission.id] || MP_SPAWNS.op01_contact;
    if (!this.mpMode || this.mpMode === 'coop') {
      const idx =
        this.roomState && this.net
          ? Math.max(0, this.roomState.players.findIndex((p) => p.id === this.net!.selfId))
          : 0;
      const offsetX = this.mpMode === 'coop' ? (idx - 1.5) * 2.2 : 0;
      this.playerPos.set(this.mission.playerSpawn[0] + offsetX, 0, this.mission.playerSpawn[2]);
      this.playerYaw = this.mission.playerYaw;
      return;
    }

    const candidates =
      this.mpMode === 'ffa'
        ? pool.ffa
        : this.localTeam === 'rebel'
        ? pool.rebel
        : pool.ghost;

    let bestPt = candidates[Math.floor(Math.random() * candidates.length)];
    let bestMinDist = -1;
    for (const pt of candidates) {
      const v = new THREE.Vector3(pt[0], pt[1], pt[2]);
      let minD = 999;
      for (const rp of this.remotePlayers.values()) {
        if (!rp.alive) continue;
        if (this.mpMode === 'tdm' && rp.team === this.localTeam) continue;
        minD = Math.min(minD, v.distanceTo(rp.position));
      }
      for (const b of this.pvpBots) {
        if (!b.alive) continue;
        if (this.mpMode === 'tdm' && b.mpTeam === this.localTeam) continue;
        minD = Math.min(minD, v.distanceTo(b.position));
      }
      if (minD > bestMinDist) {
        bestMinDist = minD;
        bestPt = pt;
      }
    }

    this.playerPos.set(bestPt[0], 0, bestPt[2]);
    this.playerYaw = Math.atan2(-bestPt[0], -bestPt[2]) + Math.PI;
  }

  // =========================================================================
  // MULTIPLAYER NETWORK HANDLERS
  // =========================================================================
  public syncRoomState(room: RoomState): void {
    this.roomState = room;
    if (!this.running || !this.mpMode || !this.net) return;
    const activeIds = new Set(room.players.map((p) => p.id));
    for (const p of room.players) {
      if (p.id === this.net.selfId) {
        this.localTeam = p.team;
        this.kills = p.kills;
      } else {
        this.ensureRemotePlayer(p.id, p.callsign, p.team);
      }
    }
    for (const [id, rp] of this.remotePlayers.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rp.mesh);
        this.remotePlayers.delete(id);
      }
    }
  }

  private ensureRemotePlayer(id: string, callsign: string, team: MultiplayerTeam): RemotePlayerEntity {
    let rp = this.remotePlayers.get(id);
    if (!rp) {
      rp = createRemotePlayerEntity({ id, callsign, team });
      this.scene.add(rp.mesh);
      this.remotePlayers.set(id, rp);
    } else {
      rp.callsign = callsign;
      rp.team = team;
    }
    return rp;
  }

  public handleRemotePlayerState(msg: {
    id: string;
    callsign: string;
    team: MultiplayerTeam;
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
  }): void {
    if (!this.running || !this.mpMode) return;
    const rp = this.ensureRemotePlayer(msg.id, msg.callsign, msg.team);
    const jumpDist = rp.position.distanceTo(new THREE.Vector3(msg.x, msg.y, msg.z));
    rp.targetPosition.set(msg.x, msg.y, msg.z);
    if (jumpDist > 12 || rp.lastUpdate === 0) {
      rp.position.copy(rp.targetPosition);
    }
    rp.targetYaw = msg.yaw + Math.PI;
    rp.pitch = msg.pitch;
    rp.crouching = msg.crouching;
    rp.moving = msg.moving;
    rp.weaponId = msg.weaponId;
    rp.hp = msg.hp;
    rp.alive = msg.alive;
    rp.downed = msg.downed;
    rp.lastUpdate = performance.now();
  }

  public handleRemotePlayerLeft(id: string, callsign: string): void {
    const rp = this.remotePlayers.get(id);
    if (rp) {
      this.scene.remove(rp.mesh);
      this.remotePlayers.delete(id);
    }
    if (this.running) {
      this.hud.pushRadio('CROSS-COM', `${callsign} disconnected.`, 'amber');
    }
  }

  public handleRemoteShot(msg: {
    id: string;
    from: [number, number, number];
    to: [number, number, number];
    weaponId: WeaponId;
    tracerColor: number;
  }): void {
    if (!this.running || !this.effects) return;
    const from = new THREE.Vector3(...msg.from);
    const to = new THREE.Vector3(...msg.to);
    this.effects.spawnWorldMuzzleFlash(from, msg.tracerColor || 0xffcc55);
    this.effects.spawnTracer(from, to, msg.tracerColor || 0xffdf7a, msg.weaponId === 'barrett' ? 0.036 : 0.022);
    const dist = this.playerPos.distanceTo(from);
    if (dist < 110) {
      this.sound.playGunshot(msg.weaponId, dist);
    }
    // Supersonic bullet whiz if bullet passed right past player's head!
    if (this.playerAlive && pointToSegmentDistance(this.camera.position, from, to) < 2.2) {
      this.sound.playBulletWhiz();
    }
    const rp = this.remotePlayers.get(msg.id);
    if (rp && msg.weaponId !== 'mp5sd') {
      rp.spotted = true;
      rp.spottedTimer = Math.max(rp.spottedTimer, 3.5);
    }
  }

  public handleRemoteGrenade(msg: { origin: [number, number, number]; dir: [number, number, number] }): void {
    if (!this.running || !this.effects) return;
    this.effects.throwGrenade(new THREE.Vector3(...msg.origin), new THREE.Vector3(...msg.dir), true, 'frag');
  }

  public handleRemoteSmoke(msg: { origin: [number, number, number]; dir: [number, number, number] }): void {
    if (!this.running || !this.effects) return;
    this.effects.throwGrenade(new THREE.Vector3(...msg.origin), new THREE.Vector3(...msg.dir), false, 'smoke');
  }

  public handleRemoteArtillery(msg: { callsign: string; target: [number, number, number] }): void {
    if (!this.running || !this.effects) return;
    this.effects.callArtillery(new THREE.Vector3(...msg.target));
    this.sound.playRadioBeep('alert');
    this.hud.pushRadio('WARNING', `${msg.callsign} called 155mm Artillery Strike!`, 'red');
  }

  public handleRemoteUav(msg: { callsign: string; team: MultiplayerTeam }): void {
    if (!this.running) return;
    const sameTeam = this.mpMode === 'coop' || (this.mpMode === 'tdm' && msg.team === this.localTeam);
    if (sameTeam) {
      this.uavActive = true;
      this.uavTimer = Math.max(this.uavTimer, 20);
      this.sound.playRadioBeep('uav');
      this.hud.pushRadio('UAV CYPHER', `${msg.callsign} deployed team UAV Recon!`, 'cyan');
    } else {
      this.hud.pushRadio('WARNING', 'Hostile UAV detected overhead!', 'red');
    }
  }

  public handleNetDamaged(msg: {
    attackerCallsign: string;
    fromPos: [number, number, number];
    damage: number;
    hp: number;
    headshot: boolean;
  }): void {
    if (!this.running || !this.playerAlive || this.missionEnded) return;
    this.playerHp = Math.max(0, msg.hp);
    this.lastKillerCallsign = msg.attackerCallsign;
    this.sound.playPlayerHit();
    this.screenShake = Math.max(this.screenShake, msg.headshot ? 0.65 : 0.36);

    const from = new THREE.Vector3(...msg.fromPos);
    const toSrc = from.clone().sub(this.playerPos);
    const worldAngle = Math.atan2(toSrc.x, -toSrc.z);
    this.hud.flashDamage(worldAngle + this.playerYaw);

    if (this.playerHp <= 0) {
      this.playerAlive = false;
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
      this.hud.setScopeOverlay(false);
      this.respawnTimer = 3.5;
      this.hud.setRespawnState(true, this.respawnTimer, this.lastKillerCallsign, false);
    }
  }

  public handleNetRevived(byCallsign: string): void {
    if (!this.running || this.mpMode !== 'coop') return;
    this.playerDowned = false;
    this.playerAlive = true;
    this.playerHp = 75;
    this.hud.setRespawnState(false, 0, '');
    this.sound.playRadioBeep('objective');
    this.hud.pushRadio('CROSS-COM', `Revived by ${byCallsign}!`, 'cyan');
  }

  public handleCoopWorldState(msg: {
    enemies: { id: string; x: number; z: number; yaw: number; hp: number; alive: boolean; crouching: boolean; spotted: boolean }[];
    props: { id: string; hp: number; destroyed: boolean }[];
    objectives: { id: string; completed: boolean; active: boolean; progress: number }[];
  }): void {
    if (!this.running || this.mpMode !== 'coop' || this.net?.isHost) return;
    for (const se of msg.enemies) {
      const e = this.enemies.find((x) => x.id === se.id);
      if (!e) continue;
      e.position.set(se.x, 0, se.z);
      e.yaw = se.yaw;
      e.hp = se.hp;
      e.crouching = se.crouching;
      e.spotted = se.spotted || this.uavActive;
      if (e.alive && !se.alive) {
        e.alive = false;
        e.mesh.rotation.x = -Math.PI / 2;
        e.mesh.position.set(se.x, 0.18, se.z);
      } else if (se.alive) {
        e.mesh.position.set(se.x, se.crouching ? -0.34 : 0, se.z);
        e.mesh.rotation.y = se.yaw;
      }
    }
    if (this.world) {
      for (const sp of msg.props) {
        const p = this.world.destructibles.find((x) => x.id === sp.id);
        if (p && !p.destroyed && sp.destroyed) {
          this.damageDestructible(p, 9999, false);
        } else if (p) {
          p.hp = sp.hp;
        }
      }
    }
    for (const so of msg.objectives) {
      const o = this.objectives.find((x) => x.def.id === so.id);
      if (o) {
        if (!o.completed && so.completed) {
          this.sound.playRadioBeep('objective');
          this.hud.pushRadio('OVERLORD', `Objective complete: ${o.def.title}!`, 'amber');
        }
        o.completed = so.completed;
        o.active = so.active;
        o.progress = so.progress;
      }
    }
  }

  public handleCoopDamageEnemy(msg: {
    shooterId: string;
    enemyId: string;
    damage: number;
    headshot: boolean;
    weaponId: WeaponId;
  }): void {
    if (!this.running || !this.net?.isHost || this.mpMode !== 'coop') return;
    const e = this.enemies.find((x) => x.id === msg.enemyId && x.alive);
    if (!e) return;
    const wasAlive = e.alive;
    this.damageSoldier(e, msg.damage, msg.headshot, false);
    if (wasAlive && !e.alive) {
      this.net.send({
        type: 'coop_kill_credit',
        shooterId: msg.shooterId,
        enemyId: e.id,
        enemyRole: e.role.toUpperCase(),
        weaponId: msg.weaponId,
        headshot: msg.headshot,
      });
    }
  }

  public handleCoopDamageProp(msg: { propId: string; damage: number }): void {
    if (!this.running || !this.net?.isHost || this.mpMode !== 'coop' || !this.world) return;
    const p = this.world.destructibles.find((x) => x.id === msg.propId && !x.destroyed);
    if (p) this.damageDestructible(p, msg.damage, true);
  }

  public handleMpMatchOver(winner: string, scores: { ghost: number; rebel: number }, players: RoomState['players']): void {
    if (!this.running) return;
    this.missionEnded = true;
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.hud.setScopeOverlay(false);
    this.hud.setRespawnState(false, 0, '');
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    const sub =
      this.mpMode === 'tdm'
        ? `FINAL SCORE — GHOST TEAM ${scores.ghost} : ${scores.rebel} AGUILA REBELS`
        : `TOP OPERATOR — ${winner} REACHED THE KILL LIMIT!`;
    this.hud.showMpMatchOver(`${winner} WINS!`, sub, players);
  }

  public handleCoopMissionEndRemote(victory: boolean, players: RoomState['players']): void {
    if (!this.running) return;
    this.missionEnded = true;
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.hud.setScopeOverlay(false);
    this.hud.setRespawnState(false, 0, '');
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.hud.showMpMatchOver(
      victory ? 'CO-OP MISSION ACCOMPLISHED' : 'SQUAD WIPED — MISSION FAILED',
      victory
        ? `${this.mission.code} ${this.mission.title} cleared by Ghost Recon Co-op Squad!`
        : 'All operators neutralized in action.',
      players
    );
  }

  public stop(): void {
    this.running = false;
    cancelAnimationFrame(this.animFrameId);
    this.keys.clear();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.chatOpen = false;
    this.hud.setVisible(false);
    this.hud.setScopeOverlay(false);
    this.hud.setNvgActive(false);
    this.hud.setRespawnState(false, 0, '');
    document.getElementById('tacmap-overlay')?.classList.add('hidden');
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
  }

  public requestPointerLock(): void {
    try {
      this.renderer.domElement.requestPointerLock();
    } catch {
      // ignore
    }
  }

  public resume(): void {
    if (!this.running || this.missionEnded) return;
    this.paused = false;
    this.tacMapOpen = false;
    this.chatOpen = false;
    document.getElementById('tacmap-overlay')?.classList.add('hidden');
    this.onPauseChange?.(false);
    this.requestPointerLock();
  }

  public toggleTacMap(force?: boolean): void {
    const next = force !== undefined ? force : !this.tacMapOpen;
    this.tacMapOpen = next;
    this.sound.playRadioBeep('order');
    this.hud.setTacMapOpen(next, this.mission, this.selectedGhost, this.ghosts, (sel) => {
      this.selectedGhost = sel;
    });
    if (next) {
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock();
      }
    } else {
      this.paused = false;
      this.onPauseChange?.(false);
      this.requestPointerLock();
    }
  }

  private switchWeapon(id: WeaponId, silent = false): void {
    if (this.currentWeaponId === id && !silent) return;
    const prev = this.arsenal[this.currentWeaponId];
    if (prev) prev.reloading = false;
    this.currentWeaponId = id;
    for (const [wid, vm] of this.viewModels.entries()) {
      vm.root.visible = wid === id;
    }
    this.hud.setScopeOverlay(false);
    if (!silent) this.sound.playReload('start');
  }

  private startReload(): void {
    const w = this.arsenal[this.currentWeaponId];
    if (w.reloading || w.mag >= w.spec.magSize || w.reserve <= 0) return;
    w.reloading = true;
    w.reloadProgress = 0;
    this.sound.playReload('start');
  }

  private toggleFireMode(): void {
    const w = this.arsenal[this.currentWeaponId];
    if (!w.spec.allowAuto) return;
    w.fireMode = w.fireMode === 'auto' ? 'semi' : 'auto';
    this.sound.playRadioBeep('order');
  }

  private toggleNvg(): void {
    this.nvgActive = !this.nvgActive;
    this.hud.setNvgActive(this.nvgActive);
    this.sound.playNvgToggle(this.nvgActive);
    if (this.world) {
      if (this.nvgActive) {
        this.world.ambientLight.intensity = 2.6;
        this.world.sunLight.intensity = Math.max(2.0, this.world.baseSunIntensity * 2.2);
      } else {
        this.world.ambientLight.intensity = this.world.baseAmbientIntensity;
        this.world.sunLight.intensity = this.world.baseSunIntensity;
      }
    }
  }

  private deployUav(): void {
    if (this.uavActive || this.uavCooldown > 0) return;
    this.uavActive = true;
    this.uavTimer = 20;
    this.uavCooldown = 32;
    this.ccFeedMode = 'uav';
    this.sound.playRadioBeep('uav');
    this.hud.pushRadio('UAV CYPHER', 'Recon drone on station — tagging hostiles on Cross-Com!', 'cyan');
    if (this.net && this.mpMode) {
      this.net.send({ type: 'uav' });
    }
  }

  private cycleCrossComFeed(): void {
    const list: CrossComFeedMode[] = ['uav'];
    if (this.ghosts.length > 0) {
      list.push('allen', 'brown', 'kirkland');
    }
    for (const rp of this.remotePlayers.values()) {
      if (this.mpMode === 'coop' || (this.mpMode === 'tdm' && rp.team === this.localTeam)) {
        list.push(rp.id);
      }
    }
    const idx = list.indexOf(this.ccFeedMode);
    this.ccFeedMode = list[(idx + 1) % list.length];
    this.sound.playRadioBeep('order');
  }

  private getAimWorldPoint(maxDist = 110): THREE.Vector3 | null {
    if (!this.world) return null;
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const hit = raycastColliders(this.camera.position, dir, maxDist, this.world.colliders);
    return hit ? hit.point : this.camera.position.clone().addScaledVector(dir, 35);
  }

  private callArtilleryAtCrosshair(): void {
    const pt = this.getAimWorldPoint(125);
    if (pt) this.triggerArtilleryAt(pt);
  }

  private triggerArtilleryAt(pt: THREE.Vector3): void {
    if (this.artyCooldown > 0 || !this.effects) {
      this.sound.playRadioBeep('alert');
      return;
    }
    this.artyCooldown = 42;
    this.effects.callArtillery(pt);
    this.sound.playRadioBeep('objective');
    this.hud.pushRadio('ARTILLERY', 'Shot over! 155mm salvo inbound — clear blast zone!', 'amber');
    if (this.net && this.mpMode) {
      this.net.send({ type: 'artillery', target: [pt.x, pt.y, pt.z] });
    }
  }

  private issueContextCrosshairOrder(): void {
    const pt = this.getAimWorldPoint(100);
    if (!pt) return;
    const nearEnemy = this.enemies.some((e) => e.alive && e.position.distanceTo(pt) < 8);
    const nearObj = this.world?.destructibles.some(
      (d) => !d.destroyed && d.objectiveId && d.position.distanceTo(pt) < 8
    );
    this.issueSquadCommand(nearEnemy || nearObj ? 'attack' : 'move', pt);
  }

  private issueOrderAtCrosshair(order: SquadOrderType): void {
    const pt = this.getAimWorldPoint(100);
    this.issueSquadCommand(order, pt);
  }

  private issueSquadCommand(order: SquadOrderType, pos: THREE.Vector3 | null): void {
    this.sound.playRadioBeep('order');
    const targetIds = this.selectedGhost === 'all' ? 'all' : [this.selectedGhost];
    this.ai.issueSquadOrder(this.ghosts, targetIds, order, pos, (s, m, t) => this.hud.pushRadio(s, m, t));
    if (pos && (order === 'move' || order === 'attack')) {
      this.effects?.showOrderMarker(pos, order === 'attack');
      this.orderMarkerPos = pos.clone();
      this.orderMarkerLabel = order === 'attack' ? 'ATTACK TARGET' : 'MOVE WAYPOINT';
      this.orderMarkerTimer = 5.5;
    }
  }

  private useMedkitOrRevive(): void {
    if (this.mpMode === 'coop' && this.net) {
      for (const rp of this.remotePlayers.values()) {
        if (rp.downed && rp.position.distanceTo(this.playerPos) < 5.5) {
          this.net.send({ type: 'revive_player', targetId: rp.id });
          this.sound.playRadioBeep('objective');
          return;
        }
      }
    }

    for (const g of this.ghosts) {
      if (g.alive && g.downed && g.position.distanceTo(this.playerPos) < 5.5) {
        g.downed = false;
        g.hp = Math.round(g.maxHp * 0.75);
        g.mesh.position.y = 0;
        g.mesh.rotation.x = 0;
        this.sound.playRadioBeep('objective');
        this.hud.pushRadio(g.callsign, 'Thanks Captain! Back on my feet!', 'cyan');
        return;
      }
    }

    if (this.medkits > 0 && this.playerHp < this.playerMaxHp) {
      this.medkits--;
      this.playerHp = Math.min(this.playerMaxHp, this.playerHp + 65);
      this.sound.playRadioBeep('objective');
      this.hud.pushRadio('MITCHELL', 'Field dressing applied. Vitals stabilized.', 'cyan');
    }
  }

  private throwPlayerGrenade(kind: 'frag' | 'smoke'): void {
    if (!this.effects) return;
    if (kind === 'frag' && this.grenades <= 0) return;
    if (kind === 'smoke' && this.smokes <= 0) return;
    if (kind === 'frag') this.grenades--;
    else this.smokes--;

    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const start = this.camera.position.clone().addScaledVector(dir, 0.75);
    this.effects.throwGrenade(start, dir, false, kind);
    this.sound.playRadioBeep('order');
    this.hud.pushRadio('MITCHELL', kind === 'smoke' ? 'Deploying M18 Smoke!' : 'Frag out!', 'amber');
    if (this.net && this.mpMode) {
      this.net.send({
        type: kind === 'smoke' ? 'smoke' : 'grenade',
        origin: [start.x, start.y, start.z],
        dir: [dir.x, dir.y, dir.z],
      });
    }
  }

  private spawnSupplyPickup(pos: THREE.Vector3, kind: 'ammo' | 'medkit'): void {
    const mesh = createSupplyPickupMesh(kind);
    mesh.position.set(pos.x, 0, pos.z);
    this.scene.add(mesh);
    this.pickups.push({
      id: `pk_${Math.random().toString(36).slice(2, 8)}`,
      kind,
      position: new THREE.Vector3(pos.x, 0, pos.z),
      mesh,
      life: 45,
    });
  }

  private loop = (now: number): void => {
    if (!this.running) return;
    this.animFrameId = requestAnimationFrame(this.loop);

    const rawDt = Math.max(0.001, (now - this.lastTime) / 1000);
    const dt = Math.min(0.05, rawDt);
    this.lastTime = now;

    this.fpsSmoothed = this.fpsSmoothed * 0.9 + (1 / rawDt) * 0.1;
    this.telemetryTimer -= dt;
    if (this.telemetryTimer <= 0) {
      this.telemetryTimer = 0.4;
      const pingText = this.mpMode
        ? this.net?.pingMs
          ? `${this.net.transport.toUpperCase()} ${this.net.pingMs}MS`
          : `${this.net?.transport.toUpperCase() || 'MP'} LIVE`
        : 'LOCAL';
      this.hud.updateTelemetry(this.fpsSmoothed, pingText);
    }

    const shouldSimulate = this.mpMode ? !this.missionEnded : !this.paused && !this.tacMapOpen && !this.missionEnded;
    if (shouldSimulate) {
      this.updateSimulation(dt);
    }

    if (this.tacMapOpen) {
      this.hud.renderTacMap(
        this.mission,
        this.playerPos,
        this.playerYaw,
        this.ghosts,
        this.enemies,
        this.objectives,
        this.uavActive,
        Array.from(this.remotePlayers.values()),
        this.mpMode,
        this.localTeam,
        this.roomState
      );
    }

    this.renderFrame();
  };

  private updateSimulation(dt: number): void {
    if (!this.world || !this.effects) return;
    this.missionTime += dt;

    if (this.uavActive) {
      this.uavTimer -= dt;
      if (this.uavTimer <= 0) {
        this.uavActive = false;
        this.hud.pushRadio('UAV CYPHER', 'Battery low — returning to passive orbit.', 'cyan');
      }
    }
    if (this.uavCooldown > 0) this.uavCooldown = Math.max(0, this.uavCooldown - dt);
    if (this.artyCooldown > 0) this.artyCooldown = Math.max(0, this.artyCooldown - dt);
    if (this.orderMarkerTimer > 0) {
      this.orderMarkerTimer -= dt;
      if (this.orderMarkerTimer <= 0) this.orderMarkerPos = null;
    }

    // Low-health heartbeat audio
    if (this.playerAlive && !this.playerDowned && this.playerHp > 0 && this.playerHp < 32) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        this.heartbeatTimer = 1.05;
        this.sound.playHeartbeat();
      }
    }

    if (this.mpMode && (!this.playerAlive || this.playerDowned)) {
      this.respawnTimer -= dt;
      this.hud.setRespawnState(true, Math.max(0, this.respawnTimer), this.lastKillerCallsign, this.playerDowned);
      if (this.respawnTimer <= 0) {
        this.playerAlive = true;
        this.playerDowned = false;
        this.playerHp = this.playerMaxHp;
        if (this.mpMode !== 'coop') {
          this.spawnPlayerAtModePoint();
          this.arsenal = createInitialArsenal();
          this.grenades = 3;
          this.smokes = 2;
          this.medkits = 1;
        }
        this.hud.setRespawnState(false, 0, '');
        this.net?.send({ type: 'respawned' });
      }
    }

    if (this.playerAlive && !this.playerDowned && !this.paused && !this.tacMapOpen && !this.chatOpen) {
      this.updatePlayer(dt);
      this.updateWeapons(dt);
    } else if (this.playerDowned) {
      this.camera.position.set(this.playerPos.x, 0.55, this.playerPos.z);
    }

    this.updateRemotePlayers(dt);
    this.updatePickups(dt);

    const smokeCheck = (a: THREE.Vector3, b: THREE.Vector3) => this.effects!.isSegmentBlockedBySmoke(a, b);

    // Campaign / Co-op AI
    const runAi = !this.mpMode || (this.mpMode === 'coop' && this.net?.isHost);
    if (runAi && (this.enemies.length > 0 || this.ghosts.length > 0)) {
      this.ai.update({
        dt,
        playerPos: this.playerPos,
        playerYaw: this.playerYaw,
        playerCrouching: this.crouching,
        playerAlive: this.playerAlive && !this.playerDowned,
        ghosts: this.ghosts,
        enemies: this.enemies,
        destructibles: this.world.destructibles,
        colliders: this.world.colliders,
        coverNodes: this.world.coverNodes,
        bounds: this.mission.bounds,
        uavActive: this.uavActive,
        isSmokeBlocked: smokeCheck,
        onShot: (ev) => this.handleAIShot(ev),
        onEnemyGrenade: (orig, dir) => {
          this.effects?.throwGrenade(orig, dir, true, 'frag');
          this.sound.playRadioBeep('alert');
          this.hud.pushRadio('WARNING', 'Hostile FRAG GRENADE incoming — clear out!', 'red');
        },
        onRadio: (s, m, t) => this.hud.pushRadio(s, m, t),
      });
    }

    // Multiplayer PvP Bot Fill AI
    if ((this.mpMode === 'tdm' || this.mpMode === 'ffa') && this.pvpBots.length > 0 && this.net?.isHost) {
      this.ai.updatePvpBots({
        dt,
        bots: this.pvpBots,
        mode: this.mpMode,
        localTeam: this.localTeam,
        playerPos: this.playerPos,
        playerAlive: this.playerAlive,
        playerCrouching: this.crouching,
        remotePlayers: Array.from(this.remotePlayers.values()),
        colliders: this.world.colliders,
        coverNodes: this.world.coverNodes,
        bounds: this.mission.bounds,
        uavActive: this.uavActive,
        isSmokeBlocked: smokeCheck,
        onBotRespawn: (bot) => {
          const pool = MP_SPAWNS[this.mission.id] || MP_SPAWNS.op01_contact;
          const spawns = bot.mpTeam === 'ghost' ? pool.ghost : bot.mpTeam === 'rebel' ? pool.rebel : pool.ffa;
          const pt = spawns[Math.floor(Math.random() * spawns.length)];
          bot.position.set(pt[0], pt[1], pt[2]);
          bot.hp = bot.maxHp;
          bot.alive = true;
          bot.mesh.rotation.x = 0;
          bot.mesh.position.copy(bot.position);
        },
        onShot: (ev) => this.handlePvpBotShot(ev),
      });
    }

    this.effects.update(
      dt,
      this.world.colliders,
      (pos, radius, dmg, massive) => this.handleExplosion(pos, radius, dmg, massive),
      () => this.sound.playIncomingWhistle(),
      () => this.sound.playSmokeHiss(),
      (pos) => {
        if (this.playerPos.distanceTo(pos) < 28) this.sound.playGrenadeBounce();
      }
    );

    this.updateAmbientWorld(dt);

    if (!this.mpMode || this.mpMode === 'coop') {
      this.updateObjectivesAndHints();
    }

    this.updateNetworking(dt);

    const w = this.arsenal[this.currentWeaponId];
    const stance = this.playerDowned
      ? 'DOWNED'
      : this.crouching
      ? 'CROUCH'
      : this.leanState < 0
      ? 'LEAN L'
      : this.leanState > 0
      ? 'LEAN R'
      : this.isPlayerSprinting
      ? 'SPRINT'
      : 'STAND';

    const dangerGrenades = this.effects.grenades
      .filter((g) => g.kind === 'frag' && g.isEnemy)
      .map((g) => g.position);

    this.hud.updateFrame({
      dt,
      playerYaw: this.playerYaw,
      playerPos: this.playerPos,
      playerHp: this.playerHp,
      playerMaxHp: this.playerMaxHp,
      stance,
      medkits: this.medkits,
      weapon: w,
      grenades: this.grenades,
      smokes: this.smokes,
      ghosts: this.ghosts,
      selectedGhost: this.selectedGhost,
      enemies: this.enemies,
      objectives: this.objectives,
      kills: this.kills,
      uavActive: this.uavActive,
      uavTimer: this.uavTimer,
      uavCooldown: this.uavCooldown,
      artyCooldown: this.artyCooldown,
      ccFeedMode: this.ccFeedMode,
      camera: this.camera,
      orderMarkerPos: this.orderMarkerPos,
      orderMarkerLabel: this.orderMarkerLabel,
      remotePlayers: Array.from(this.remotePlayers.values()),
      mpMode: this.mpMode,
      localTeam: this.localTeam,
      roomState: this.roomState,
      dangerGrenades,
      mission: this.mission,
      smokeClouds: this.effects.getActiveSmokeClouds(),
      pvpBots: this.pvpBots,
    });
  }

  private updatePickups(dt: number): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.life -= dt;
      p.mesh.rotation.y += dt * 2.2;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.pickups.splice(i, 1);
        continue;
      }
      if (this.playerAlive && !this.playerDowned && this.playerPos.distanceTo(p.position) < 1.85) {
        this.scene.remove(p.mesh);
        this.pickups.splice(i, 1);
        this.sound.playPickup();
        if (p.kind === 'medkit') {
          if (this.playerHp < this.playerMaxHp) {
            this.playerHp = Math.min(this.playerMaxHp, this.playerHp + 45);
          } else {
            this.medkits = Math.min(4, this.medkits + 1);
          }
          this.hud.pushRadio('SUPPLY', 'Collected Field Medkit (+45 HP).', 'cyan');
        } else {
          const primary = this.arsenal[this.loadoutSlots[0]];
          primary.reserve = Math.min(primary.spec.maxReserve, primary.reserve + primary.spec.magSize);
          this.grenades = Math.min(5, this.grenades + 1);
          this.smokes = Math.min(4, this.smokes + 1);
          this.hud.pushRadio('SUPPLY', 'Collected Ordnance Pack (+Ammo, +1 Frag, +1 Smoke).', 'amber');
        }
      }
    }
  }

  private handlePvpBotShot(ev: AIShotEvent): void {
    if (!this.effects) return;
    this.effects.spawnWorldMuzzleFlash(ev.from, ev.tracerColor);
    this.effects.spawnTracer(ev.from, ev.to, ev.tracerColor, 0.022);
    const dist = this.playerPos.distanceTo(ev.from);
    if (dist < 85) this.sound.playGunshot('scarl', dist);

    const shooterBot = ev.shooter as SoldierEntity & { mpTeam: MultiplayerTeam };
    if (ev.hitPlayer) {
      this.lastKillerCallsign = shooterBot.callsign;
      this.damagePlayer(ev.damage, ev.from);
    } else if (ev.hitRemotePlayer && this.net) {
      this.net.send({
        type: 'hit_player',
        targetId: ev.hitRemotePlayer.id,
        damage: ev.damage,
        headshot: false,
        weaponId: 'scarl',
        fromPos: [ev.from.x, ev.from.y, ev.from.z],
      });
    } else if (ev.hitEntity) {
      const targetBot = ev.hitEntity as SoldierEntity & { mpTeam: MultiplayerTeam; respawnTimer: number };
      targetBot.hp -= ev.damage;
      targetBot.hitFlashTimer = 0.14;
      if (targetBot.hp <= 0 && targetBot.alive) {
        targetBot.alive = false;
        targetBot.respawnTimer = 4.0;
        targetBot.mesh.rotation.x = -Math.PI / 2;
        targetBot.mesh.position.y = 0.18;
        this.net?.send({
          type: 'bot_kill_event',
          killerCallsign: shooterBot.callsign,
          killerTeam: shooterBot.mpTeam,
          victimId: targetBot.id,
          victimCallsign: targetBot.callsign,
          victimTeam: targetBot.mpTeam,
          weaponId: 'scarl',
          headshot: false,
        });
      }
      this.effects.spawnImpact(ev.to, new THREE.Vector3(0, 1, 0), 'blood');
    } else {
      if (this.playerAlive && pointToSegmentDistance(this.camera.position, ev.from, ev.to) < 2.2) {
        this.sound.playBulletWhiz();
      }
      this.effects.spawnImpact(ev.to, new THREE.Vector3(0, 1, 0), 'dust');
    }
  }

  private updateRemotePlayers(dt: number): void {
    if (!this.world) return;
    const eyeFrom = this.camera.position.clone();

    for (const rp of this.remotePlayers.values()) {
      rp.position.lerp(rp.targetPosition, Math.min(1, dt * 15));
      rp.yaw = lerpAngle(rp.yaw, rp.targetYaw, dt * 15);
      rp.mesh.position.x = rp.position.x;
      rp.mesh.position.z = rp.position.z;
      rp.mesh.rotation.y = rp.yaw;

      if (!rp.alive) {
        rp.mesh.rotation.x = -Math.PI / 2;
        rp.mesh.position.y = 0.18;
      } else if (rp.downed) {
        rp.mesh.rotation.x = 0.65;
        rp.mesh.position.y = -0.58;
      } else {
        rp.mesh.rotation.x = 0;
        const targetY = rp.crouching ? -0.34 : 0;
        rp.mesh.position.y += (targetY - rp.mesh.position.y) * Math.min(1, dt * 12);
        if (rp.moving) {
          rp.walkPhase += dt * 11;
          const swing = Math.sin(rp.walkPhase) * 0.55;
          rp.leftLeg.rotation.x = swing;
          rp.rightLeg.rotation.x = -swing;
        } else {
          rp.leftLeg.rotation.x *= 0.82;
          rp.rightLeg.rotation.x *= 0.82;
        }
      }

      if (rp.hitFlashTimer > 0) {
        rp.hitFlashTimer -= dt;
        rp.mesh.scale.setScalar(1 + rp.hitFlashTimer * 0.35);
      } else {
        rp.mesh.scale.setScalar(1);
      }

      const isFriendly = this.mpMode === 'coop' || (this.mpMode === 'tdm' && rp.team === this.localTeam);
      if (isFriendly) {
        rp.spotted = true;
      } else if (this.uavActive) {
        rp.spotted = true;
        rp.spottedTimer = Math.max(rp.spottedTimer, 1.5);
      } else {
        const dist = this.playerPos.distanceTo(rp.position);
        const rpEye = rp.position.clone().add(new THREE.Vector3(0, rp.crouching ? 1.1 : 1.5, 0));
        if (
          dist < 68 &&
          hasLineOfSight(eyeFrom, rpEye, this.world.colliders, false) &&
          !this.effects?.isSegmentBlockedBySmoke(eyeFrom, rpEye)
        ) {
          rp.spotted = true;
          rp.spottedTimer = Math.max(rp.spottedTimer, 1.2);
        } else {
          rp.spottedTimer = Math.max(0, rp.spottedTimer - dt);
          if (rp.spottedTimer <= 0) rp.spotted = false;
        }
      }
    }
  }

  private updateNetworking(dt: number): void {
    if (!this.net || !this.mpMode) return;

    this.netSendTimer -= dt;
    if (this.netSendTimer <= 0) {
      this.netSendTimer = 0.05;
      this.net.send({
        type: 'player_state',
        x: Math.round(this.playerPos.x * 100) / 100,
        y: Math.round(this.playerPos.y * 100) / 100,
        z: Math.round(this.playerPos.z * 100) / 100,
        yaw: Math.round(this.playerYaw * 1000) / 1000,
        pitch: Math.round(this.playerPitch * 1000) / 1000,
        crouching: this.crouching,
        moving: this.isPlayerMoving,
        weaponId: this.currentWeaponId,
        hp: Math.round(this.playerHp),
        alive: this.playerAlive,
        downed: this.playerDowned,
      });
    }

    if (this.mpMode === 'coop' && this.net.isHost && this.world) {
      this.coopSyncTimer -= dt;
      if (this.coopSyncTimer <= 0) {
        this.coopSyncTimer = 0.085;
        this.net.send({
          type: 'coop_world_state',
          enemies: this.enemies.map((e) => ({
            id: e.id,
            x: Math.round(e.position.x * 100) / 100,
            z: Math.round(e.position.z * 100) / 100,
            yaw: Math.round(e.yaw * 100) / 100,
            hp: Math.round(e.hp),
            alive: e.alive,
            crouching: e.crouching,
            spotted: e.spotted,
          })),
          props: this.world.destructibles.map((p) => ({
            id: p.id,
            hp: Math.round(p.hp),
            destroyed: p.destroyed,
          })),
          objectives: this.objectives.map((o) => ({
            id: o.def.id,
            completed: o.completed,
            active: o.active,
            progress: o.progress,
          })),
        });
      }
    }
  }

  private updatePlayer(dt: number): void {
    if (!this.world) return;

    const lookSpeed = 1.9 * dt;
    if (this.keys.has('ArrowLeft')) this.playerYaw += lookSpeed;
    if (this.keys.has('ArrowRight')) this.playerYaw -= lookSpeed;
    if (this.keys.has('ArrowUp')) this.playerPitch = Math.min(1.38, this.playerPitch + lookSpeed * 0.7);
    if (this.keys.has('ArrowDown')) this.playerPitch = Math.max(-1.38, this.playerPitch - lookSpeed * 0.7);

    this.leanState = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
    this.currentLean += (this.leanState - this.currentLean) * Math.min(1, dt * 11);

    const fwd = new THREE.Vector3(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
    const right = new THREE.Vector3(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));

    const move = new THREE.Vector3();
    if (this.keys.has('KeyW')) move.add(fwd);
    if (this.keys.has('KeyS')) move.sub(fwd);
    if (this.keys.has('KeyD')) move.add(right);
    if (this.keys.has('KeyA')) move.sub(right);

    this.isPlayerMoving = move.lengthSq() > 0.001;
    this.isPlayerSprinting =
      this.keys.has('ShiftLeft') && this.isPlayerMoving && !this.crouching && !this.mouseDownRight && !this.mouseDownLeft;
    const speed = this.crouching ? 3.5 : this.isPlayerSprinting ? 8.3 : this.mouseDownRight ? 3.8 : 5.6;

    if (this.isPlayerMoving) {
      move.normalize().multiplyScalar(speed * dt);
      this.playerPos.add(move);
      this.bobPhase += dt * (this.isPlayerSprinting ? 13.5 : this.crouching ? 6.5 : 9.5);
      this.stepTimer -= dt;
      if (this.stepTimer <= 0 && this.playerPos.y <= 0.05) {
        this.stepTimer = this.isPlayerSprinting ? 0.33 : this.crouching ? 0.56 : 0.44;
        this.sound.playFootstep(this.isPlayerSprinting);
      }
    }

    if (this.keys.has('Space') && this.playerPos.y <= 0.02) {
      this.playerVelY = 6.2;
      this.crouching = false;
    }
    this.playerVelY -= 17.5 * dt;
    this.playerPos.y += this.playerVelY * dt;
    if (this.playerPos.y < 0) {
      this.playerPos.y = 0;
      this.playerVelY = 0;
    }

    resolveCircleColliders(this.playerPos, 0.48, this.crouching ? 1.25 : 1.75, this.world.colliders, this.mission.bounds);

    if (!this.mpMode && this.playerHp > 0 && this.playerHp < this.playerMaxHp) {
      this.playerHp = Math.min(this.playerMaxHp, this.playerHp + dt * 1.1);
    }

    const baseEyeH = this.crouching ? 1.08 : 1.62;
    const bobY = this.isPlayerMoving && this.playerPos.y <= 0.05 ? Math.sin(this.bobPhase) * 0.042 : 0;
    const leanOffset = right.clone().multiplyScalar(this.currentLean * 0.46);
    const eyePos = new THREE.Vector3(this.playerPos.x, this.playerPos.y + baseEyeH + bobY, this.playerPos.z);

    if (Math.abs(this.currentLean) > 0.05) {
      const leanDir = leanOffset.clone().normalize();
      const hit = raycastColliders(eyePos, leanDir, 0.58, this.world.colliders);
      if (hit) {
        leanOffset.multiplyScalar(Math.max(0, (hit.dist - 0.14) / 0.46));
      }
    }
    eyePos.add(leanOffset);

    this.screenShake = Math.max(0, this.screenShake - dt * 2.8);
    if (this.screenShake > 0) {
      eyePos.x += (Math.random() - 0.5) * this.screenShake * 0.16;
      eyePos.y += (Math.random() - 0.5) * this.screenShake * 0.16;
    }

    this.camera.position.copy(eyePos);
    const euler = new THREE.Euler(
      this.playerPitch + this.recoilKickPitch,
      this.playerYaw,
      -this.currentLean * 0.14,
      'YXZ'
    );
    this.camera.quaternion.setFromEuler(euler);
  }

  private updateWeapons(dt: number): void {
    const w = this.arsenal[this.currentWeaponId];
    const vm = this.viewModels.get(this.currentWeaponId)!;

    w.cooldown = Math.max(0, w.cooldown - dt);

    if (w.reloading) {
      w.reloadProgress += dt;
      if (w.reloadProgress >= w.spec.reloadTime) {
        const needed = w.spec.magSize - w.mag;
        const take = Math.min(needed, w.reserve);
        w.mag += take;
        w.reserve -= take;
        w.reloading = false;
        w.reloadProgress = 0;
        this.sound.playReload('end');
      }
    }

    const wantsFire = w.fireMode === 'auto' ? this.mouseDownLeft : this.triggerPulled;
    if (wantsFire && !w.reloading && w.cooldown <= 0) {
      if (w.mag > 0) {
        this.firePlayerWeapon(w, vm);
        if (w.fireMode === 'semi') this.triggerPulled = false;
      } else {
        this.triggerPulled = false;
        this.startReload();
      }
    }

    const wantAds = this.mouseDownRight && !w.reloading;
    this.adsAlpha += ((wantAds ? 1 : 0) - this.adsAlpha) * Math.min(1, dt * 13);
    this.sprintAlpha += ((this.isPlayerSprinting && !wantAds ? 1 : 0) - this.sprintAlpha) * Math.min(1, dt * 10);

    const baseFov = this.settings.fov + (this.isPlayerSprinting ? 4 : 0);
    const targetFov = THREE.MathUtils.lerp(baseFov, w.spec.adsFov, this.adsAlpha);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    const showScope = w.spec.hasScopeOverlay && this.adsAlpha > 0.72;
    vm.root.visible = !showScope;
    if (showScope && this.world) {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      const hit = raycastColliders(this.camera.position, dir, 240, this.world.colliders);
      this.hud.setScopeOverlay(true, hit ? hit.dist : 240);
    } else {
      this.hud.setScopeOverlay(false);
    }

    // Recoil, bolt blowback, sway & sprint low-ready pose
    this.recoilKickZ *= Math.pow(0.001, dt);
    this.recoilKickPitch *= Math.pow(0.004, dt);
    this.boltKick *= Math.pow(0.0001, dt);
    this.swayX *= Math.pow(0.001, dt);
    this.swayY *= Math.pow(0.001, dt);

    vm.slideOrBolt.position.z = this.boltKick;

    const pos = vm.hipPos.clone().lerp(vm.sprintPos, this.sprintAlpha).lerp(vm.adsPos, this.adsAlpha);
    pos.x += this.swayX * (1 - this.adsAlpha * 0.8);
    pos.y += this.swayY * (1 - this.adsAlpha * 0.8);
    pos.z += this.recoilKickZ;
    if (w.reloading) {
      pos.y -= Math.sin((w.reloadProgress / w.spec.reloadTime) * Math.PI) * 0.16;
    }
    if (this.isPlayerMoving && !wantAds) {
      const amp = this.isPlayerSprinting ? 0.015 : 0.008;
      pos.x += Math.cos(this.bobPhase * 0.5) * amp;
      pos.y += Math.abs(Math.sin(this.bobPhase * 0.5)) * amp;
    }
    vm.root.position.copy(pos);
    vm.root.rotation.set(
      this.recoilKickZ * 1.4 - (w.reloading ? 0.35 : 0) + vm.sprintRot.x * this.sprintAlpha,
      vm.sprintRot.y * this.sprintAlpha,
      vm.sprintRot.z * this.sprintAlpha
    );

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      vm.muzzleFlash.visible = true;
      vm.muzzleFlash.rotation.z += dt * 40;
      this.muzzleLight.intensity = w.spec.suppressed ? 1.5 : 8;
    } else {
      vm.muzzleFlash.visible = false;
      this.muzzleLight.intensity = 0;
    }

    const spreadRad = THREE.MathUtils.lerp(w.spec.spreadHip, w.spec.spreadAds, this.adsAlpha);
    const spreadPx = spreadRad * 460 + this.recoilKickZ * 260 + (this.isPlayerMoving ? 5 : 0) - (this.crouching ? 3 : 0);
    this.hud.updateCrosshairSpread(spreadPx);
  }

  private firePlayerWeapon(w: WeaponRuntime, vm: WeaponViewModel): void {
    if (!this.world || !this.effects) return;
    w.mag--;
    w.cooldown = 1 / w.spec.fireRate;
    this.shotsFired++;

    this.sound.playGunshot(w.spec.id, 0);
    this.muzzleFlashTimer = 0.045;
    this.boltKick = 0.055;
    this.recoilKickZ = Math.min(0.09, this.recoilKickZ + (w.spec.id === 'barrett' ? 0.08 : 0.025));
    this.recoilKickPitch = Math.min(0.12, this.recoilKickPitch + w.spec.recoilPitch);
    this.playerYaw += (Math.random() - 0.5) * w.spec.recoilYaw;
    if (w.spec.id === 'barrett') this.screenShake = Math.max(this.screenShake, 0.55);

    // Eject spinning brass casing (Crye MR-C is authentic caseless ammo!)
    if (w.spec.id !== 'mrc') {
      const ejectWorld = new THREE.Vector3();
      vm.ejectPoint.getWorldPosition(ejectWorld);
      const rightDir = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const upDir = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
      this.effects.spawnShellCasing(ejectWorld, rightDir, upDir);
    }

    this.ai.alertEnemiesNear(this.playerPos, w.spec.suppressed ? 16 : 52, this.enemies);

    const spread =
      THREE.MathUtils.lerp(w.spec.spreadHip, w.spec.spreadAds, this.adsAlpha) * (this.crouching ? 0.72 : 1.0);
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    const origin = this.camera.position.clone();
    const worldHit = raycastColliders(origin, dir, w.spec.range, this.world.colliders);
    let bestDist = worldHit ? worldHit.dist : w.spec.range;

    // 1. Check Remote PvP Players
    let hitRemote: RemotePlayerEntity | null = null;
    let remoteHeadshot = false;

    if (this.mpMode === 'tdm' || this.mpMode === 'ffa') {
      for (const rp of this.remotePlayers.values()) {
        if (!rp.alive) continue;
        if (this.mpMode === 'tdm' && rp.team === this.localTeam) continue;
        const headCenter = rp.position.clone().add(new THREE.Vector3(0, rp.crouching ? 1.24 : 1.56, 0));
        const tHead = this.raySphereIntersect(origin, dir, headCenter, 0.27);
        if (tHead !== null && tHead < bestDist) {
          bestDist = tHead;
          hitRemote = rp;
          remoteHeadshot = true;
        }
        const bodyCenter = rp.position.clone().add(new THREE.Vector3(0, rp.crouching ? 0.68 : 0.96, 0));
        const tBody = this.raySphereIntersect(origin, dir, bodyCenter, 0.48);
        if (tBody !== null && tBody < bestDist) {
          bestDist = tBody;
          hitRemote = rp;
          remoteHeadshot = false;
        }
      }
    }

    // 2. Check PvP Bots
    let hitBot: (SoldierEntity & { mpTeam: MultiplayerTeam; respawnTimer: number }) | null = null;
    let botHeadshot = false;
    for (const bot of this.pvpBots) {
      if (!bot.alive) continue;
      if (this.mpMode === 'tdm' && bot.mpTeam === this.localTeam) continue;
      const headCenter = bot.position.clone().add(new THREE.Vector3(0, bot.crouching ? 1.24 : 1.56, 0));
      const tHead = this.raySphereIntersect(origin, dir, headCenter, 0.27);
      if (tHead !== null && tHead < bestDist) {
        bestDist = tHead;
        hitBot = bot;
        hitRemote = null;
        botHeadshot = true;
      }
      const bodyCenter = bot.position.clone().add(new THREE.Vector3(0, bot.crouching ? 0.68 : 0.96, 0));
      const tBody = this.raySphereIntersect(origin, dir, bodyCenter, 0.48);
      if (tBody !== null && tBody < bestDist) {
        bestDist = tBody;
        hitBot = bot;
        hitRemote = null;
        botHeadshot = false;
      }
    }

    // 3. Check AI Enemies (SP / Co-op)
    let bestEnemy: SoldierEntity | null = null;
    let bestHeadshot = false;

    for (const e of this.enemies) {
      if (!e.alive) continue;
      const headCenter = e.position.clone().add(new THREE.Vector3(0, e.crouching ? 1.24 : 1.56, 0));
      const tHead = this.raySphereIntersect(origin, dir, headCenter, 0.25);
      if (tHead !== null && tHead < bestDist) {
        bestDist = tHead;
        bestEnemy = e;
        hitRemote = null;
        hitBot = null;
        bestHeadshot = true;
      }
      const bodyCenter = e.position.clone().add(new THREE.Vector3(0, e.crouching ? 0.68 : 0.96, 0));
      const tBody = this.raySphereIntersect(origin, dir, bodyCenter, e.role === 'heavy' ? 0.52 : 0.44);
      if (tBody !== null && tBody < bestDist) {
        bestDist = tBody;
        bestEnemy = e;
        hitRemote = null;
        hitBot = null;
        bestHeadshot = false;
      }
    }

    // 4. Check Destructibles
    let hitDest: DestructibleProp | null = null;
    if (worldHit && worldHit.collider.destructibleId) {
      const prop = this.world.destructibles.find((d) => d.id === worldHit.collider.destructibleId && !d.destroyed);
      if (prop && worldHit.dist <= bestDist) {
        hitDest = prop;
        bestDist = worldHit.dist;
        bestEnemy = null;
        hitRemote = null;
        hitBot = null;
      }
    }
    for (const prop of this.world.destructibles) {
      if (prop.destroyed) continue;
      const tProp = this.raySphereIntersect(origin, dir, prop.position, prop.radius * 0.95);
      if (tProp !== null && tProp < bestDist) {
        bestDist = tProp;
        hitDest = prop;
        bestEnemy = null;
        hitRemote = null;
        hitBot = null;
      }
    }

    const muzzleWorld = new THREE.Vector3();
    vm.muzzlePoint.getWorldPosition(muzzleWorld);
    let impactPoint = origin.clone().addScaledVector(dir, bestDist);

    if (hitRemote) {
      this.shotsHit++;
      const dmg = Math.round(w.spec.damage * (remoteHeadshot ? w.spec.headshotMult : 1.0));
      hitRemote.hitFlashTimer = 0.15;
      this.hud.flashHitmarker(remoteHeadshot);
      this.sound.playHitMarker(remoteHeadshot);
      this.effects.spawnImpact(impactPoint, dir.clone().negate(), 'blood');
      this.net?.send({
        type: 'hit_player',
        targetId: hitRemote.id,
        damage: dmg,
        headshot: remoteHeadshot,
        weaponId: w.spec.id,
        fromPos: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
      });
    } else if (hitBot) {
      this.shotsHit++;
      const dmg = w.spec.damage * (botHeadshot ? w.spec.headshotMult : 1.0);
      hitBot.hp -= dmg;
      hitBot.hitFlashTimer = 0.14;
      this.hud.flashHitmarker(botHeadshot);
      this.sound.playHitMarker(botHeadshot);
      this.effects.spawnImpact(impactPoint, dir.clone().negate(), 'blood');
      if (hitBot.hp <= 0 && hitBot.alive) {
        hitBot.alive = false;
        hitBot.respawnTimer = 4.0;
        hitBot.mesh.rotation.x = -Math.PI / 2;
        hitBot.mesh.position.y = 0.18;
        this.kills++;
        if (botHeadshot) this.headshots++;
        const me = this.roomState?.players.find((p) => p.id === this.net?.selfId);
        this.net?.send({
          type: 'bot_kill_event',
          killerPlayerId: this.net.selfId,
          killerCallsign: me?.callsign || 'MITCHELL',
          killerTeam: this.localTeam,
          victimId: hitBot.id,
          victimCallsign: hitBot.callsign,
          victimTeam: hitBot.mpTeam,
          weaponId: w.spec.id,
          headshot: botHeadshot,
        });
      }
    } else if (bestEnemy) {
      this.shotsHit++;
      const dmg = w.spec.damage * (bestHeadshot ? w.spec.headshotMult : 1.0);
      if (this.mpMode === 'coop' && this.net && !this.net.isHost) {
        bestEnemy.hitFlashTimer = 0.14;
        this.net.send({
          type: 'coop_damage_enemy',
          enemyId: bestEnemy.id,
          damage: dmg,
          headshot: bestHeadshot,
          weaponId: w.spec.id,
        });
      } else {
        const wasAlive = bestEnemy.alive;
        this.damageSoldier(bestEnemy, dmg, bestHeadshot, true);
        if (this.mpMode === 'coop' && this.net?.isHost && wasAlive && !bestEnemy.alive) {
          this.net.send({
            type: 'coop_kill_credit',
            shooterId: this.net.selfId,
            enemyId: bestEnemy.id,
            enemyRole: bestEnemy.role.toUpperCase(),
            weaponId: w.spec.id,
            headshot: bestHeadshot,
          });
        }
      }
      this.hud.flashHitmarker(bestHeadshot);
      this.sound.playHitMarker(bestHeadshot);
      this.effects.spawnImpact(impactPoint, dir.clone().negate(), 'blood');
    } else if (hitDest) {
      this.shotsHit++;
      const dmg = hitDest.armorOnly ? w.spec.armorDamage : w.spec.damage;
      if (this.mpMode === 'coop' && this.net && !this.net.isHost) {
        this.net.send({ type: 'coop_damage_prop', propId: hitDest.id, damage: dmg });
      } else {
        this.damageDestructible(hitDest, dmg, true);
      }
      this.hud.flashHitmarker(false);
      this.sound.playHitMarker(false);
      this.effects.spawnImpact(impactPoint, dir.clone().negate(), 'spark');
    } else if (worldHit) {
      impactPoint = worldHit.point;
      this.effects.spawnImpact(worldHit.point, worldHit.normal, 'dust');
    }

    this.effects.spawnTracer(muzzleWorld, impactPoint, w.spec.tracerColor, w.spec.id === 'barrett' ? 0.036 : 0.02);

    if (this.net && this.mpMode) {
      this.net.send({
        type: 'shot',
        from: [muzzleWorld.x, muzzleWorld.y, muzzleWorld.z],
        to: [impactPoint.x, impactPoint.y, impactPoint.z],
        weaponId: w.spec.id,
        tracerColor: w.spec.tracerColor,
      });
    }
  }

  private raySphereIntersect(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    center: THREE.Vector3,
    radius: number
  ): number | null {
    const oc = origin.clone().sub(center);
    const b = oc.dot(dir);
    const c = oc.dot(oc) - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    return t > 0.1 ? t : null;
  }

  private damageSoldier(s: SoldierEntity, damage: number, headshot: boolean, fromPlayer: boolean): void {
    if (!s.alive) return;
    s.hp -= damage;
    s.hitFlashTimer = 0.14;
    if (s.team === 'enemy') {
      s.alerted = true;
      s.spotted = true;
      s.spottedTimer = Math.max(s.spottedTimer, 10);
    }

    if (s.hp <= 0) {
      if (s.team === 'ghost') {
        s.hp = 0;
        s.downed = true;
        s.reviveTimer = 0;
        this.sound.playRadioBeep('alert');
        this.hud.pushRadio(s.callsign, "I'm hit! Need medic [H]!", 'red');
      } else {
        s.alive = false;
        s.hp = 0;
        s.mesh.rotation.x = -Math.PI / 2;
        s.mesh.position.y = 0.18;
        this.kills++;
        if (headshot && fromPlayer) this.headshots++;
        if (!fromPlayer) {
          this.hud.pushRadio('GHOST TEAM', 'Tango down!', 'cyan');
        }
        // Drop tactical supply pickups on heavy/elite or 35% of standard hostiles!
        if (s.role === 'heavy' || s.role === 'elite' || Math.random() < 0.35) {
          this.spawnSupplyPickup(s.position, Math.random() < 0.45 ? 'medkit' : 'ammo');
        }
      }
    }
  }

  private damageDestructible(prop: DestructibleProp, damage: number, causeExplosion = true): void {
    if (prop.destroyed || !this.world || !this.effects) return;
    prop.hp -= damage;
    if (prop.hp <= 0) {
      prop.destroyed = true;
      if (prop.colliderId) {
        const idx = this.world.colliders.findIndex((c) => c.id === prop.colliderId);
        if (idx !== -1) this.world.colliders.splice(idx, 1);
      }

      const isExplosive =
        prop.kind === 'barrel' ||
        prop.kind === 'technical' ||
        prop.kind === 'generator' ||
        prop.kind === 'cache' ||
        prop.kind === 'mortar' ||
        prop.kind === 'radar';

      if (causeExplosion && isExplosive) {
        const radius = prop.kind === 'technical' ? 11 : prop.kind === 'barrel' ? 8.5 : 7.5;
        const expDmg = prop.kind === 'barrel' ? 180 : 140;
        this.effects.spawnExplosion(prop.position, radius);
        this.handleExplosion(prop.position, radius, expDmg, prop.kind === 'technical');
      } else {
        this.effects.spawnImpact(prop.position, new THREE.Vector3(0, 1, 0), 'dust');
      }

      if (prop.kind === 'barrel' || prop.kind === 'crate') {
        prop.mesh.visible = false;
        if (prop.kind === 'crate' && Math.random() < 0.6) {
          this.spawnSupplyPickup(prop.position, Math.random() < 0.5 ? 'ammo' : 'medkit');
        }
      } else {
        this.effects.spawnBurningWreck(prop.position);
        prop.mesh.scale.set(1, 0.32, 1);
        prop.mesh.traverse((obj) => {
          if (obj.name === 'objective_beacon') obj.visible = false;
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material = new THREE.MeshStandardMaterial({ color: 0x1e1c1a, roughness: 0.98 });
          }
        });
      }
    }
  }

  private handleExplosion(center: THREE.Vector3, radius: number, damage: number, massive: boolean): void {
    const distToPlayer = this.playerPos.distanceTo(center);
    this.sound.playExplosion(distToPlayer, massive);
    if (distToPlayer < radius * 2.8) {
      this.screenShake = Math.max(this.screenShake, (1 - distToPlayer / (radius * 2.8)) * (massive ? 1.5 : 0.95));
    }

    this.ai.alertEnemiesNear(center, 70, this.enemies);

    if (!this.mpMode || (this.mpMode === 'coop' && this.net?.isHost)) {
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const d = e.position.distanceTo(center);
        if (d < radius) {
          const falloff = 1 - d / radius;
          this.damageSoldier(e, damage * falloff, false, true);
        }
      }
    }

    if ((this.mpMode === 'tdm' || this.mpMode === 'ffa') && this.net) {
      for (const rp of this.remotePlayers.values()) {
        if (!rp.alive) continue;
        if (this.mpMode === 'tdm' && rp.team === this.localTeam) continue;
        const d = rp.position.distanceTo(center);
        if (d < radius) {
          const falloff = 1 - d / radius;
          this.net.send({
            type: 'hit_player',
            targetId: rp.id,
            damage: Math.round(damage * falloff),
            headshot: false,
            weaponId: 'scarl',
            fromPos: [center.x, center.y, center.z],
          });
        }
      }
      for (const bot of this.pvpBots) {
        if (!bot.alive) continue;
        if (this.mpMode === 'tdm' && bot.mpTeam === this.localTeam) continue;
        const d = bot.position.distanceTo(center);
        if (d < radius) {
          bot.hp -= damage * (1 - d / radius);
          if (bot.hp <= 0) {
            bot.alive = false;
            bot.respawnTimer = 4.0;
            bot.mesh.rotation.x = -Math.PI / 2;
            bot.mesh.position.y = 0.18;
            const me = this.roomState?.players.find((p) => p.id === this.net?.selfId);
            this.net.send({
              type: 'bot_kill_event',
              killerPlayerId: this.net.selfId,
              killerCallsign: me?.callsign || 'MITCHELL',
              killerTeam: this.localTeam,
              victimId: bot.id,
              victimCallsign: bot.callsign,
              victimTeam: bot.mpTeam,
              weaponId: 'scarl',
              headshot: false,
            });
          }
        }
      }
    }

    if (distToPlayer < radius * 0.72) {
      const falloff = 1 - distToPlayer / (radius * 0.72);
      this.damagePlayer(damage * 0.35 * falloff, center);
    }

    if (this.world && (!this.mpMode || this.mpMode !== 'coop' || this.net?.isHost)) {
      for (const prop of this.world.destructibles) {
        if (prop.destroyed) continue;
        const d = prop.position.distanceTo(center);
        if (d > 0.2 && d < radius) {
          this.damageDestructible(prop, damage * (1 - d / radius), true);
        }
      }
    }
  }

  private handleAIShot(ev: AIShotEvent): void {
    if (!this.effects) return;
    this.effects.spawnWorldMuzzleFlash(ev.from, ev.tracerColor);
    this.effects.spawnTracer(ev.from, ev.to, ev.tracerColor, 0.022);
    const dist = this.playerPos.distanceTo(ev.from);
    if (dist < 85) {
      this.sound.playGunshot(ev.shooter.role === 'sniper' ? 'barrett' : 'scarl', dist);
    }

    if (ev.hitPlayer) {
      this.damagePlayer(ev.damage, ev.from);
    } else if (ev.hitEntity) {
      this.damageSoldier(ev.hitEntity, ev.damage, false, false);
      this.effects.spawnImpact(ev.to, new THREE.Vector3(0, 1, 0), 'blood');
    } else {
      if (this.playerAlive && ev.shooter.team === 'enemy' && pointToSegmentDistance(this.camera.position, ev.from, ev.to) < 2.2) {
        this.sound.playBulletWhiz();
      }
      this.effects.spawnImpact(ev.to, new THREE.Vector3(0, 1, 0), 'dust');
    }
  }

  private damagePlayer(amount: number, fromPos: THREE.Vector3): void {
    if (!this.playerAlive || this.playerDowned || this.missionEnded) return;
    this.playerHp = Math.max(0, this.playerHp - amount);
    this.sound.playPlayerHit();
    this.screenShake = Math.max(this.screenShake, 0.32);

    const toSrc = fromPos.clone().sub(this.playerPos);
    const worldAngle = Math.atan2(toSrc.x, -toSrc.z);
    this.hud.flashDamage(worldAngle + this.playerYaw);

    if (this.playerHp <= 0) {
      if (this.mpMode === 'coop') {
        const otherAlive = Array.from(this.remotePlayers.values()).some((rp) => rp.alive && !rp.downed);
        if (otherAlive) {
          this.playerDowned = true;
          this.respawnTimer = 18;
          this.hud.setRespawnState(true, this.respawnTimer, '', true);
          this.hud.pushRadio('CROSS-COM', 'You are DOWNED! Teammates can revive you with [H].', 'red');
          return;
        }
        this.playerAlive = false;
        if (this.net?.isHost) {
          this.net.send({ type: 'coop_mission_end', victory: false });
        }
        return;
      }
      if (this.mpMode === 'tdm' || this.mpMode === 'ffa') {
        this.playerAlive = false;
        this.respawnTimer = 3.5;
        this.hud.setRespawnState(true, this.respawnTimer, this.lastKillerCallsign || 'HOSTILE', false);
        return;
      }
      this.playerAlive = false;
      this.finishMission(false);
    }
  }

  private updateAmbientWorld(dt: number): void {
    if (!this.world) return;

    this.uavOrbitAngle += dt * (this.uavActive ? 0.55 : 0.22);
    if (this.uavMesh) {
      const r = 24;
      const cx = this.playerPos.x * 0.45;
      const cz = this.playerPos.z * 0.45 - 8;
      this.uavMesh.position.set(
        cx + Math.cos(this.uavOrbitAngle) * r,
        34,
        cz + Math.sin(this.uavOrbitAngle) * r
      );
      this.uavMesh.rotation.y = -this.uavOrbitAngle;
      const rotor = this.uavMesh.getObjectByName('uav_rotor');
      if (rotor) rotor.rotation.y += dt * 32;
    }

    // Black Hawk swoops down toward extraction LZ once final extract objective is active!
    const activeExtract = this.objectives.find((o) => o.active && !o.completed && o.def.kind === 'extract');
    const heliAng = this.missionTime * (activeExtract ? 0.34 : 0.14);
    const orbitR = activeExtract ? 16 : 58;
    const targetY = activeExtract ? 16 + Math.sin(heliAng * 2) * 1.1 : 36 + Math.sin(heliAng * 2) * 1.5;
    const centerX = activeExtract ? activeExtract.def.position[0] : 0;
    const centerZ = activeExtract ? activeExtract.def.position[2] : 0;
    const desiredHeliPos = new THREE.Vector3(
      centerX + Math.cos(heliAng) * orbitR,
      targetY,
      centerZ + Math.sin(heliAng) * orbitR
    );
    this.world.helicopter.position.lerp(desiredHeliPos, Math.min(1, dt * 1.8));
    this.world.helicopter.rotation.y = -heliAng;
    const hRotor = this.world.helicopter.getObjectByName('heli_rotor');
    if (hRotor) hRotor.rotation.y += dt * 26;

    for (const d of this.world.destructibles) {
      if (d.destroyed) continue;
      const dish = d.mesh.getObjectByName('radar_dish');
      if (dish) dish.rotation.y += dt * 1.4;
      const beacon = d.mesh.getObjectByName('objective_beacon');
      if (beacon) beacon.rotation.y += dt * 2.5;
    }

    this.world.dustPoints.rotation.y += dt * 0.012;
  }

  private updateObjectivesAndHints(): void {
    if (!this.world || this.missionEnded) return;

    const isAuthoritative = !this.mpMode || (this.mpMode === 'coop' && this.net?.isHost);

    if (isAuthoritative) {
      let allPriorDone = true;
      for (const obj of this.objectives) {
        if (!obj.completed && (!obj.def.requiresAllPrevious || allPriorDone)) {
          obj.active = true;
        }

        if (obj.active && !obj.completed) {
          if (obj.def.kind === 'destroy' && obj.def.targetPropIds) {
            const total = obj.def.targetPropIds.length;
            let destroyedCount = 0;
            for (const pid of obj.def.targetPropIds) {
              const p = this.world.destructibles.find((d) => d.id === pid);
              if (!p || p.destroyed) destroyedCount++;
            }
            obj.progress = destroyedCount / total;
            if (destroyedCount >= total) {
              obj.completed = true;
              this.grenades = Math.min(5, this.grenades + 1);
              this.smokes = Math.min(4, this.smokes + 1);
              this.arsenal[this.currentWeaponId].reserve += this.arsenal[this.currentWeaponId].spec.magSize;
              this.sound.playRadioBeep('objective');
              this.hud.pushRadio('OVERLORD', `Objective complete: ${obj.def.title}! Resupply +1 Frag & Smoke.`, 'amber');
            }
          } else if (obj.def.kind === 'extract') {
            const target = new THREE.Vector3(...obj.def.position);
            const anyInZone =
              this.playerPos.distanceTo(target) <= (obj.def.radius ?? 10) ||
              Array.from(this.remotePlayers.values()).some(
                (rp) => rp.alive && !rp.downed && rp.position.distanceTo(target) <= (obj.def.radius ?? 10)
              );
            const nearEnemies = this.enemies.filter((e) => e.alive && e.position.distanceTo(target) < 20).length;
            if (anyInZone && nearEnemies === 0) {
              obj.completed = true;
              this.sound.playRadioBeep('objective');
              this.hud.pushRadio('BLACK HAWK', 'Ghost Team on LZ — extracting now!', 'amber');
            }
          }
        }
        if (!obj.completed) allPriorDone = false;
      }

      if (this.objectives.length > 0 && this.objectives.every((o) => o.completed)) {
        if (this.mpMode === 'coop' && this.net?.isHost) {
          this.net.send({ type: 'coop_mission_end', victory: true });
        } else {
          this.finishMission(true);
        }
      }
    }

    let hint: string | null = null;
    const downedRemote = Array.from(this.remotePlayers.values()).find(
      (rp) => rp.downed && rp.position.distanceTo(this.playerPos) < 5.5
    );
    const downedNear = this.ghosts.find((g) => g.alive && g.downed && g.position.distanceTo(this.playerPos) < 5.5);
    if (downedRemote) {
      hint = `PRESS [H] TO REVIVE ${downedRemote.callsign}`;
    } else if (downedNear) {
      hint = `PRESS [H] TO REVIVE ${downedNear.callsign}`;
    } else {
      const extObj = this.objectives.find((o) => o.active && !o.completed && o.def.kind === 'extract');
      if (extObj) {
        const target = new THREE.Vector3(...extObj.def.position);
        if (this.playerPos.distanceTo(target) <= (extObj.def.radius ?? 10) + 2) {
          const nearEnemies = this.enemies.filter((e) => e.alive && e.position.distanceTo(target) < 20).length;
          if (nearEnemies > 0) hint = `CLEAR ${nearEnemies} HOSTILE(S) AROUND EXTRACTION LZ!`;
        }
      }
    }
    this.hud.setContextHint(hint);
  }

  private finishMission(victory: boolean): void {
    this.missionEnded = true;
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.hud.setScopeOverlay(false);
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }

    const stats: MissionStats = {
      missionId: this.mission.id,
      victory,
      kills: this.kills,
      headshots: this.headshots,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      timeSeconds: this.missionTime,
      ghostsStanding: this.ghosts.filter((g) => g.alive && !g.downed).length,
      objectivesDone: this.objectives.filter((o) => o.completed).length,
      objectivesTotal: this.objectives.length,
    };
    this.onMissionEnd?.(stats);
  }

  private renderFrame(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;

    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.render(this.scene, this.camera);

    if (this.running && !this.tacMapOpen && !this.missionEnded) {
      const rect = this.hud.getCrossComViewportRect();
      if (rect.width > 10 && rect.height > 10) {
        this.updatePipCamera();
        const glX = Math.floor(rect.left);
        const glY = Math.floor(h - rect.bottom);
        const glW = Math.floor(rect.width);
        const glH = Math.floor(rect.height);

        this.weaponPivot.visible = false;
        this.renderer.setScissorTest(true);
        this.renderer.setScissor(glX, glY, glW, glH);
        this.renderer.setViewport(glX, glY, glW, glH);
        this.renderer.clearDepth();
        this.pipCamera.aspect = glW / glH;
        this.pipCamera.updateProjectionMatrix();
        this.renderer.render(this.scene, this.pipCamera);
        this.renderer.setScissorTest(false);
        this.weaponPivot.visible = true;
      }
    }
  }

  private updatePipCamera(): void {
    if (this.ccFeedMode === 'uav' && this.uavMesh) {
      this.pipCamera.position.copy(this.uavMesh.position).add(new THREE.Vector3(0, -1.2, 0));
      const activeObj = this.objectives.find((o) => o.active && !o.completed);
      const lookPt = activeObj
        ? new THREE.Vector3(...activeObj.def.position).lerp(this.playerPos, 0.45)
        : this.playerPos.clone();
      this.pipCamera.lookAt(lookPt);
      return;
    }

    const rp = this.remotePlayers.get(this.ccFeedMode);
    if (rp && rp.alive) {
      const forward = new THREE.Vector3(Math.sin(rp.yaw), 0, Math.cos(rp.yaw));
      const camPos = rp.position
        .clone()
        .add(new THREE.Vector3(0, rp.crouching ? 1.25 : 1.65, 0))
        .addScaledVector(forward, 0.45);
      this.pipCamera.position.copy(camPos);
      this.pipCamera.lookAt(camPos.clone().addScaledVector(forward, 18).add(new THREE.Vector3(0, -0.3, 0)));
      return;
    }

    const ghostMap: Record<string, string> = {
      allen: 'ghost_allen',
      brown: 'ghost_brown',
      kirkland: 'ghost_kirkland',
    };
    const g = this.ghosts.find((x) => x.id === ghostMap[this.ccFeedMode]);
    if (g && g.alive) {
      const forward = new THREE.Vector3(Math.sin(g.yaw), 0, Math.cos(g.yaw));
      const camPos = g.position
        .clone()
        .add(new THREE.Vector3(0, g.crouching ? 1.25 : 1.65, 0))
        .addScaledVector(forward, 0.45);
      this.pipCamera.position.copy(camPos);
      this.pipCamera.lookAt(camPos.clone().addScaledVector(forward, 18).add(new THREE.Vector3(0, -0.4, 0)));
    }
  }
}
