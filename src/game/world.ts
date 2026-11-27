import * as THREE from 'three';
import { getTextureLibrary, TextureLibrary } from './textures';
import { BoxCollider, BuildingDef, CoverNode, DestructibleProp, MissionDef, PropDef } from './types';

export interface BuiltWorld {
  group: THREE.Group;
  colliders: BoxCollider[];
  destructibles: DestructibleProp[];
  coverNodes: CoverNode[];
  ambientLight: THREE.HemisphereLight;
  sunLight: THREE.DirectionalLight;
  dustPoints: THREE.Points;
  helicopter: THREE.Group;
  helipadBeacon?: THREE.Mesh;
  baseSunIntensity: number;
  baseAmbientIntensity: number;
}

export class WorldBuilder {
  private tex: TextureLibrary;

  constructor() {
    this.tex = getTextureLibrary();
  }

  public build(mission: MissionDef): BuiltWorld {
    const group = new THREE.Group();
    const colliders: BoxCollider[] = [];
    const destructibles: DestructibleProp[] = [];
    const coverNodes: CoverNode[] = [];
    const isNight = mission.timeOfDay === 'night';

    // Sky dome gradient
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 128;
    const sctx = skyCanvas.getContext('2d')!;
    const grad = sctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#' + mission.skyTopHex.toString(16).padStart(6, '0'));
    grad.addColorStop(0.62, '#' + mission.skyBottomHex.toString(16).padStart(6, '0'));
    grad.addColorStop(1, '#' + mission.fogHex.toString(16).padStart(6, '0'));
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 4, 128);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(260, 20, 14),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    group.add(skyDome);

