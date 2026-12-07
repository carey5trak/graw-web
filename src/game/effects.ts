import * as THREE from 'three';
import { BoxCollider, SmokeCloud } from './types';
import { raycastColliders } from './world';

interface Tracer {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  gravity: number;
  life: number;
  maxLife: number;
  grow: number;
  spin?: THREE.Vector3;
}

interface WorldMuzzleFlash {
  mesh: THREE.Mesh;
  light: THREE.PointLight;
  life: number;
}

interface ExplosionFlash {
  mesh: THREE.Mesh;
  ring: THREE.Mesh;
  light: THREE.PointLight;
  life: number;
  maxLife: number;
  maxRadius: number;
}

export interface ActiveGrenade {
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  fuse: number;
  isEnemy: boolean;
  kind: 'frag' | 'smoke';
}

interface ActiveSmokeEmitter {
  cloud: SmokeCloud;
  puffs: { mesh: THREE.Mesh; offset: THREE.Vector3; baseScale: number }[];
}

interface BurningWreck {
  position: THREE.Vector3;
  timer: number;
  life: number;
}

interface ActiveArtillery {
  target: THREE.Vector3;
  markerGroup: THREE.Group;
  timer: number;
  shellsRemaining: number;
  nextShellIn: number;
  whistlePlayed: boolean;
}

export class EffectsManager {
  private scene: THREE.Scene;
  private tracers: Tracer[] = [];
  private particles: Particle[] = [];
  private worldFlashes: WorldMuzzleFlash[] = [];
  private explosions: ExplosionFlash[] = [];
  private decals: THREE.Mesh[] = [];
  public grenades: ActiveGrenade[] = [];
  private smokeEmitters: ActiveSmokeEmitter[] = [];
  private wrecks: BurningWreck[] = [];
  private artilleries: ActiveArtillery[] = [];
  private orderMarker: THREE.Group;
  private orderMarkerTimer = 0;
  public highQuality = true;

