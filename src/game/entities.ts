import * as THREE from 'three';
import { Difficulty, EnemySpawnDef, MultiplayerTeam, RemotePlayerEntity, SoldierEntity, WeaponId } from './types';

function createSoldierMesh(
  team: 'ghost' | 'enemy',
  role: SoldierEntity['role']
): {
  mesh: THREE.Group;
  headMesh: THREE.Object3D;
  weaponMesh: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  muzzlePoint: THREE.Object3D;
} {
  const root = new THREE.Group();

  // Palette inspired by GRAW PC: Ghosts in olive/tan Future Force Warrior gear + glowing blue Cross-Com eyepiece;
  // Rebels in dark urban khaki/crimson bandana or black Aguila 7 elite armor
  let uniformColor = 0x565d47;
  let vestColor = 0x7b6d52;
  let helmetColor = 0x4b5143;
  let accentColor = 0x57d6ff;

  if (team === 'enemy') {
    if (role === 'guerrillo') {
      uniformColor = 0x5c5346;
      vestColor = 0x3b352d;
      helmetColor = 0x7a2b24; // rebel red cap/bandana
      accentColor = 0x99352b;
    } else if (role === 'elite') {
      uniformColor = 0x26292e;
      vestColor = 0x1a1c20;
      helmetColor = 0x1e2228;
      accentColor = 0xff4b3e;
    } else if (role === 'sniper') {
      uniformColor = 0x494d3b;
      vestColor = 0x35392a;
      helmetColor = 0x3f4432;
      accentColor = 0xd9a13b;
    } else {
      // heavy
      uniformColor = 0x2d2a28;
      vestColor = 0x423830;
      helmetColor = 0x1c1c1e;
      accentColor = 0xff6233;
    }
  }

  const matUniform = new THREE.MeshStandardMaterial({ color: uniformColor, roughness: 0.85 });
  const matVest = new THREE.MeshStandardMaterial({ color: vestColor, roughness: 0.72 });
  const matHelmet = new THREE.MeshStandardMaterial({ color: helmetColor, roughness: 0.6 });
  const matSkin = new THREE.MeshStandardMaterial({ color: 0xc29876, roughness: 0.8 });
  const matBoot = new THREE.MeshStandardMaterial({ color: 0x1f1d1b, roughness: 0.9 });
  const matGun = new THREE.MeshStandardMaterial({ color: 0x25282c, roughness: 0.45, metalness: 0.7 });
  const matVisor = new THREE.MeshBasicMaterial({ color: accentColor });

  // Legs (pivot at hip y = 0.84)
  const makeLeg = (xOff: number) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(xOff, 0.84, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.46, 0.2), matUniform);
    thigh.position.y = -0.23;
    thigh.castShadow = true;
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.36, 0.17), matUniform);
    shin.position.y = -0.58;
    shin.castShadow = true;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.26), matBoot);
    boot.position.set(0, -0.78, 0.04);
    legPivot.add(thigh, shin, boot);
    return legPivot;
  };

  const leftLeg = makeLeg(-0.13);
  const rightLeg = makeLeg(0.13);
  root.add(leftLeg, rightLeg);

  // Torso + tactical Crye/FFW plate carrier
  const torsoScale = role === 'heavy' ? 1.18 : 1.0;
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.42 * torsoScale, 0.56, 0.24 * torsoScale),
    matUniform
  );
  torso.position.y = 1.14;
  torso.castShadow = true;
  root.add(torso);

  const vest = new THREE.Mesh(
    new THREE.BoxGeometry(0.46 * torsoScale, 0.42, 0.29 * torsoScale),
    matVest
  );
  vest.position.y = 1.16;
  vest.castShadow = true;
  root.add(vest);

  // Backpack / radio pack
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.14), matVest);
  pack.position.set(0, 1.18, -0.19);
  root.add(pack);

  if (team === 'ghost') {
    // Radio whip antenna on Ghosts
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.55, 5), matGun);
    ant.position.set(-0.13, 1.56, -0.21);
    root.add(ant);
    // Subtle cyan IFF shoulder patch
    const iff = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.08), matVisor);
    iff.position.set(0.24, 1.32, 0.04);
    root.add(iff);
  }

  // Arms holding rifle forward (+Z is forward for entities)
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.38, 0.14), matUniform);
  armL.position.set(-0.27 * torsoScale, 1.16, 0.15);
  armL.rotation.x = -0.95;
  armL.rotation.z = -0.2;
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.38, 0.14), matUniform);
  armR.position.set(0.25 * torsoScale, 1.14, 0.14);
  armR.rotation.x = -1.1;
  root.add(armL, armR);

  // Head + Helmet + Cross-Com Monocle
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.56, 0.01);

  const face = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.22), matSkin);
  face.castShadow = true;
  headGroup.add(face);

  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.15, 0.27), matHelmet);
  helmet.position.set(0, 0.09, -0.01);
  helmet.castShadow = true;
  headGroup.add(helmet);

  // Tactical goggles / Cross-Com monocle
  if (team === 'ghost') {
    const monocle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.04), matVisor);
    monocle.position.set(0.055, 0.015, 0.12);
    headGroup.add(monocle);
  } else {
    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.04), matVisor);
    goggles.position.set(0, 0.02, 0.115);
    headGroup.add(goggles);
  }

  root.add(headGroup);

  // Rifle mesh
  const weaponMesh = new THREE.Group();
  weaponMesh.position.set(0.12, 1.18, 0.32);
  const gunLen = role === 'sniper' || role === 'marksman' ? 0.92 : role === 'heavy' ? 0.78 : 0.64;
  const gunBody = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, gunLen), matGun);
  gunBody.position.z = gunLen * 0.28;
  weaponMesh.add(gunBody);
  const gunMag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.07), matGun);
  gunMag.position.set(0, -0.1, 0.12);
  weaponMesh.add(gunMag);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.02, gunLen * 0.78 + 0.06);
  weaponMesh.add(muzzlePoint);
  root.add(weaponMesh);

  return { mesh: root, headMesh: headGroup, weaponMesh, leftLeg, rightLeg, muzzlePoint };
}