    // Distant Mexico City skyline silhouette outside map bounds
    const skylineMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x0d1522 : 0x7b6a58,
      roughness: 0.95,
    });
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2;
      const dist = 105 + (i % 4) * 16;
      const bw = 14 + (i % 5) * 6;
      const bh = 22 + ((i * 19) % 44);
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw), skylineMat);
      m.position.set(Math.cos(ang) * dist, bh / 2 - 2, Math.sin(ang) * dist);
      group.add(m);
    }

    // Lighting
    const baseAmbientIntensity = isNight ? 0.55 : 0.95;
    const ambientLight = new THREE.HemisphereLight(
      mission.ambientHex,
      isNight ? 0x0b1018 : 0x614933,
      baseAmbientIntensity
    );
    group.add(ambientLight);

    const sunLight = new THREE.DirectionalLight(mission.sunHex, mission.sunIntensity);
    sunLight.position.set(mission.sunDir[0], mission.sunDir[1], mission.sunDir[2]);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 210;
    const sc = 76;
    sunLight.shadow.camera.left = -sc;
    sunLight.shadow.camera.right = sc;
    sunLight.shadow.camera.top = sc;
    sunLight.shadow.camera.bottom = -sc;
    sunLight.shadow.bias = -0.0005;
    group.add(sunLight);

    // Ground plane
    const groundTex =
      mission.id === 'op03_shanty' ? this.tex.dirtGround : this.tex.plazaTile;
    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.92,
      color: isNight ? 0x5d6673 : 0xffffff,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    group.add(ground);

    // Roads
    for (const r of mission.roads) {
      const roadTex = this.tex.asphalt.clone();
      roadTex.needsUpdate = true;
      roadTex.wrapS = THREE.RepeatWrapping;
      roadTex.wrapT = THREE.RepeatWrapping;
      roadTex.repeat.set(Math.max(1, Math.round(r.w / 14)), Math.max(1, Math.round(r.d / 14)));
      const road = new THREE.Mesh(
        new THREE.PlaneGeometry(r.w, r.d),
        new THREE.MeshStandardMaterial({
          map: roadTex,
          roughness: 0.88,
          color: isNight ? 0x6c7582 : 0xffffff,
        })
      );
      road.rotation.x = -Math.PI / 2;
      road.position.set(r.x, 0.03, r.z);
      road.receiveShadow = true;
      group.add(road);
    }

    // Perimeter low boundary walls so players see clear sector limits
    this.addBoundaryWalls(mission, group, colliders);

    // Buildings
    mission.buildings.forEach((b, idx) => {
      this.buildBuilding(b, idx, isNight, group, colliders, coverNodes);
    });

    // Props & Destructibles
    let helipadBeacon: THREE.Mesh | undefined;
    mission.props.forEach((p, idx) => {
      const beacon = this.buildProp(p, idx, isNight, group, colliders, destructibles, coverNodes);
      if (beacon) helipadBeacon = beacon;
    });

    // Atmospheric drifting Mexico City dust / night mist particles
    const dustCount = 260;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 120;
      dustPos[i * 3 + 1] = 0.5 + Math.random() * 14;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: isNight ? 0x6ea0cc : 0xe9c893,
        size: isNight ? 0.18 : 0.24,
        transparent: true,
        opacity: isNight ? 0.28 : 0.38,
      })
    );
    group.add(dustPoints);

    // Overhead Black Hawk / Apache support helicopter circling high above Mexico City!
    const helicopter = this.buildHelicopter();
    helicopter.position.set(28, 34, -20);
    group.add(helicopter);

    return {
      group,
      colliders,
      destructibles,
      coverNodes,
      ambientLight,
      sunLight,
      dustPoints,
      helicopter,
      helipadBeacon,
      baseSunIntensity: mission.sunIntensity,
      baseAmbientIntensity,
    };
  }

  private addBoundaryWalls(mission: MissionDef, group: THREE.Group, colliders: BoxCollider[]) {
    const { minX, maxX, minZ, maxZ } = mission.bounds;
    const mat = new THREE.MeshStandardMaterial({
      map: this.tex.concreteBarrier,
      roughness: 0.9,
      color: mission.timeOfDay === 'night' ? 0x555e6a : 0xc0b6a6,
    });
    const h = 3.2;
    const t = 1.4;
    const walls: [number, number, number, number][] = [
      [(minX + maxX) / 2, minZ - t / 2, maxX - minX + t * 2, t],
      [(minX + maxX) / 2, maxZ + t / 2, maxX - minX + t * 2, t],
      [minX - t / 2, (minZ + maxZ) / 2, t, maxZ - minZ],
      [maxX + t / 2, (minZ + maxZ) / 2, t, maxZ - minZ],
    ];
    walls.forEach(([x, z, w, d], i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, h / 2, z);
      m.receiveShadow = true;
      group.add(m);
      colliders.push({
        id: `bound_${i}`,
        minX: x - w / 2,
        maxX: x + w / 2,
        minY: 0,
        maxY: h + 8,
        minZ: z - d / 2,
        maxZ: z + d / 2,
        blocksSight: true,
      });
    });
  }

  private buildBuilding(
    b: BuildingDef,
    idx: number,
    isNight: boolean,
    group: THREE.Group,
    colliders: BoxCollider[],
    coverNodes: CoverNode[]
  ) {
    const facadeTex = isNight
      ? this.tex.nightBuilding
      : b.style === 'ochre'
      ? this.tex.ochreFacade
      : b.style === 'terracotta'
      ? this.tex.terracottaFacade
      : b.style === 'colonial'
      ? this.tex.colonialFacade
      : b.style === 'shanty'
      ? this.tex.shantyFacade
      : b.style === 'industrial'
      ? this.tex.industrialFacade
      : this.tex.concreteFacade;

    const sideTex = facadeTex.clone();
    sideTex.needsUpdate = true;
    sideTex.repeat.set(Math.max(1, Math.round(b.w / 10)), Math.max(1, Math.round(b.h / 10)));

    const matSide = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.88 });
    const matRoof = new THREE.MeshStandardMaterial({
      color: isNight ? 0x1e242c : 0x766c61,
      roughness: 0.94,
    });
    const matTrim = new THREE.MeshStandardMaterial({
      color: isNight ? 0x2c3440 : 0x8f7a62,
      roughness: 0.85,
    });

    const yBase = b.yBase ?? 0;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), [
      matSide,
      matSide,
      matRoof,
      matRoof,
      matSide,
      matSide,
    ]);
    mesh.position.set(b.x, yBase + b.h / 2, b.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Roof parapet trim
    if (b.hasRoofParapet) {
      const lip = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.5, 0.7, b.d + 0.5), matTrim);
      lip.position.set(b.x, yBase + b.h + 0.3, b.z);
      group.add(lip);
      // Rooftop AC unit / water tank for silhouette detail
      const ac = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.5, 2.0), matRoof);
      ac.position.set(b.x + b.w * 0.2, yBase + b.h + 0.9, b.z - b.d * 0.15);
      group.add(ac);
    }

    // Colonial pillars along street-facing side
    if (b.hasArches) {
      const cols = Math.max(2, Math.floor(b.d / 5));
      const faceX = b.x < 0 ? b.x + b.w / 2 + 0.35 : b.x > 0 ? b.x - b.w / 2 - 0.35 : b.x;
      if (b.x !== 0) {
        for (let c = 0; c <= cols; c++) {
          const cz = b.z - b.d / 2 + 1 + (c / cols) * (b.d - 2);
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.7, 4.4, 0.7), matTrim);
          col.position.set(faceX, yBase + 2.2, cz);
          col.castShadow = true;
          group.add(col);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, b.d), matTrim);
        beam.position.set(faceX, yBase + 4.4, b.z);
        group.add(beam);
      }
    }

    // Market awning
    if (b.hasAwning) {
      const awningMat = new THREE.MeshStandardMaterial({
        color: idx % 2 === 0 ? 0xa8382c : 0x2c6e7a,
        roughness: 0.9,
      });
      const sideSign = b.x < 0 ? 1 : -1;
      const awning = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, Math.min(b.d - 2, 10)), awningMat);
      awning.position.set(b.x + sideSign * (b.w / 2 + 0.9), yBase + 3.2, b.z);
      awning.rotation.z = -sideSign * 0.28;
      awning.castShadow = true;
      group.add(awning);
    }

    // Balcony
    if (b.hasBalcony && b.h >= 10) {
      const sideSign = b.x < 0 ? 1 : -1;
      const balc = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, Math.min(b.d * 0.6, 8)), matTrim);
      balc.position.set(b.x + sideSign * (b.w / 2 + 0.65), yBase + 6.5, b.z);
      balc.castShadow = true;
      group.add(balc);
    }

    colliders.push({
      id: `bldg_${idx}`,
      minX: b.x - b.w / 2,
      maxX: b.x + b.w / 2,
      minY: yBase,
      maxY: yBase + b.h,
      minZ: b.z - b.d / 2,
      maxZ: b.z + b.d / 2,
      blocksSight: true,
    });

    // Add tactical corner cover nodes around buildings
    const pad = 1.6;
    const corners: [number, number, number, number][] = [
      [b.x - b.w / 2 - pad, b.z - b.d / 2 - pad, -1, -1],
      [b.x + b.w / 2 + pad, b.z - b.d / 2 - pad, 1, -1],
      [b.x - b.w / 2 - pad, b.z + b.d / 2 + pad, -1, 1],
      [b.x + b.w / 2 + pad, b.z + b.d / 2 + pad, 1, 1],
    ];
    for (const [cx, cz, nx, nz] of corners) {
      coverNodes.push({
        position: new THREE.Vector3(cx, 0, cz),
        normal: new THREE.Vector3(nx, 0, nz).normalize(),
        occupiedBy: null,
      });
    }
  }

  private buildProp(
    p: PropDef,
    idx: number,
    isNight: boolean,
    group: THREE.Group,
    colliders: BoxCollider[],
    destructibles: DestructibleProp[],
    coverNodes: CoverNode[]
  ): THREE.Mesh | undefined {
    const rot = p.rotY ?? 0;
    const propId = p.id ?? `prop_${p.kind}_${idx}`;
    const y0 = p.y ?? 0;

    const addBoxCollider = (w: number, h: number, d: number, isLowCover: boolean, destId?: string) => {
      // Conservative axis-aligned bbox for rotated boxes
      const cos = Math.abs(Math.cos(rot));
      const sin = Math.abs(Math.sin(rot));
      const ew = w * cos + d * sin;
      const ed = w * sin + d * cos;
      const cid = `col_${propId}`;
      colliders.push({
        id: cid,
        minX: p.x - ew / 2,
        maxX: p.x + ew / 2,
        minY: y0,
        maxY: y0 + h,
        minZ: p.z - ed / 2,
        maxZ: p.z + ed / 2,
        isLowCover,
        destructibleId: destId,
        blocksSight: !isLowCover,
      });
      return cid;
    };

    const addCoverPair = (dist: number) => {
      const fx = Math.sin(rot) * dist;
      const fz = Math.cos(rot) * dist;
      coverNodes.push({
        position: new THREE.Vector3(p.x + fx, 0, p.z + fz),
        normal: new THREE.Vector3(Math.sin(rot), 0, Math.cos(rot)),
        occupiedBy: null,
      });
      coverNodes.push({
        position: new THREE.Vector3(p.x - fx, 0, p.z - fz),
        normal: new THREE.Vector3(-Math.sin(rot), 0, -Math.cos(rot)),
        occupiedBy: null,
      });
    };

    if (p.kind === 'sandbag') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      g.rotation.y = rot;
      const mat = new THREE.MeshStandardMaterial({ map: this.tex.sandbag, roughness: 0.92 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.05, 1.1), mat);
      base.position.y = 0.52;
      base.castShadow = true;
      base.receiveShadow = true;
      const top = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.38, 0.85), mat);
      top.position.y = 1.15;
      top.castShadow = true;
      g.add(base, top);
      group.add(g);
      addBoxCollider(4.2, 1.32, 1.15, true);
      addCoverPair(1.55);
      return;
    }

    if (p.kind === 'barrier') {
      const mat = new THREE.MeshStandardMaterial({ map: this.tex.concreteBarrier, roughness: 0.9 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.15, 0.9), mat);
      m.position.set(p.x, y0 + 0.575, p.z);
      m.rotation.y = rot;
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      addBoxCollider(3.8, 1.18, 0.95, true);
      addCoverPair(1.45);
      return;
    }

    if (p.kind === 'car' || p.kind === 'truck') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      g.rotation.y = rot;
      const isTruck = p.kind === 'truck';
      const bodyColor = isTruck
        ? 0x4b5441
        : [0x6e4c3a, 0x3b4956, 0x7d7669, 0x5c3632][idx % 4];
      const matBody = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.65, metalness: 0.35 });
      const matGlass = new THREE.MeshStandardMaterial({ color: 0x1a232b, roughness: 0.25, metalness: 0.7 });
      const matTire = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.95 });

      const w = isTruck ? 2.6 : 2.1;
      const l = isTruck ? 6.4 : 4.4;
      const hLow = isTruck ? 1.1 : 0.78;
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(w, hLow, l), matBody);
      chassis.position.y = 0.45 + hLow / 2;
      chassis.castShadow = true;
      chassis.receiveShadow = true;
      g.add(chassis);

      if (isTruck) {
        const cab = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, 1.25, 1.9), matBody);
        cab.position.set(0, 2.0, l * 0.27);
        cab.castShadow = true;
        const bed = new THREE.Mesh(
          new THREE.BoxGeometry(w - 0.12, 1.6, l * 0.62),
          new THREE.MeshStandardMaterial({ color: 0x5c5743, roughness: 0.9 })
        );
        bed.position.set(0, 2.15, -l * 0.16);
        bed.castShadow = true;
        g.add(cab, bed);
      } else {
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(w - 0.22, 0.72, l * 0.52), matGlass);
        cabin.position.set(0, 1.54, -0.15);
        cabin.castShadow = true;
        g.add(cabin);
      }

      // Wheels
      for (const sx of [-w / 2, w / 2]) {
        for (const sz of [-l * 0.33, l * 0.33]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10), matTire);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(sx, 0.42, sz);
          g.add(wheel);
        }
      }
      group.add(g);
      addBoxCollider(w, isTruck ? 2.9 : 1.7, l, !isTruck);
      addCoverPair(w / 2 + 1.1);
      return;
    }

    if (p.kind === 'crate') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      g.rotation.y = rot;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 1.35, 1.5),
        new THREE.MeshStandardMaterial({ map: this.tex.crate, roughness: 0.85 })
      );
      m.position.y = 0.675;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      group.add(g);
      const cid = addBoxCollider(1.55, 1.38, 1.55, true, propId);
      destructibles.push({
        id: propId,
        kind: 'crate',
        mesh: g,
        position: new THREE.Vector3(p.x, y0 + 0.68, p.z),
        radius: 1.0,
        height: 1.35,
        hp: 55,
        maxHp: 55,
        destroyed: false,
        colliderId: cid,
      });
      return;
    }

    if (p.kind === 'barrel') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(0.44, 0.44, 1.25, 12),
        new THREE.MeshStandardMaterial({ map: this.tex.metalHazard, roughness: 0.45, metalness: 0.5 })
      );
      m.position.y = 0.625;
      m.castShadow = true;
      g.add(m);
      group.add(g);
      const cid = addBoxCollider(0.95, 1.26, 0.95, true, propId);
      destructibles.push({
        id: propId,
        kind: 'barrel',
        mesh: g,
        position: new THREE.Vector3(p.x, y0 + 0.62, p.z),
        radius: 0.65,
        height: 1.25,
        hp: 24,
        maxHp: 24,
        destroyed: false,
        colliderId: cid,
      });
      return;
    }

    if (p.kind === 'mortar') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      const matMetal = new THREE.MeshStandardMaterial({ color: 0x3b4238, roughness: 0.5, metalness: 0.65 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 0.22, 10), matMetal);
      base.position.y = 0.11;
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 1.9, 10), matMetal);
      tube.position.set(0, 0.95, 0.25);
      tube.rotation.x = 0.52;
      tube.castShadow = true;
      const bipod = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 0.14), matMetal);
      bipod.position.set(0, 0.55, 0.45);
      // Glowing amber tactical target beacon
      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24),
        new THREE.MeshBasicMaterial({ color: 0xffaa2b })
      );
      beacon.position.y = 2.25;
      beacon.name = 'objective_beacon';
      g.add(base, tube, bipod, beacon);
      group.add(g);
      const cid = addBoxCollider(1.9, 1.6, 1.9, true, propId);
      destructibles.push({
        id: propId,
        kind: 'mortar',
        mesh: g,
        position: new THREE.Vector3(p.x, y0 + 0.9, p.z),
        radius: 1.35,
        height: 1.8,
        hp: 140,
        maxHp: 140,
        destroyed: false,
        colliderId: cid,
        objectiveId: p.objectiveId,
      });
      return;
    }

    if (p.kind === 'cache') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      const matCrate = new THREE.MeshStandardMaterial({ map: this.tex.crate, roughness: 0.85 });
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 1.4), matCrate);
      c1.position.set(0, 0.55, 0);
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 1.1), matCrate);
      c2.position.set(-0.2, 1.55, 0.1);
      c2.rotation.y = 0.35;
      c2.castShadow = true;
      const ammo = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, 0.5, 0.5),
        new THREE.MeshStandardMaterial({ color: 0x3b4f34, roughness: 0.7 })
      );
      ammo.position.set(0.7, 1.35, -0.2);
      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24),
        new THREE.MeshBasicMaterial({ color: 0xffaa2b })
      );
      beacon.position.y = 2.6;
      beacon.name = 'objective_beacon';
      g.add(c1, c2, ammo, beacon);
      group.add(g);
      const cid = addBoxCollider(2.3, 2.0, 1.6, true, propId);
      destructibles.push({
        id: propId,
        kind: 'cache',
        mesh: g,
        position: new THREE.Vector3(p.x, y0 + 1.0, p.z),
        radius: 1.5,
        height: 2.0,
        hp: 150,
        maxHp: 150,
        destroyed: false,
        colliderId: cid,
        objectiveId: p.objectiveId,
      });
      return;
    }

    if (p.kind === 'radar') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      const matSteel = new THREE.MeshStandardMaterial({ color: 0x4b555f, roughness: 0.45, metalness: 0.7 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.6, 2.8), matSteel);
      base.position.y = 0.8;
      base.castShadow = true;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 2.8, 8), matSteel);
      mast.position.y = 2.6;
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0.35, 0.55, 14), matSteel);
      dish.position.set(0, 4.1, 0.3);
      dish.rotation.x = Math.PI / 3;
      dish.name = 'radar_dish';
      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28),
        new THREE.MeshBasicMaterial({ color: 0xff4b3e })
      );
      beacon.position.y = 5.2;
      beacon.name = 'objective_beacon';
      g.add(base, mast, dish, beacon);
      group.add(g);
      const cid = addBoxCollider(2.9, 4.5, 2.9, false, propId);
      destructibles.push({
        id: propId,
        kind: 'radar',
        mesh: g,
        position: new THREE.Vector3(p.x, y0 + 2.0, p.z),
        radius: 1.9,
        height: 4.5,
        hp: 240,
        maxHp: 240,
        destroyed: false,
        colliderId: cid,
        objectiveId: p.objectiveId,
      });
      return;
    }

    if (p.kind === 'generator') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      const matGen = new THREE.MeshStandardMaterial({ color: 0x3b5847, roughness: 0.5, metalness: 0.55 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.9, 1.8), matGen);
      body.position.y = 0.95;
      body.castShadow = true;
      const coil = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, 2.2, 10),
        new THREE.MeshStandardMaterial({ color: 0xb87333, roughness: 0.4, metalness: 0.8 })
      );
      coil.rotation.z = Math.PI / 2;
      coil.position.set(0, 2.1, 0);
      const glow = new THREE.PointLight(0xff8833, isNight ? 5 : 1.5, 12);
      glow.position.set(0, 2.5, 0);
      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.25),
        new THREE.MeshBasicMaterial({ color: 0xffaa2b })
      );
      beacon.position.y = 3.0;
      beacon.name = 'objective_beacon';
      g.add(body, coil, glow, beacon);
      group.add(g);
      const cid = addBoxCollider(3.1, 2.4, 1.9, false, propId);
      destructibles.push({
        id: propId,
        kind: 'generator',
        mesh: g,
        position: new THREE.Vector3(p.x, y0 + 1.2, p.z),
        radius: 1.8,
        height: 2.5,
        hp: 190,
        maxHp: 190,
        destroyed: false,
        colliderId: cid,
        objectiveId: p.objectiveId,
      });
      return;
    }

    if (p.kind === 'technical') {
      // Armored Rebel Gun Truck with active rotating heavy MG turret!
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      g.rotation.y = rot;
      const matArmor = new THREE.MeshStandardMaterial({ color: 0x3e4238, roughness: 0.55, metalness: 0.5 });
      const matDark = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.7, metalness: 0.5 });

      const hull = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.15, 5.2), matArmor);
      hull.position.y = 1.05;
      hull.castShadow = true;
      hull.receiveShadow = true;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 1.8), matArmor);
      cab.position.set(0, 2.0, 0.8);
      cab.castShadow = true;
      g.add(hull, cab);

      for (const sx of [-1.25, 1.25]) {
        for (const sz of [-1.6, 1.6]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.36, 10), matDark);
          w.rotation.z = Math.PI / 2;
          w.position.set(sx, 0.52, sz);
          g.add(w);
        }
      }

      // Rotating turret assembly on rear bed
      const turretHead = new THREE.Group();
      turretHead.position.set(0, 2.25, -1.0);
      const shield = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.72, 0.16), matArmor);
      shield.position.z = 0.45;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.9, 8), matDark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.1, 1.1);
      const redOptic = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.14, 0.14),
        new THREE.MeshBasicMaterial({ color: 0xff3b3b })
      );
      redOptic.position.set(0, 0.42, 0.3);
      turretHead.add(shield, barrel, redOptic);
      g.add(turretHead);

      group.add(g);
      const cid = addBoxCollider(2.6, 2.7, 5.3, false, propId);
      destructibles.push({
        id: propId,
        kind: 'technical',
        mesh: g,
        position: new THREE.Vector3(p.x, y0 + 1.4, p.z),
        radius: 2.5,
        height: 2.8,
        hp: 340,
        maxHp: 340,
        destroyed: false,
        armorOnly: true,
        colliderId: cid,
        objectiveId: p.objectiveId,
        turretCooldown: 1.5,
        turretHead,
      });
      return;
    }

    if (p.kind === 'fountain') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      const stone = new THREE.MeshStandardMaterial({ color: 0xb7a68d, roughness: 0.85 });
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.7, 1.0, 16), stone);
      basin.position.y = 0.5;
      basin.castShadow = true;
      basin.receiveShadow = true;
      const water = new THREE.Mesh(
        new THREE.CylinderGeometry(3.8, 3.8, 0.15, 16),
        new THREE.MeshStandardMaterial({ color: 0x3b768c, roughness: 0.2, metalness: 0.4 })
      );
      water.position.y = 0.92;
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.1, 4.6, 12), stone);
      spire.position.y = 2.6;
      spire.castShadow = true;
      g.add(basin, water, spire);
      group.add(g);
      addBoxCollider(8.4, 1.15, 8.4, true);
      addCoverPair(5.2);
      return;
    }

    if (p.kind === 'tank_silo') {
      const mat = new THREE.MeshStandardMaterial({
        color: isNight ? 0x424d59 : 0x8d9196,
        roughness: 0.45,
        metalness: 0.55,
      });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 10, 16), mat);
      cyl.position.set(p.x, y0 + 5, p.z);
      cyl.castShadow = true;
      cyl.receiveShadow = true;
      group.add(cyl);
      addBoxCollider(8.8, 10, 8.8, false);
      return;
    }

    if (p.kind === 'tree') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.36, 4.2, 7),
        new THREE.MeshStandardMaterial({ color: 0x5c432d, roughness: 0.95 })
      );
      trunk.position.y = 2.1;
      trunk.castShadow = true;
      const foliage = new THREE.Mesh(
        new THREE.DodecahedronGeometry(2.3, 1),
        new THREE.MeshStandardMaterial({ color: isNight ? 0x1a3022 : 0x3f6134, roughness: 0.9 })
      );
      foliage.position.y = 5.1;
      foliage.castShadow = true;
      g.add(trunk, foliage);
      group.add(g);
      addBoxCollider(0.8, 4.2, 0.8, false);
      return;
    }

    if (p.kind === 'lamp') {
      const g = new THREE.Group();
      g.position.set(p.x, y0, p.z);
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.14, 7.2, 6),
        new THREE.MeshStandardMaterial({ color: 0x2f3438, metalness: 0.7 })
      );
      pole.position.y = 3.6;
      const bulb = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.22, 0.4),
        new THREE.MeshBasicMaterial({ color: isNight ? 0xffe4aa : 0xd8d8d0 })
      );
      bulb.position.set(p.x < 0 ? 0.5 : -0.5, 7.1, 0);
      g.add(pole, bulb);
      if (isNight) {
        const pt = new THREE.PointLight(0xffd28c, 16, 28, 1.5);
        pt.position.set(p.x < 0 ? 0.6 : -0.6, 6.8, 0);
        g.add(pt);
      }
      group.add(g);
      return;
    }

    if (p.kind === 'helipad') {
      const g = new THREE.Group();
      g.position.set(p.x, y0 + 0.06, p.z);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(4.5, 5.2, 24),
        new THREE.MeshBasicMaterial({ color: 0xffbe46, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      const hBarL = new THREE.Mesh(
        new THREE.PlaneGeometry(0.7, 4.4),
        new THREE.MeshBasicMaterial({ color: 0xffbe46, side: THREE.DoubleSide })
      );
      hBarL.rotation.x = -Math.PI / 2;
      hBarL.position.x = -1.4;
      const hBarR = hBarL.clone();
      hBarR.position.x = 1.4;
      const hBarM = new THREE.Mesh(
        new THREE.PlaneGeometry(2.8, 0.7),
        new THREE.MeshBasicMaterial({ color: 0xffbe46, side: THREE.DoubleSide })
      );
      hBarM.rotation.x = -Math.PI / 2;

      // Vertical translucent cyan/amber LZ extraction beam
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.1, 24, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x57d6ff,
          transparent: true,
          opacity: 0.14,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      beacon.position.y = 12;
      g.add(ring, hBarL, hBarR, hBarM, beacon);
      group.add(g);
      return beacon;
    }

    return undefined;
  }

  private buildHelicopter(): THREE.Group {
    const g = new THREE.Group();
    const matHull = new THREE.MeshStandardMaterial({ color: 0x262c28, roughness: 0.55, metalness: 0.45 });
    const matGlass = new THREE.MeshStandardMaterial({ color: 0x162530, roughness: 0.2, metalness: 0.8 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.8, 7.2), matHull);
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 2.2), matGlass);
    cockpit.position.set(0, -0.1, 3.8);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.75, 5.4), matHull);
    tail.position.set(0, 0.3, -5.8);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.8, 1.1), matHull);
    fin.position.set(0, 1.1, -8.3);

    const rotor = new THREE.Group();
    rotor.name = 'heli_rotor';
    rotor.position.set(0, 1.25, 0.4);
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.08, 0.45), matHull);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 11.5), matHull);
    rotor.add(b1, b2);

    const navLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.18),
      new THREE.MeshBasicMaterial({ color: 0x57d6ff })
    );
    navLight.position.set(0, -0.95, 2.5);

    g.add(body, cockpit, tail, fin, rotor, navLight);
    return g;
  }
}