  // Shared geometries & materials for smooth 60 FPS
  private particleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  private shellGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.045, 5);
  private shellMat = new THREE.MeshStandardMaterial({ color: 0xd9af4c, metalness: 0.85, roughness: 0.25 });
  private decalGeo = new THREE.PlaneGeometry(0.16, 0.16);
  private decalMat = new THREE.MeshBasicMaterial({
    color: 0x151311,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  private smokeGeo = new THREE.DodecahedronGeometry(0.55, 1);
  private sphereGeo = new THREE.SphereGeometry(1, 10, 10);
  private ringGeo = new THREE.RingGeometry(0.7, 1.0, 20);
  private flashGeo = new THREE.OctahedronGeometry(0.18, 0);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.orderMarker = this.createOrderMarker();
    this.orderMarker.visible = false;
    this.scene.add(this.orderMarker);
  }

  public getActiveSmokeClouds(): SmokeCloud[] {
    return this.smokeEmitters.map((s) => s.cloud);
  }

  public isSegmentBlockedBySmoke(from: THREE.Vector3, to: THREE.Vector3): boolean {
    if (this.smokeEmitters.length === 0) return false;
    const ab = to.clone().sub(from);
    const abLenSq = ab.lengthSq();
    if (abLenSq < 0.01) return false;
    for (const em of this.smokeEmitters) {
      const c = em.cloud.position;
      const t = Math.max(0, Math.min(1, c.clone().sub(from).dot(ab) / abLenSq));
      const closest = from.clone().addScaledVector(ab, t);
      const dx = closest.x - c.x;
      const dz = closest.z - c.z;
      const dy = closest.y - (c.y + 1.8);
      if (dx * dx + dz * dz < em.cloud.radius * em.cloud.radius && Math.abs(dy) < 3.4) {
        return true;
      }
    }
    return false;
  }

  private createOrderMarker(): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0x57d6ff,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.65, 0.9, 20), mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.25, 2.2, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x57d6ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    );
    beam.position.y = 1.1;
    const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), mat);
    diamond.position.y = 2.4;
    diamond.name = 'ord_diamond';
    g.add(ring, beam, diamond);
    return g;
  }

  public showOrderMarker(pos: THREE.Vector3, isAttack: boolean): void {
    this.orderMarker.position.set(pos.x, 0, pos.z);
    this.orderMarker.visible = true;
    this.orderMarkerTimer = 5.5;
    const col = isAttack ? 0xff5252 : 0x57d6ff;
    this.orderMarker.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial) {
        obj.material.color.setHex(col);
      }
    });
  }

  public spawnTracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xffdf7a, thickness = 0.024): void {
    const diff = to.clone().sub(from);
    const len = diff.length();
    if (len < 0.2) return;
    const geo = new THREE.CylinderGeometry(thickness, thickness, len, 4);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(from).addScaledVector(diff, 0.5);
    mesh.lookAt(to);
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: 0.085, maxLife: 0.085 });
  }

  public spawnWorldMuzzleFlash(pos: THREE.Vector3, color = 0xffc65c): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
    const mesh = new THREE.Mesh(this.flashGeo, mat);
    mesh.position.copy(pos);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    const light = new THREE.PointLight(color, this.highQuality ? 10 : 0, 10, 1.5);
    light.position.copy(pos);
    this.scene.add(mesh, light);
    this.worldFlashes.push({ mesh, light, life: 0.055 });
  }

  public spawnShellCasing(origin: THREE.Vector3, rightDir: THREE.Vector3, upDir: THREE.Vector3): void {
    if (!this.highQuality) return;
    const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    mesh.position.copy(origin);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this.scene.add(mesh);

    const vel = rightDir
      .clone()
      .multiplyScalar(1.9 + Math.random() * 1.1)
      .addScaledVector(upDir, 1.2 + Math.random() * 0.8);
    this.particles.push({
      mesh,
      vel,
      gravity: 12.5,
      life: 0.95,
      maxLife: 0.95,
      grow: 0,
      spin: new THREE.Vector3(14, 18, 12),
    });
  }

  public spawnImpactDecal(point: THREE.Vector3, normal: THREE.Vector3): void {
    const mesh = new THREE.Mesh(this.decalGeo, this.decalMat);
    mesh.position.copy(point).addScaledVector(normal, 0.015);
    mesh.lookAt(point.clone().add(normal));
    mesh.rotation.z = Math.random() * Math.PI * 2;
    this.scene.add(mesh);
    this.decals.push(mesh);
    const maxDecals = this.highQuality ? 60 : 25;
    while (this.decals.length > maxDecals) {
      const old = this.decals.shift();
      if (old) this.scene.remove(old);
    }
  }

  public spawnImpact(point: THREE.Vector3, normal: THREE.Vector3, kind: 'dust' | 'spark' | 'blood'): void {
    const count = this.highQuality ? (kind === 'blood' ? 7 : 6) : 3;
    const color = kind === 'blood' ? 0x991818 : kind === 'spark' ? 0xffcc55 : 0xc9b492;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });

    if (kind === 'dust' || kind === 'spark') {
      this.spawnImpactDecal(point, normal);
    }

    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.particleGeo, mat.clone());
      m.position.copy(point).addScaledVector(normal, 0.05);
      const scale = kind === 'spark' ? 0.55 : 0.9 + Math.random() * 0.7;
      m.scale.setScalar(scale);
      const vel = normal
        .clone()
        .multiplyScalar(2.2 + Math.random() * 3.5)
        .add(new THREE.Vector3((Math.random() - 0.5) * 3.2, Math.random() * 2.5, (Math.random() - 0.5) * 3.2));
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel,
        gravity: kind === 'dust' ? 3.5 : 9.8,
        life: kind === 'spark' ? 0.25 : 0.45,
        maxLife: kind === 'spark' ? 0.25 : 0.45,
        grow: kind === 'dust' ? 2.6 : 0,
      });
    }
  }

  public spawnBurningWreck(pos: THREE.Vector3): void {
    this.wrecks.push({ position: pos.clone(), timer: 0, life: 36 });
  }

  public spawnSmokeCloud(center: THREE.Vector3): void {
    const puffs: { mesh: THREE.Mesh; offset: THREE.Vector3; baseScale: number }[] = [];
    const puffCount = this.highQuality ? 14 : 9;
    for (let i = 0; i < puffCount; i++) {
      const ang = (i / puffCount) * Math.PI * 2 + Math.random() * 0.5;
      const dist = i === 0 ? 0 : 1.0 + Math.random() * 3.4;
      const yOff = 1.0 + Math.random() * 2.4;
      const offset = new THREE.Vector3(Math.cos(ang) * dist, yOff, Math.sin(ang) * dist);
      const shade = 0xb9c0c6 - Math.floor(Math.random() * 0x161616);
      const mat = new THREE.MeshStandardMaterial({
        color: shade,
        roughness: 1.0,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this.smokeGeo, mat);
      m.position.copy(center).add(offset);
      const baseScale = 2.1 + Math.random() * 1.45;
      m.scale.setScalar(0.3);
      this.scene.add(m);
      puffs.push({ mesh: m, offset, baseScale });
    }
    this.smokeEmitters.push({
      cloud: { position: center.clone(), radius: 5.8, life: 14, maxLife: 14 },
      puffs,
    });
  }

  public spawnExplosion(center: THREE.Vector3, radius: number): void {
    const fireMat = new THREE.MeshBasicMaterial({ color: 0xff8822, transparent: true, opacity: 0.92 });
    const fire = new THREE.Mesh(this.sphereGeo, fireMat);
    fire.position.copy(center);
    fire.scale.setScalar(0.5);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffcc66,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(center.x, Math.max(0.15, center.y * 0.2), center.z);

    const light = new THREE.PointLight(0xff7722, 35, radius * 4, 1.5);
    light.position.copy(center).add(new THREE.Vector3(0, 1.4, 0));

    this.scene.add(fire, ring, light);
    this.explosions.push({
      mesh: fire,
      ring,
      light,
      life: 0.55,
      maxLife: 0.55,
      maxRadius: Math.max(2.4, radius * 0.65),
    });

    const pCount = this.highQuality ? 16 : 9;
    for (let i = 0; i < pCount; i++) {
      const isSmoke = i < Math.floor(pCount * 0.62);
      const mat = new THREE.MeshBasicMaterial({
        color: isSmoke ? 0x262320 : 0xffaa33,
        transparent: true,
        opacity: isSmoke ? 0.72 : 0.95,
      });
      const m = new THREE.Mesh(isSmoke ? this.smokeGeo : this.particleGeo, mat);
      m.position.copy(center).add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.3, (Math.random() - 0.5) * 1.4));
      m.scale.setScalar(isSmoke ? 0.8 + Math.random() * 1.1 : 1.1);
      const speed = isSmoke ? 3 + Math.random() * 4 : 7 + Math.random() * 9;
      const ang = Math.random() * Math.PI * 2;
      const vel = new THREE.Vector3(
        Math.cos(ang) * speed,
        isSmoke ? 3.5 + Math.random() * 4.5 : 4 + Math.random() * 7,
        Math.sin(ang) * speed
      );
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel,
        gravity: isSmoke ? -0.9 : 13.5,
        life: isSmoke ? 1.5 + Math.random() * 0.7 : 0.75 + Math.random() * 0.4,
        maxLife: isSmoke ? 2.0 : 1.0,
        grow: isSmoke ? 1.9 : 0,
      });
    }
  }

  public throwGrenade(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    isEnemy = false,
    kind: 'frag' | 'smoke' = 'frag'
  ): void {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      kind === 'smoke' ? new THREE.CylinderGeometry(0.075, 0.075, 0.22, 8) : new THREE.SphereGeometry(0.11, 8, 8),
      new THREE.MeshStandardMaterial({
        color: kind === 'smoke' ? 0x5c6970 : 0x3b4a33,
        roughness: 0.6,
        metalness: 0.4,
      })
    );
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 6, 6),
      new THREE.MeshBasicMaterial({ color: kind === 'smoke' ? 0x57d6ff : 0xff3333 })
    );
    led.position.y = 0.12;
    g.add(body, led);
    g.position.copy(origin);
    this.scene.add(g);

    const velocity = dir.clone().multiplyScalar(isEnemy ? 15.5 : 18.5);
    velocity.y += 4.8;

    this.grenades.push({
      mesh: g,
      position: origin.clone(),
      velocity,
      fuse: kind === 'smoke' ? 1.5 : isEnemy ? 2.6 : 2.3,
      isEnemy,
      kind,
    });
  }

  public callArtillery(target: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.set(target.x, 0.08, target.z);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 4.8, 28),
      new THREE.MeshBasicMaterial({ color: 0xff4433, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    const laser = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 60, 6),
      new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.55 })
    );
    laser.position.y = 30;
    g.add(ring, laser);
    this.scene.add(g);

    this.artilleries.push({
      target: target.clone(),
      markerGroup: g,
      timer: 2.2,
      shellsRemaining: 4,
      nextShellIn: 0,
      whistlePlayed: false,
    });
  }

  public update(
    dt: number,
    colliders: BoxCollider[],
    onExplode: (pos: THREE.Vector3, radius: number, damage: number, massive: boolean) => void,
    onArtilleryWhistle: () => void,
    onSmokePop?: (pos: THREE.Vector3) => void,
    onGrenadeBounce?: (pos: THREE.Vector3) => void
  ): void {
    if (this.orderMarker.visible) {
      this.orderMarkerTimer -= dt;
      const diamond = this.orderMarker.getObjectByName('ord_diamond');
      if (diamond) {
        diamond.rotation.y += dt * 3;
        diamond.position.y = 2.3 + Math.sin(performance.now() * 0.006) * 0.25;
      }
      if (this.orderMarkerTimer <= 0) {
        this.orderMarker.visible = false;
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (t.mesh.material as THREE.MeshBasicMaterial).opacity = (t.life / t.maxLife) * 0.85;
      }
    }

    for (let i = this.worldFlashes.length - 1; i >= 0; i--) {
      const f = this.worldFlashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.scene.remove(f.mesh, f.light);
        (f.mesh.material as THREE.Material).dispose();
        this.worldFlashes.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        if (p.mesh.material !== this.shellMat) {
          (p.mesh.material as THREE.Material).dispose();
        }
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        if (p.spin) {
          p.mesh.rotation.x += p.spin.x * dt;
          p.mesh.rotation.y += p.spin.y * dt;
          p.mesh.rotation.z += p.spin.z * dt;
        }
        if (p.mesh.position.y < 0.06) {
          p.mesh.position.y = 0.06;
          p.vel.y *= -0.35;
          p.vel.x *= 0.6;
          p.vel.z *= 0.6;
          if (p.spin) p.spin.multiplyScalar(0.5);
        }
        if (p.grow > 0) {
          p.mesh.scale.addScalar(p.grow * dt);
        }
        if (p.mesh.material !== this.shellMat && p.mesh.material instanceof THREE.MeshBasicMaterial) {
          p.mesh.material.opacity = Math.max(0, (p.life / p.maxLife) * 0.85);
        }
      }
    }

    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const e = this.explosions[i];
      e.life -= dt;
      const prog = 1 - Math.max(0, e.life / e.maxLife);
      if (e.life <= 0) {
        this.scene.remove(e.mesh, e.ring, e.light);
        (e.mesh.material as THREE.Material).dispose();
        (e.ring.material as THREE.Material).dispose();
        this.explosions.splice(i, 1);
      } else {
        e.mesh.scale.setScalar(0.5 + prog * e.maxRadius);
        (e.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.9;
        e.ring.scale.setScalar(0.8 + prog * e.maxRadius * 2.2);
        (e.ring.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.8;
        e.light.intensity = (1 - prog) * 35;
      }
    }

    // Active smoke clouds (grow in first 1.5s, linger, fade out in last 2.5s)
    for (let i = this.smokeEmitters.length - 1; i >= 0; i--) {
      const em = this.smokeEmitters[i];
      em.cloud.life -= dt;
      if (em.cloud.life <= 0) {
        for (const p of em.puffs) {
          this.scene.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
        }
        this.smokeEmitters.splice(i, 1);
        continue;
      }
      const elapsed = em.cloud.maxLife - em.cloud.life;
      const growIn = Math.min(1, elapsed / 1.4);
      const fadeOut = Math.min(1, em.cloud.life / 2.6);
      for (const p of em.puffs) {
        p.mesh.scale.setScalar(p.baseScale * (0.25 + 0.75 * growIn));
        p.mesh.rotation.y += dt * 0.25;
        (p.mesh.material as THREE.MeshStandardMaterial).opacity = 0.76 * growIn * fadeOut;
      }
    }

    // Burning wrecks emitting continuous smoke & orange embers
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      w.life -= dt;
      w.timer -= dt;
      if (w.life <= 0) {
        this.wrecks.splice(i, 1);
        continue;
      }
      if (w.timer <= 0) {
        w.timer = this.highQuality ? 0.26 : 0.45;
        const isEmber = Math.random() < 0.28;
        const mat = new THREE.MeshBasicMaterial({
          color: isEmber ? 0xff7b22 : 0x24211f,
          transparent: true,
          opacity: isEmber ? 0.9 : 0.55,
        });
        const m = new THREE.Mesh(isEmber ? this.particleGeo : this.smokeGeo, mat);
        m.position.copy(w.position).add(new THREE.Vector3((Math.random() - 0.5) * 1.1, 0.4, (Math.random() - 0.5) * 1.1));
        m.scale.setScalar(isEmber ? 0.65 : 0.75);
        this.scene.add(m);
        this.particles.push({
          mesh: m,
          vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, isEmber ? 4.2 : 2.6, (Math.random() - 0.5) * 1.2),
          gravity: isEmber ? 0.5 : -0.45,
          life: isEmber ? 0.9 : 2.2,
          maxLife: isEmber ? 0.9 : 2.2,
          grow: isEmber ? 0 : 1.1,
        });
      }
    }

    // Active grenades (frag & smoke)
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      g.velocity.y -= 18 * dt;
      const step = g.velocity.clone().multiplyScalar(dt);
      const stepLen = step.length();
      if (stepLen > 0.001) {
        const hit = raycastColliders(g.position, step.clone().divideScalar(stepLen), stepLen + 0.14, colliders);
        if (hit) {
          g.position.copy(hit.point).addScaledVector(hit.normal, 0.14);
          const vn = g.velocity.dot(hit.normal);
          if (Math.abs(vn) > 2.2) onGrenadeBounce?.(g.position);
          g.velocity.addScaledVector(hit.normal, -1.55 * vn);
          g.velocity.multiplyScalar(0.65);
        } else {
          g.position.add(step);
        }
      }
      if (g.position.y < 0.12) {
        g.position.y = 0.12;
        if (Math.abs(g.velocity.y) > 2.4) onGrenadeBounce?.(g.position);
        g.velocity.y = Math.abs(g.velocity.y) * 0.42;
        g.velocity.x *= 0.72;
        g.velocity.z *= 0.72;
      }
      g.mesh.position.copy(g.position);
      g.mesh.rotation.x += dt * 7;

      if (g.fuse <= 0) {
        this.scene.remove(g.mesh);
        if (g.kind === 'smoke') {
          this.spawnSmokeCloud(g.position);
          onSmokePop?.(g.position);
        } else {
          this.spawnExplosion(g.position, 8.5);
          onExplode(g.position, 8.5, 195, false);
        }
        this.grenades.splice(i, 1);
      }
    }

    for (let i = this.artilleries.length - 1; i >= 0; i--) {
      const a = this.artilleries[i];
      a.markerGroup.rotation.y += dt * 2.5;
      if (a.timer > 0) {
        a.timer -= dt;
        if (!a.whistlePlayed && a.timer < 1.1) {
          a.whistlePlayed = true;
          onArtilleryWhistle();
        }
      } else {
        a.nextShellIn -= dt;
        if (a.nextShellIn <= 0 && a.shellsRemaining > 0) {
          a.shellsRemaining--;
          a.nextShellIn = 0.42;
          const impact = a.target.clone().add(
            new THREE.Vector3((Math.random() - 0.5) * 9, 0.3, (Math.random() - 0.5) * 9)
          );
          this.spawnExplosion(impact, 13.5);
          onExplode(impact, 13.5, 320, true);
        }
        if (a.shellsRemaining <= 0) {
          this.scene.remove(a.markerGroup);
          this.artilleries.splice(i, 1);
        }
      }
    }
  }
}