export function createGhostSquad(spawnPos: [number, number, number]): SoldierEntity[] {
  const specs: {
    id: string;
    callsign: string;
    role: 'rifleman' | 'grenadier' | 'marksman';
    offset: [number, number, number];
    damage: number;
    fireRate: number;
    range: number;
  }[] = [
    {
      id: 'ghost_allen',
      callsign: 'ALLEN',
      role: 'rifleman',
      offset: [-3.2, 0, -2.2],
      damage: 26,
      fireRate: 6.5,
      range: 58,
    },
    {
      id: 'ghost_brown',
      callsign: 'BROWN',
      role: 'grenadier',
      offset: [3.2, 0, -2.2],
      damage: 32,
      fireRate: 5.0,
      range: 55,
    },
    {
      id: 'ghost_kirkland',
      callsign: 'KIRKLAND',
      role: 'marksman',
      offset: [0, 0, -4.2],
      damage: 58,
      fireRate: 1.8,
      range: 85,
    },
  ];

  return specs.map((s) => {
    const parts = createSoldierMesh('ghost', s.role);
    const pos = new THREE.Vector3(
      spawnPos[0] + s.offset[0],
      spawnPos[1],
      spawnPos[2] + s.offset[2]
    );
    parts.mesh.position.copy(pos);
    return {
      id: s.id,
      callsign: s.callsign,
      team: 'ghost',
      role: s.role,
      ...parts,
      position: pos,
      velocity: new THREE.Vector3(),
      yaw: Math.PI, // facing -Z (north)
      hp: 150,
      maxHp: 150,
      alive: true,
      downed: false,
      reviveTimer: 0,
      crouching: false,
      fireCooldown: 0,
      burstLeft: 0,
      reloadTimer: 0,
      spotted: true,
      spottedTimer: 999,
      alerted: true,
      state: 'follow',
      order: 'follow',
      targetPos: null,
      targetEntityId: null,
      patrolPoints: [],
      patrolIndex: 0,
      walkPhase: Math.random() * 6,
      hitFlashTimer: 0,
      voiceCooldown: 0,
      speed: 6.4,
      accuracy: 0.78,
      damage: s.damage,
      fireRate: s.fireRate,
      engagementRange: s.range,
      stuckTimer: 0,
      lastCheckPos: pos.clone(),
    };
  });
}