export function resolveCircleColliders(
  pos: THREE.Vector3,
  radius: number,
  height: number,
  colliders: BoxCollider[],
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
): void {
  // Clamp to sector bounds
  pos.x = Math.max(bounds.minX + radius, Math.min(bounds.maxX - radius, pos.x));
  pos.z = Math.max(bounds.minZ + radius, Math.min(bounds.maxZ - radius, pos.z));

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (pos.y + height < c.minY || pos.y > c.maxY - 0.1) continue;

    const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX));
    const closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      } else {
        // Inside AABB: push out along shortest axis
        const penL = Math.abs(pos.x - c.minX);
        const penR = Math.abs(c.maxX - pos.x);
        const penT = Math.abs(pos.z - c.minZ);
        const penB = Math.abs(c.maxZ - pos.z);
        const minPen = Math.min(penL, penR, penT, penB);
        if (minPen === penL) pos.x = c.minX - radius;
        else if (minPen === penR) pos.x = c.maxX + radius;
        else if (minPen === penT) pos.z = c.minZ - radius;
        else pos.z = c.maxZ + radius;
      }
    }
  }
}

export function raycastColliders(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  colliders: BoxCollider[],
  ignoreLowCover = false
): { dist: number; point: THREE.Vector3; normal: THREE.Vector3; collider: BoxCollider } | null {
  let closestT = maxDist;
  let hitCol: BoxCollider | null = null;
  const hitNormal = new THREE.Vector3();

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (ignoreLowCover && c.isLowCover) continue;

    let tmin = 0;
    let tmax = closestT;
    let nx = 0;
    let ny = 0;
    let nz = 0;

    // X slab
    if (Math.abs(dir.x) < 1e-8) {
      if (origin.x < c.minX || origin.x > c.maxX) continue;
    } else {
      const inv = 1 / dir.x;
      let t1 = (c.minX - origin.x) * inv;
      let t2 = (c.maxX - origin.x) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        nx = sign;
        ny = 0;
        nz = 0;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    // Y slab
    if (Math.abs(dir.y) < 1e-8) {
      if (origin.y < c.minY || origin.y > c.maxY) continue;
    } else {
      const inv = 1 / dir.y;
      let t1 = (c.minY - origin.y) * inv;
      let t2 = (c.maxY - origin.y) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        nx = 0;
        ny = sign;
        nz = 0;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    // Z slab
    if (Math.abs(dir.z) < 1e-8) {
      if (origin.z < c.minZ || origin.z > c.maxZ) continue;
    } else {
      const inv = 1 / dir.z;
      let t1 = (c.minZ - origin.z) * inv;
      let t2 = (c.maxZ - origin.z) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        nx = 0;
        ny = 0;
        nz = sign;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (tmin > 0.001 && tmin < closestT) {
      closestT = tmin;
      hitCol = c;
      hitNormal.set(nx, ny, nz);
    }
  }

  // Also check ground plane y=0
  if (dir.y < -1e-5 && origin.y > 0) {
    const tg = -origin.y / dir.y;
    if (tg > 0.001 && tg < closestT) {
      return {
        dist: tg,
        point: origin.clone().addScaledVector(dir, tg),
        normal: new THREE.Vector3(0, 1, 0),
        collider: {
          id: 'ground',
          minX: -999,
          maxX: 999,
          minY: -1,
          maxY: 0,
          minZ: -999,
          maxZ: 999,
        },
      };
    }
  }

  if (!hitCol) return null;
  return {
    dist: closestT,
    point: origin.clone().addScaledVector(dir, closestT),
    normal: hitNormal,
    collider: hitCol,
  };
}

export function hasLineOfSight(
  from: THREE.Vector3,
  to: THREE.Vector3,
  colliders: BoxCollider[],
  ignoreLowCover = false
): boolean {
  const diff = to.clone().sub(from);
  const dist = diff.length();
  if (dist < 0.1) return true;
  const dir = diff.divideScalar(dist);
  const hit = raycastColliders(from, dir, dist - 0.15, colliders, ignoreLowCover);
  return hit === null;
}
