import * as THREE from 'three';

export type WeaponId = 'scarl' | 'mrc' | 'm249' | 'mp5sd' | 'barrett' | 'beretta';
export type PrimaryRifleId = 'scarl' | 'mrc' | 'm249';
export type FireMode = 'auto' | 'semi';
export type Difficulty = 'normal' | 'veteran' | 'ghost';
export type SquadOrderType = 'move' | 'follow' | 'attack' | 'cover';
export type CrossComFeedMode = 'uav' | 'allen' | 'brown' | 'kirkland' | string;
export type MultiplayerMode = 'coop' | 'tdm' | 'ffa';
export type MultiplayerTeam = 'ghost' | 'rebel' | 'ffa';

export interface GameSettings {
  sensitivity: number; // 0.3 .. 2.5 (default 1.0)
  invertY: boolean;
  fov: number; // 65 .. 95 (default 74)
  volume: number; // 0 .. 1 (default 0.6)
  muted: boolean;
  highQuality: boolean;
  showMiniRadar: boolean;
}

export interface SupplyPickup {
  id: string;
  kind: 'ammo' | 'medkit';
  position: THREE.Vector3;
  mesh: THREE.Group;
  life: number;
}

export interface SmokeCloud {
  position: THREE.Vector3;
  radius: number;
  life: number;
  maxLife: number;
}

export interface RoomSummary {
  code: string;
  name: string;
  mode: MultiplayerMode;
  missionId: string;
  difficulty: Difficulty;
  scoreLimit: number;
  botCount?: number;
  status: 'lobby' | 'playing';
  playerCount: number;
  maxPlayers: number;
  hostCallsign: string;
}

export interface RoomPlayer {
  id: string;
  callsign: string;
  team: MultiplayerTeam;
  ready: boolean;
  kills: number;
  deaths: number;
  headshots: number;
  hp: number;
  alive: boolean;
  downed: boolean;
  weaponId: WeaponId;
}

export interface RoomState extends RoomSummary {
  hostId: string;
  scores: { ghost: number; rebel: number };
  players: RoomPlayer[];
}

export interface RemotePlayerEntity {
  id: string;
  callsign: string;
  team: MultiplayerTeam;
  mesh: THREE.Group;
  headMesh: THREE.Object3D;
  weaponMesh: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  muzzlePoint: THREE.Object3D;
  position: THREE.Vector3;
  targetPosition: THREE.Vector3;
  yaw: number;
  targetYaw: number;
  pitch: number;
  crouching: boolean;
  moving: boolean;
  hp: number;
  alive: boolean;
  downed: boolean;
  weaponId: WeaponId;
  walkPhase: number;
  spotted: boolean;
  spottedTimer: number;
  hitFlashTimer: number;
  lastUpdate: number;
}

export interface KillFeedEntry {
  killerCallsign: string;
  killerTeam: MultiplayerTeam;
  victimCallsign: string;
  victimTeam: MultiplayerTeam;
  weaponId: WeaponId;
  headshot: boolean;
}

export interface WeaponSpec {
  id: WeaponId;
  slot: number;
  name: string;
  shortName: string;
  caliber: string;
  damage: number;
  headshotMult: number;
  armorDamage: number;
  fireRate: number; // rounds per second
  magSize: number;
  maxReserve: number;
  reloadTime: number; // seconds
  spreadHip: number; // radians
  spreadAds: number; // radians
  recoilPitch: number;
  recoilYaw: number;
  adsFov: number;
  range: number;
  suppressed: boolean;
  hasScopeOverlay: boolean;
  defaultFireMode: FireMode;
  allowAuto: boolean;
  tracerColor: number;
}

export interface WeaponRuntime {
  spec: WeaponSpec;
  mag: number;
  reserve: number;
  fireMode: FireMode;
  cooldown: number;
  reloading: boolean;
  reloadProgress: number;
}

export interface BoxCollider {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  isLowCover?: boolean;
  destructibleId?: string;
  blocksSight?: boolean;
}