export function createEnemyEntity(def: EnemySpawnDef, difficulty: Difficulty): SoldierEntity {
  const diffHpMult = difficulty === 'ghost' ? 1.2 : difficulty === 'veteran' ? 1.05 : 0.9;
  const diffDmgMult = difficulty === 'ghost' ? 1.45 : difficulty === 'veteran' ? 1.15 : 0.85;
  const diffAccMult = difficulty === 'ghost' ? 1.25 : difficulty === 'veteran' ? 1.05 : 0.85;

  const baseStats = {
    guerrillo: { hp: 80, dmg: 9, rate: 4.5, range: 50, acc: 0.44, speed: 4.5 },
    elite: { hp: 115, dmg: 12, rate: 6.0, range: 60, acc: 0.56, speed: 5.0 },
    sniper: { hp: 75, dmg: 26, rate: 0.85, range: 90, acc: 0.72, speed: 3.8 },
    heavy: { hp: 200, dmg: 13, rate: 7.5, range: 54, acc: 0.48, speed: 3.5 },
  }[def.role];

  const parts = createSoldierMesh('enemy', def.role);
  const pos = new THREE.Vector3(def.position[0], def.position[1], def.position[2]);
  parts.mesh.position.copy(pos);

  const patrolPoints = (def.patrolPoints || []).map((p) => new THREE.Vector3(p[0], p[1], p[2]));

  return {
    id: def.id,
    callsign: def.role.toUpperCase(),
    team: 'enemy',
    role: def.role,
    ...parts,
    position: pos,
    velocity: new THREE.Vector3(),
    yaw: def.facing ?? 0,
    hp: Math.round(baseStats.hp * diffHpMult),
    maxHp: Math.round(baseStats.hp * diffHpMult),
    alive: true,
    crouching: false,
    fireCooldown: 0.6 + Math.random() * 0.6,
    burstLeft: 0,
    reloadTimer: 0,
    spotted: false,
    spottedTimer: 0,
    alerted: false,
    state: patrolPoints.length > 1 ? 'patrol' : 'idle',
    order: 'cover',
    targetPos: null,
    targetEntityId: null,
    patrolPoints,
    patrolIndex: 0,
    walkPhase: Math.random() * 6,
    hitFlashTimer: 0,
    voiceCooldown: 0,
    speed: baseStats.speed,
    accuracy: Math.min(0.88, baseStats.acc * diffAccMult),
    damage: baseStats.dmg * diffDmgMult,
    fireRate: baseStats.rate,
    engagementRange: baseStats.range,
    stuckTimer: 0,
    lastCheckPos: pos.clone(),
  };
}

export function buildUavDroneMesh(): THREE.Group {
  const g = new THREE.Group();
  const matBody = new THREE.MeshStandardMaterial({ color: 0x3b444c, roughness: 0.45, metalness: 0.6 });
  const matRing = new THREE.MeshStandardMaterial({ color: 0x262c32, roughness: 0.5, metalness: 0.7 });
  const matSensor = new THREE.MeshBasicMaterial({ color: 0x57d6ff });

  // Iconic GRAW Cypher toroidal ducted-fan UAV silhouette!
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.24, 10, 20), matRing);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.25, 0.36, 10), matBody);
  g.add(hub);

  const rotor = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.04, 0.14), matBody);
  rotor.name = 'uav_rotor';
  g.add(rotor);

  const sensor = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), matSensor);
  sensor.position.y = -0.22;
  g.add(sensor);

  return g;
}

