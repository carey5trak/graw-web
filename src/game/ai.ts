import * as THREE from 'three';
import {
  BoxCollider,
  CoverNode,
  DestructibleProp,
  MultiplayerMode,
  MultiplayerTeam,
  RemotePlayerEntity,
  SoldierEntity,
  SquadOrderType,
} from './types';
import { hasLineOfSight, resolveCircleColliders } from './world';

export interface AIShotEvent {
  shooter: SoldierEntity;
  from: THREE.Vector3;
  to: THREE.Vector3;
  hitPlayer: boolean;
  hitEntity: SoldierEntity | null;
  hitRemotePlayer?: RemotePlayerEntity | null;
  hitProp: DestructibleProp | null;
  damage: number;
  tracerColor: number;
}

export interface AIUpdateContext {
  dt: number;
  playerPos: THREE.Vector3;
  playerYaw: number;
  playerCrouching: boolean;
  playerAlive: boolean;
  ghosts: SoldierEntity[];
  enemies: SoldierEntity[];
  destructibles: DestructibleProp[];
  colliders: BoxCollider[];
  coverNodes: CoverNode[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  uavActive: boolean;
  isSmokeBlocked?: (from: THREE.Vector3, to: THREE.Vector3) => boolean;
  onShot: (ev: AIShotEvent) => void;
  onEnemyGrenade?: (origin: THREE.Vector3, dir: THREE.Vector3) => void;
  onRadio: (speaker: string, msg: string, tone?: 'cyan' | 'amber' | 'red') => void;
}

function angleLerp(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

export class AIController {
  public alertEnemiesNear(
    origin: THREE.Vector3,
    radius: number,
    enemies: SoldierEntity[]
  ): void {
    for (const e of enemies) {
      if (!e.alive) continue;
      if (e.position.distanceTo(origin) <= radius) {
        e.alerted = true;
        if (e.state === 'idle' || e.state === 'patrol') {
          e.state = 'attack';
        }
      }
    }
  }

  public issueSquadOrder(
    ghosts: SoldierEntity[],
    selectedIds: string[] | 'all',
    order: SquadOrderType,
    targetPos: THREE.Vector3 | null,
    onRadio: (speaker: string, msg: string, tone?: 'cyan' | 'amber' | 'red') => void
  ): void {
    const targets = ghosts.filter(
      (g) => g.alive && !g.downed && (selectedIds === 'all' || selectedIds.includes(g.id))
    );
    if (targets.length === 0) return;

    targets.forEach((g, idx) => {
      g.order = order;
      g.state = order;
      if (targetPos) {
        // Spread squadmates into tactical triangle around ordered point
        const ang = (idx / Math.max(1, targets.length)) * Math.PI * 2 + 0.6;
        const spread = targets.length > 1 ? 2.4 : 0;
        g.targetPos = new THREE.Vector3(
          targetPos.x + Math.cos(ang) * spread,
          0,
          targetPos.z + Math.sin(ang) * spread
        );
      } else {
        g.targetPos = null;
      }
    });

    const speaker = targets.length === 1 ? targets[0].callsign : 'GHOST TEAM';
    const lines: Record<SquadOrderType, string[]> = {
      move: ['Roger, moving to waypoint!', 'Copy that, advancing to cover!', 'On the move!'],
      follow: ['Forming up on Lead!', 'Regrouping on Mitchell!', 'Got your six, Lead!'],
      attack: ['Engaging targets!', 'Moving to suppress hostiles!', 'Weapons free, advancing!'],
      cover: ['Holding position, watching sectors.', 'Digging in, covering area.', 'Taking cover!'],
    };
    const pool = lines[order];
    onRadio(speaker, pool[Math.floor(Math.random() * pool.length)], 'cyan');
  }

  public update(ctx: AIUpdateContext): void {
    // 1. Update Ghosts
    for (let i = 0; i < ctx.ghosts.length; i++) {
      this.updateGhost(ctx.ghosts[i], i, ctx);
    }

    // 2. Update Enemies
    for (let i = 0; i < ctx.enemies.length; i++) {
      this.updateEnemy(ctx.enemies[i], ctx);
    }

    // 3. Update Armored Technical Turrets
    this.updateTechnicalTurrets(ctx);
  }

  private updateGhost(g: SoldierEntity, index: number, ctx: AIUpdateContext): void {
    if (!g.alive) return;

    if (g.downed) {
      g.mesh.position.y = -0.62;
      g.mesh.rotation.x = 0.65;
      g.reviveTimer = (g.reviveTimer ?? 0) + ctx.dt;
      // Self-stabilize after 15 seconds if player didn't manually revive
      if (g.reviveTimer > 15) {
        g.downed = false;
        g.hp = Math.round(g.maxHp * 0.5);
        g.mesh.position.y = 0;
        g.mesh.rotation.x = 0;
        ctx.onRadio(g.callsign, 'Back in the fight, Captain!', 'cyan');
      }
      return;
    }

    g.voiceCooldown = Math.max(0, g.voiceCooldown - ctx.dt);
    g.fireCooldown = Math.max(0, g.fireCooldown - ctx.dt);

    // Passive slight health regen out of combat
    if (g.hp < g.maxHp) {
      g.hp = Math.min(g.maxHp, g.hp + ctx.dt * 2.2);
    }

    // Scan for nearest visible enemy & auto-spot for Cross-Com!
    const eyeFrom = g.position.clone().add(new THREE.Vector3(0, g.crouching ? 1.15 : 1.5, 0));
    let bestEnemy: SoldierEntity | null = null;
    let bestDist = g.engagementRange;

    for (const e of ctx.enemies) {
      if (!e.alive) continue;
      const dist = g.position.distanceTo(e.position);
      if (dist < bestDist) {
        const eEye = e.position.clone().add(new THREE.Vector3(0, 1.35, 0));
        if (hasLineOfSight(eyeFrom, eEye, ctx.colliders, true)) {
          if (!e.spotted && g.voiceCooldown <= 0) {
            g.voiceCooldown = 7;
            ctx.onRadio(g.callsign, `Hostile ${e.role} spotted — marking Cross-Com!`, 'amber');
          }
          e.spotted = true;
          e.spottedTimer = Math.max(e.spottedTimer, 7.5);
          bestDist = dist;
          bestEnemy = e;
        }
      }
    }

    // Determine desired movement destination
    let dest: THREE.Vector3 | null = null;
    let wantCrouch = false;

    if (g.order === 'follow') {
      // Tactical wedge behind/beside Mitchell
      const angles = [-2.35, 2.35, Math.PI];
      const dists = [3.6, 3.6, 5.2];
      const ang = ctx.playerYaw + angles[index % 3];
      dest = new THREE.Vector3(
        ctx.playerPos.x + Math.sin(ang) * dists[index % 3],
        0,
        ctx.playerPos.z + Math.cos(ang) * dists[index % 3]
      );
      if (g.position.distanceTo(dest) < 1.8) {
        dest = null;
        wantCrouch = ctx.playerCrouching || bestEnemy !== null;
      }
    } else if (g.order === 'move') {
      if (g.targetPos) {
        if (g.position.distanceTo(g.targetPos) > 1.5) {
          dest = g.targetPos;
        } else {
          wantCrouch = true;
        }
      }
    } else if (g.order === 'attack') {
      if (bestEnemy && bestDist > 16) {
        dest = bestEnemy.position;
      } else if (g.targetPos && g.position.distanceTo(g.targetPos) > 3.5) {
        dest = g.targetPos;
      } else {
        wantCrouch = true;
      }
    } else if (g.order === 'cover') {
      const nearestCover = this.findNearestCover(g.position, ctx.coverNodes, 9);
      if (nearestCover && g.position.distanceTo(nearestCover.position) > 1.2) {
        dest = nearestCover.position;
      } else {
        wantCrouch = true;
      }
    }

    // Move if needed
    let moving = false;
    if (dest) {
      moving = this.moveEntityToward(g, dest, g.speed, ctx);
    }

    g.crouching = !moving && wantCrouch;

    // Aiming & Firing at bestEnemy
    if (bestEnemy) {
      const lookDir = bestEnemy.position.clone().sub(g.position);
      const targetYaw = Math.atan2(lookDir.x, lookDir.z);
      g.yaw = angleLerp(g.yaw, targetYaw, ctx.dt * 9);

      if (g.fireCooldown <= 0) {
        g.fireCooldown = 1 / g.fireRate + Math.random() * 0.18;
        const muzzle = new THREE.Vector3();
        g.muzzlePoint.getWorldPosition(muzzle);

        const hitRoll = Math.random() < g.accuracy * (moving ? 0.65 : 1.0);
        const aimTarget = bestEnemy.position.clone().add(new THREE.Vector3(0, 1.25, 0));
        if (!hitRoll) {
          aimTarget.x += (Math.random() - 0.5) * 1.8;
          aimTarget.y += (Math.random() - 0.5) * 1.1;
          aimTarget.z += (Math.random() - 0.5) * 1.8;
        }

        ctx.onShot({
          shooter: g,
          from: muzzle,
          to: aimTarget,
          hitPlayer: false,
          hitEntity: hitRoll ? bestEnemy : null,
          hitProp: null,
          damage: g.damage,
          tracerColor: 0x72e2ff,
        });
      }
    } else if (dest) {
      const moveDir = dest.clone().sub(g.position);
      if (moveDir.lengthSq() > 0.1) {
        g.yaw = angleLerp(g.yaw, Math.atan2(moveDir.x, moveDir.z), ctx.dt * 7);
      }
    } else {
      // Look roughly forward relative to player
      g.yaw = angleLerp(g.yaw, ctx.playerYaw + Math.PI, ctx.dt * 3);
    }

    this.animateSoldier(g, moving, ctx.dt);
  }

  private updateEnemy(e: SoldierEntity, ctx: AIUpdateContext): void {
    if (!e.alive) return;

    e.fireCooldown = Math.max(0, e.fireCooldown - ctx.dt);

    // UAV Recon Drone automatically spots all enemies!
    if (ctx.uavActive) {
      e.spotted = true;
      e.spottedTimer = Math.max(e.spottedTimer, 2.0);
    } else if (e.spottedTimer > 0) {
      e.spottedTimer -= ctx.dt;
      if (e.spottedTimer <= 0) e.spotted = false;
    }

    const eEye = e.position.clone().add(new THREE.Vector3(0, e.crouching ? 1.15 : 1.5, 0));

    // Find best visible target (Player or Ghosts)
    type TargetInfo = { pos: THREE.Vector3; isPlayer: boolean; entity: SoldierEntity | null; dist: number };
    let target: TargetInfo | null = null;

    if (ctx.playerAlive) {
      const pDist = e.position.distanceTo(ctx.playerPos);
      if (pDist <= e.engagementRange) {
        const pEye = ctx.playerPos.clone().add(new THREE.Vector3(0, ctx.playerCrouching ? 1.05 : 1.52, 0));
        if (
          hasLineOfSight(eEye, pEye, ctx.colliders, false) &&
          !ctx.isSmokeBlocked?.(eEye, pEye)
        ) {
          target = { pos: ctx.playerPos, isPlayer: true, entity: null, dist: pDist };
        }
      }
    }

    for (const g of ctx.ghosts) {
      if (!g.alive || g.downed) continue;
      const gDist = e.position.distanceTo(g.position);
      if (gDist <= e.engagementRange && (!target || gDist < target.dist * 0.85)) {
        const gEye = g.position.clone().add(new THREE.Vector3(0, g.crouching ? 1.05 : 1.45, 0));
        if (
          hasLineOfSight(eEye, gEye, ctx.colliders, false) &&
          !ctx.isSmokeBlocked?.(eEye, gEye)
        ) {
          target = { pos: g.position, isPlayer: false, entity: g, dist: gDist };
        }
      }
    }

    if (target) {
      e.alerted = true;
      e.state = 'attack';
    }

    let moving = false;

    if (!e.alerted) {
      // Patrol gently if patrolPoints exist
      if (e.patrolPoints.length > 1) {
        const pt = e.patrolPoints[e.patrolIndex];
        if (e.position.distanceTo(pt) < 1.2) {
          e.patrolIndex = (e.patrolIndex + 1) % e.patrolPoints.length;
        } else {
          moving = this.moveEntityToward(e, pt, e.speed * 0.45, ctx);
          const d = pt.clone().sub(e.position);
          e.yaw = angleLerp(e.yaw, Math.atan2(d.x, d.z), ctx.dt * 5);
        }
      }
      e.crouching = false;
    } else if (target) {
      // Face target
      const look = target.pos.clone().sub(e.position);
      e.yaw = angleLerp(e.yaw, Math.atan2(look.x, look.z), ctx.dt * 7);

      // Seek cover if exposed and not a sniper/heavy
      if (e.role !== 'sniper' && e.role !== 'heavy') {
        const cover = this.findNearestCover(e.position, ctx.coverNodes, 7.5);
        if (cover && e.position.distanceTo(cover.position) > 1.4 && target.dist > 12) {
          moving = this.moveEntityToward(e, cover.position, e.speed, ctx);
        }
      }

      e.crouching = !moving && e.role !== 'heavy' && target.dist > 14;

      // Elite & Heavy enemies occasionally lob tactical frag grenades when player is at mid-range!
      e.voiceCooldown = Math.max(0, e.voiceCooldown - ctx.dt);
      if (
        ctx.onEnemyGrenade &&
        target.isPlayer &&
        (e.role === 'elite' || e.role === 'heavy') &&
        target.dist > 11 &&
        target.dist < 26 &&
        e.voiceCooldown <= 0
      ) {
        e.voiceCooldown = 14 + Math.random() * 8;
        if (Math.random() < 0.45) {
          const throwOrig = e.position.clone().add(new THREE.Vector3(0, 1.5, 0));
          const throwDir = target.pos.clone().sub(e.position).normalize();
          throwDir.y = 0.22;
          throwDir.normalize();
          ctx.onEnemyGrenade(throwOrig, throwDir);
        }
      }

      // Fire disciplined bursts
      if (e.fireCooldown <= 0) {
        if (e.burstLeft <= 0) {
          e.burstLeft = e.role === 'sniper' ? 1 : e.role === 'heavy' ? 5 : 3;
        }
        e.burstLeft--;
        e.fireCooldown = e.burstLeft > 0 ? 1 / e.fireRate : 0.9 + Math.random() * 0.9;

        const muzzle = new THREE.Vector3();
        e.muzzlePoint.getWorldPosition(muzzle);

        // Distance & cover accuracy falloff so player can duck behind cover!
        const distFactor = Math.max(0.28, 1 - target.dist / (e.engagementRange * 1.15));
        const crouchFactor = target.isPlayer && ctx.playerCrouching ? 0.62 : 1.0;
        const hitChance = e.accuracy * distFactor * crouchFactor * (moving ? 0.6 : 1.0);
        const didHit = Math.random() < hitChance;

        const aimPt = target.pos.clone().add(
          new THREE.Vector3(0, target.isPlayer ? (ctx.playerCrouching ? 0.95 : 1.35) : 1.2, 0)
        );
        if (!didHit) {
          aimPt.x += (Math.random() - 0.5) * 2.4;
          aimPt.y += (Math.random() - 0.5) * 1.4;
          aimPt.z += (Math.random() - 0.5) * 2.4;
        }

        ctx.onShot({
          shooter: e,
          from: muzzle,
          to: aimPt,
          hitPlayer: didHit && target.isPlayer,
          hitEntity: didHit && !target.isPlayer ? target.entity : null,
          hitProp: null,
          damage: e.damage,
          tracerColor: 0xff6b45,
        });
      }
    } else if (e.alerted && ctx.playerAlive) {
      // Alerted but lost LOS: flank / move closer cautiously if within 48m
      const distToPlayer = e.position.distanceTo(ctx.playerPos);
      if (distToPlayer < 48 && distToPlayer > 14 && e.role !== 'sniper') {
        moving = this.moveEntityToward(e, ctx.playerPos, e.speed * 0.72, ctx);
        const d = ctx.playerPos.clone().sub(e.position);
        e.yaw = angleLerp(e.yaw, Math.atan2(d.x, d.z), ctx.dt * 5);
      }
      e.crouching = !moving;
    }

    this.animateSoldier(e, moving, ctx.dt);
  }

  private updateTechnicalTurrets(ctx: AIUpdateContext): void {
    for (const prop of ctx.destructibles) {
      if (prop.destroyed || prop.kind !== 'technical' || !prop.turretHead) continue;

      const gunPos = new THREE.Vector3();
      prop.turretHead.getWorldPosition(gunPos);
      gunPos.y += 0.25;

      // Target player if in LOS within 56m
      let targetPos: THREE.Vector3 | null = null;
      let targetIsPlayer = false;
      let targetEntity: SoldierEntity | null = null;

      if (ctx.playerAlive && gunPos.distanceTo(ctx.playerPos) < 56) {
        const pEye = ctx.playerPos.clone().add(new THREE.Vector3(0, ctx.playerCrouching ? 1.0 : 1.5, 0));
        if (hasLineOfSight(gunPos, pEye, ctx.colliders, false) && !ctx.isSmokeBlocked?.(gunPos, pEye)) {
          targetPos = pEye;
          targetIsPlayer = true;
        }
      }
      if (!targetPos) {
        for (const g of ctx.ghosts) {
          if (!g.alive || g.downed) continue;
          if (gunPos.distanceTo(g.position) < 52) {
            const gEye = g.position.clone().add(new THREE.Vector3(0, 1.35, 0));
            if (hasLineOfSight(gunPos, gEye, ctx.colliders, false) && !ctx.isSmokeBlocked?.(gunPos, gEye)) {
              targetPos = gEye;
              targetEntity = g;
              break;
            }
          }
        }
      }

      if (targetPos) {
        // Rotate turret smoothly toward target
        const worldDiff = targetPos.clone().sub(gunPos);
        const worldYaw = Math.atan2(worldDiff.x, worldDiff.z);
        const localYaw = worldYaw - prop.mesh.rotation.y;
        prop.turretHead.rotation.y = angleLerp(prop.turretHead.rotation.y, localYaw, ctx.dt * 4);

        prop.turretCooldown = (prop.turretCooldown ?? 0) - ctx.dt;
        if (prop.turretCooldown <= 0) {
          prop.turretCooldown = 0.28 + Math.random() * 0.22;
          const hit = Math.random() < (targetIsPlayer && ctx.playerCrouching ? 0.22 : 0.36);
          const aim = targetPos.clone();
          if (!hit) {
            aim.x += (Math.random() - 0.5) * 2.6;
            aim.y += (Math.random() - 0.5) * 1.4;
            aim.z += (Math.random() - 0.5) * 2.6;
          }
          // Fake shooter object for audio/event consistency
          const dummyShooter = ctx.enemies[0];
          if (dummyShooter) {
            ctx.onShot({
              shooter: { ...dummyShooter, position: prop.position, id: prop.id, team: 'enemy' },
              from: gunPos,
              to: aim,
              hitPlayer: hit && targetIsPlayer,
              hitEntity: hit && !targetIsPlayer ? targetEntity : null,
              hitProp: null,
              damage: 14,
              tracerColor: 0xffaa33,
            });
          }
        }
      }
    }
  }

  private findNearestCover(pos: THREE.Vector3, nodes: CoverNode[], maxDist: number): CoverNode | null {
    let best: CoverNode | null = null;
    let bestD = maxDist;
    for (const n of nodes) {
      const d = pos.distanceTo(n.position);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  private moveEntityToward(
    ent: SoldierEntity,
    dest: THREE.Vector3,
    speed: number,
    ctx: AIUpdateContext
  ): boolean {
    const toDest = new THREE.Vector3(dest.x - ent.position.x, 0, dest.z - ent.position.z);
    const dist = toDest.length();
    if (dist < 0.7) return false;
    toDest.divideScalar(dist);

    // Obstacle avoidance probe (straight, +40°, -40°, +80°, -80°)
    const probeOrigin = ent.position.clone().add(new THREE.Vector3(0, 0.9, 0));
    const angles = [0, 0.65, -0.65, 1.3, -1.3];
    let bestDir = toDest.clone();

    for (const ang of angles) {
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const testDir = new THREE.Vector3(toDest.x * c - toDest.z * s, 0, toDest.x * s + toDest.z * c);
      const probeEnd = probeOrigin.clone().addScaledVector(testDir, 2.2);
      if (hasLineOfSight(probeOrigin, probeEnd, ctx.colliders, false)) {
        bestDir = testDir;
        break;
      }
    }

    // Mild separation from other soldiers
    const sep = new THREE.Vector3();
    const all = [...ctx.ghosts, ...ctx.enemies];
    for (const other of all) {
      if (other.id === ent.id || !other.alive) continue;
      const diff = ent.position.clone().sub(other.position);
      diff.y = 0;
      const d = diff.length();
      if (d > 0.01 && d < 1.35) {
        sep.addScaledVector(diff.divideScalar(d), (1.35 - d) * 1.4);
      }
    }

    const move = bestDir.multiplyScalar(speed).add(sep);
    ent.position.addScaledVector(move, ctx.dt);
    ent.position.y = 0;
    resolveCircleColliders(ent.position, 0.48, 1.8, ctx.colliders, ctx.bounds);
    return true;
  }

  private animateSoldier(s: SoldierEntity, moving: boolean, dt: number): void {
    s.mesh.position.x = s.position.x;
    s.mesh.position.z = s.position.z;
    const targetY = s.crouching ? -0.34 : 0;
    s.mesh.position.y += (targetY - s.mesh.position.y) * Math.min(1, dt * 10);
    s.mesh.rotation.y = s.yaw;

    if (moving) {
      s.walkPhase += dt * 10;
      const swing = Math.sin(s.walkPhase) * 0.55;
      s.leftLeg.rotation.x = swing;
      s.rightLeg.rotation.x = -swing;
    } else {
      s.leftLeg.rotation.x *= 0.85;
      s.rightLeg.rotation.x *= 0.85;
    }

    // Hit flash recovery
    if (s.hitFlashTimer > 0) {
      s.hitFlashTimer -= dt;
      s.mesh.scale.setScalar(1 + s.hitFlashTimer * 0.35);
    } else {
      s.mesh.scale.setScalar(1);
    }
  }

  public updatePvpBots(params: {
    dt: number;
    bots: (SoldierEntity & { mpTeam: MultiplayerTeam; respawnTimer: number })[];
    mode: MultiplayerMode;
    localTeam: MultiplayerTeam;
    playerPos: THREE.Vector3;
    playerAlive: boolean;
    playerCrouching: boolean;
    remotePlayers: RemotePlayerEntity[];
    colliders: BoxCollider[];
    coverNodes: CoverNode[];
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
    uavActive: boolean;
    isSmokeBlocked?: (from: THREE.Vector3, to: THREE.Vector3) => boolean;
    onBotRespawn: (bot: SoldierEntity & { mpTeam: MultiplayerTeam; respawnTimer: number }) => void;
    onShot: (ev: AIShotEvent) => void;
  }): void {
    const { dt, bots, mode } = params;
    const dummyCtx: AIUpdateContext = {
      dt,
      playerPos: params.playerPos,
      playerYaw: 0,
      playerCrouching: params.playerCrouching,
      playerAlive: params.playerAlive,
      ghosts: bots,
      enemies: [],
      destructibles: [],
      colliders: params.colliders,
      coverNodes: params.coverNodes,
      bounds: params.bounds,
      uavActive: params.uavActive,
      onShot: params.onShot,
      onRadio: () => {},
    };

    for (const bot of bots) {
      if (!bot.alive) {
        bot.respawnTimer -= dt;
        if (bot.respawnTimer <= 0) {
          params.onBotRespawn(bot);
        }
        continue;
      }

      bot.fireCooldown = Math.max(0, bot.fireCooldown - dt);
      const isFriendlyToLocal = mode === 'tdm' && bot.mpTeam === params.localTeam;
      if (isFriendlyToLocal || params.uavActive) {
        bot.spotted = true;
        bot.spottedTimer = 1.5;
      } else {
        bot.spottedTimer = Math.max(0, bot.spottedTimer - dt);
        if (bot.spottedTimer <= 0) bot.spotted = false;
      }

      const eye = bot.position.clone().add(new THREE.Vector3(0, 1.45, 0));
      let bestTargetPos: THREE.Vector3 | null = null;
      let bestTargetPlayer = false;
      let bestTargetBot: SoldierEntity | null = null;
      let bestTargetRemote: RemotePlayerEntity | null = null;
      let bestDist = 62;

      // Check local player
      if (params.playerAlive && (mode === 'ffa' || bot.mpTeam !== params.localTeam)) {
        const d = bot.position.distanceTo(params.playerPos);
        if (d < bestDist) {
          const pEye = params.playerPos.clone().add(new THREE.Vector3(0, params.playerCrouching ? 1.0 : 1.5, 0));
          if (hasLineOfSight(eye, pEye, params.colliders, false) && !params.isSmokeBlocked?.(eye, pEye)) {
            bestDist = d;
            bestTargetPos = params.playerPos;
            bestTargetPlayer = true;
          }
        }
      }

      // Check remote human players
      for (const rp of params.remotePlayers) {
        if (!rp.alive) continue;
        if (mode === 'tdm' && rp.team === bot.mpTeam) continue;
        const d = bot.position.distanceTo(rp.position);
        if (d < bestDist) {
          const rEye = rp.position.clone().add(new THREE.Vector3(0, rp.crouching ? 1.05 : 1.5, 0));
          if (hasLineOfSight(eye, rEye, params.colliders, false) && !params.isSmokeBlocked?.(eye, rEye)) {
            bestDist = d;
            bestTargetPos = rp.position;
            bestTargetPlayer = false;
            bestTargetBot = null;
            bestTargetRemote = rp;
          }
        }
      }

      // Check other bots
      for (const other of bots) {
        if (other.id === bot.id || !other.alive) continue;
        if (mode === 'tdm' && other.mpTeam === bot.mpTeam) continue;
        const d = bot.position.distanceTo(other.position);
        if (d < bestDist) {
          const oEye = other.position.clone().add(new THREE.Vector3(0, 1.4, 0));
          if (hasLineOfSight(eye, oEye, params.colliders, false) && !params.isSmokeBlocked?.(eye, oEye)) {
            bestDist = d;
            bestTargetPos = other.position;
            bestTargetPlayer = false;
            bestTargetRemote = null;
            bestTargetBot = other;
          }
        }
      }

      let moving = false;
      if (bestTargetPos) {
        const look = bestTargetPos.clone().sub(bot.position);
        bot.yaw = angleLerp(bot.yaw, Math.atan2(look.x, look.z), dt * 8);
        if (bestDist > 22) {
          moving = this.moveEntityToward(bot, bestTargetPos, bot.speed, dummyCtx);
        }
        bot.crouching = !moving && bestDist > 14;
        if (bot.fireCooldown <= 0) {
          bot.fireCooldown = 0.24 + Math.random() * 0.35;
          const muzzle = new THREE.Vector3();
          bot.muzzlePoint.getWorldPosition(muzzle);
          const hit = Math.random() < (bestTargetPlayer ? 0.36 : 0.5);
          const aim = bestTargetPos.clone().add(new THREE.Vector3(0, 1.25, 0));
          if (!hit) {
            aim.x += (Math.random() - 0.5) * 2.2;
            aim.y += (Math.random() - 0.5) * 1.2;
            aim.z += (Math.random() - 0.5) * 2.2;
          }
          params.onShot({
            shooter: bot,
            from: muzzle,
            to: aim,
            hitPlayer: hit && bestTargetPlayer,
            hitEntity: hit ? bestTargetBot : null,
            hitRemotePlayer: hit ? bestTargetRemote : null,
            hitProp: null,
            damage: 14,
            tracerColor: bot.mpTeam === 'ghost' ? 0x72e2ff : 0xff6b45,
          });
        }
      } else {
        // Roam toward center / random tactical waypoints
        if (!bot.targetPos || bot.position.distanceTo(bot.targetPos) < 2.2) {
          bot.targetPos = new THREE.Vector3(
            (Math.random() - 0.5) * (params.bounds.maxX - params.bounds.minX) * 0.55,
            0,
            (Math.random() - 0.5) * (params.bounds.maxZ - params.bounds.minZ) * 0.55
          );
        }
        moving = this.moveEntityToward(bot, bot.targetPos, bot.speed * 0.85, dummyCtx);
        const d = bot.targetPos.clone().sub(bot.position);
        bot.yaw = angleLerp(bot.yaw, Math.atan2(d.x, d.z), dt * 5);
        bot.crouching = false;
      }

      this.animateSoldier(bot, moving, dt);
    }
  }
}