export interface DestructibleProp {
  id: string;
  kind: 'barrel' | 'crate' | 'mortar' | 'cache' | 'radar' | 'generator' | 'technical';
  mesh: THREE.Group;
  position: THREE.Vector3;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  armorOnly?: boolean; // requires heavy/explosive or takes reduced small-arms damage
  colliderId?: string;
  objectiveId?: string;
  turretCooldown?: number;
  turretHead?: THREE.Object3D;
}

export interface ObjectiveDef {
  id: string;
  title: string;
  kind: 'destroy' | 'clear_zone' | 'extract';
  position: [number, number, number];
  radius?: number;
  targetPropIds?: string[];
  requiresAllPrevious?: boolean;
}

export interface ObjectiveState {
  def: ObjectiveDef;
  completed: boolean;
  active: boolean;
  progress: number; // 0..1
}

export interface EnemySpawnDef {
  id: string;
  role: 'guerrillo' | 'elite' | 'sniper' | 'heavy';
  position: [number, number, number];
  patrolPoints?: [number, number, number][];
  facing?: number;
  elevated?: boolean;
}

export interface BuildingDef {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  style: 'ochre' | 'terracotta' | 'colonial' | 'concrete' | 'shanty' | 'industrial';
  hasArches?: boolean;
  hasRoofParapet?: boolean;
  hasBalcony?: boolean;
  hasAwning?: boolean;
  yBase?: number;
}

export interface PropDef {
  kind:
    | 'sandbag'
    | 'barrier'
    | 'car'
    | 'truck'
    | 'crate'
    | 'barrel'
    | 'pillar'
    | 'tree'
    | 'lamp'
    | 'fountain'
    | 'tank_silo'
    | 'mortar'
    | 'cache'
    | 'radar'
    | 'generator'
    | 'technical'
    | 'helipad';
  x: number;
  y?: number;
  z: number;
  rotY?: number;
  scale?: number;
  id?: string;
  objectiveId?: string;
}

export interface CoverNode {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  occupiedBy: string | null;
}

export interface MissionDef {
  id: string;
  code: string;
  title: string;
  location: string;
  timeOfDay: 'day' | 'golden' | 'morning' | 'night';
  description: string;
  tacticalTip: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  playerSpawn: [number, number, number];
  playerYaw: number;
  buildings: BuildingDef[];
  props: PropDef[];
  enemies: EnemySpawnDef[];
  objectives: ObjectiveDef[];
  roads: { x: number; z: number; w: number; d: number }[];
  ambientHex: number;
  skyTopHex: number;
  skyBottomHex: number;
  fogHex: number;
  fogNear: number;
  fogFar: number;
  sunHex: number;
  sunIntensity: number;
  sunDir: [number, number, number];
}

export interface SoldierEntity {
  id: string;
  callsign: string;
  team: 'ghost' | 'enemy';
  role: 'rifleman' | 'grenadier' | 'marksman' | 'guerrillo' | 'elite' | 'sniper' | 'heavy';
  mesh: THREE.Group;
  headMesh: THREE.Object3D;
  weaponMesh: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  muzzlePoint: THREE.Object3D;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  downed?: boolean; // Ghosts can be downed and revived!
  reviveTimer?: number;
  crouching: boolean;
  fireCooldown: number;
  burstLeft: number;
  reloadTimer: number;
  spotted: boolean;
  spottedTimer: number;
  alerted: boolean;
  state: 'idle' | 'move' | 'attack' | 'cover' | 'follow' | 'patrol' | 'flank' | 'downed';
  order: SquadOrderType;
  targetPos: THREE.Vector3 | null;
  targetEntityId: string | null;
  patrolPoints: THREE.Vector3[];
  patrolIndex: number;
  walkPhase: number;
  hitFlashTimer: number;
  voiceCooldown: number;
  speed: number;
  accuracy: number;
  damage: number;
  fireRate: number;
  engagementRange: number;
  stuckTimer: number;
  lastCheckPos: THREE.Vector3;
}

export interface MissionStats {
  missionId: string;
  victory: boolean;
  kills: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  timeSeconds: number;
  ghostsStanding: number;
  objectivesDone: number;
  objectivesTotal: number;
}