export function createRemotePlayerEntity(params: {
  id: string;
  callsign: string;
  team: MultiplayerTeam;
  position?: THREE.Vector3;
}): RemotePlayerEntity {
  const visualTeam = params.team === 'ghost' ? 'ghost' : 'enemy';
  const role = params.team === 'ghost' ? 'rifleman' : params.team === 'rebel' ? 'elite' : 'guerrillo';
  const parts = createSoldierMesh(visualTeam, role);
  const pos = params.position ? params.position.clone() : new THREE.Vector3(0, 0, 0);
  parts.mesh.position.copy(pos);

  return {
    id: params.id,
    callsign: params.callsign,
    team: params.team,
    ...parts,
    position: pos,
    targetPosition: pos.clone(),
    yaw: 0,
    targetYaw: 0,
    pitch: 0,
    crouching: false,
    moving: false,
    hp: 100,
    alive: true,
    downed: false,
    weaponId: 'scarl' as WeaponId,
    walkPhase: 0,
    spotted: params.team === 'ghost',
    spottedTimer: 0,
    hitFlashTimer: 0,
    lastUpdate: performance.now(),
  };
}

export function createPvpBotEntity(
  id: string,
  callsign: string,
  mpTeam: MultiplayerTeam,
  spawnPos: [number, number, number]
): SoldierEntity & { mpTeam: MultiplayerTeam; respawnTimer: number } {
  const visualTeam = mpTeam === 'ghost' ? 'ghost' : 'enemy';
  const role = mpTeam === 'ghost' ? 'rifleman' : 'elite';
  const parts = createSoldierMesh(visualTeam, role);
  const pos = new THREE.Vector3(spawnPos[0], spawnPos[1], spawnPos[2]);
  parts.mesh.position.copy(pos);
  return {
    id,
    callsign,
    team: visualTeam,
    role,
    mpTeam,
    respawnTimer: 0,
    ...parts,
    position: pos,
    velocity: new THREE.Vector3(),
    yaw: mpTeam === 'ghost' ? Math.PI : 0,
    hp: 100,
    maxHp: 100,
    alive: true,
    crouching: false,
    fireCooldown: 0.8 + Math.random() * 0.6,
    burstLeft: 0,
    reloadTimer: 0,
    spotted: mpTeam === 'ghost',
    spottedTimer: 0,
    alerted: true,
    state: 'attack',
    order: 'attack',
    targetPos: null,
    targetEntityId: null,
    patrolPoints: [],
    patrolIndex: 0,
    walkPhase: Math.random() * 6,
    hitFlashTimer: 0,
    voiceCooldown: 0,
    speed: 5.4,
    accuracy: 0.52,
    damage: 14,
    fireRate: 5.5,
    engagementRange: 62,
    stuckTimer: 0,
    lastCheckPos: pos.clone(),
  };
}

export function createSupplyPickupMesh(kind: 'ammo' | 'medkit'): THREE.Group {
  const g = new THREE.Group();
  const isMed = kind === 'medkit';
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.34, 0.42),
    new THREE.MeshStandardMaterial({
      color: isMed ? 0xd9e8e0 : 0x4c583c,
      roughness: 0.55,
      metalness: 0.25,
    })
  );
  box.position.y = 0.45;
  const accentMat = new THREE.MeshBasicMaterial({ color: isMed ? 0x58ff95 : 0xffbe46 });
  if (isMed) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.08), accentMat);
    h.position.set(0, 0.64, 0);
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.24), accentMat);
    v.position.set(0, 0.64, 0);
    g.add(h, v);
  } else {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.14), accentMat);
    stripe.position.set(0, 0.46, 0);
    g.add(stripe);
  }
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.38, 0.48, 16),
    new THREE.MeshBasicMaterial({ color: isMed ? 0x58ff95 : 0xffbe46, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  g.add(box, ring);
  return g;
}
