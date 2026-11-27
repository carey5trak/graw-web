import * as THREE from 'three';
import { WeaponId, WeaponRuntime, WeaponSpec } from './types';

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  scarl: {
    id: 'scarl',
    slot: 1,
    name: 'FN SCAR-L',
    shortName: 'SCAR-L',
    caliber: '5.56x45mm NATO',
    damage: 34,
    headshotMult: 3.0,
    armorDamage: 12,
    fireRate: 10.0,
    magSize: 30,
    maxReserve: 180,
    reloadTime: 1.9,
    spreadHip: 0.022,
    spreadAds: 0.004,
    recoilPitch: 0.017,
    recoilYaw: 0.007,
    adsFov: 50,
    range: 140,
    suppressed: false,
    hasScopeOverlay: false,
    defaultFireMode: 'auto',
    allowAuto: true,
    tracerColor: 0xffdf7a,
  },
  mp5sd: {
    id: 'mp5sd',
    slot: 2,
    name: 'HK MP5SD',
    shortName: 'MP5SD',
    caliber: '9x19mm SUPPRESSED',
    damage: 25,
    headshotMult: 2.8,
    armorDamage: 6,
    fireRate: 13.0,
    magSize: 30,
    maxReserve: 180,
    reloadTime: 1.65,
    spreadHip: 0.017,
    spreadAds: 0.005,
    recoilPitch: 0.011,
    recoilYaw: 0.005,
    adsFov: 54,
    range: 95,
    suppressed: true,
    hasScopeOverlay: false,
    defaultFireMode: 'auto',
    allowAuto: true,
    tracerColor: 0x99d9ff,
  },
  barrett: {
    id: 'barrett',
    slot: 3,
    name: 'BARRETT M99',
    shortName: 'M99 .50',
    caliber: '.50 BMG ANTI-MATERIEL',
    damage: 145,
    headshotMult: 2.5,
    armorDamage: 95,
    fireRate: 0.85,
    magSize: 5,
    maxReserve: 25,
    reloadTime: 2.6,
    spreadHip: 0.055,
    spreadAds: 0.0006,
    recoilPitch: 0.065,
    recoilYaw: 0.012,
    adsFov: 18,
    range: 240,
    suppressed: false,
    hasScopeOverlay: true,
    defaultFireMode: 'semi',
    allowAuto: false,
    tracerColor: 0xffaa44,
  },
  beretta: {
    id: 'beretta',
    slot: 4,
    name: 'M9 BERETTA',
    shortName: 'M9',
    caliber: '9x19mm SIDEARM',
    damage: 28,
    headshotMult: 2.6,
    armorDamage: 5,
    fireRate: 5.5,
    magSize: 15,
    maxReserve: 90,
    reloadTime: 1.35,
    spreadHip: 0.018,
    spreadAds: 0.006,
    recoilPitch: 0.015,
    recoilYaw: 0.005,
    adsFov: 58,
    range: 75,
    suppressed: false,
    hasScopeOverlay: false,
    defaultFireMode: 'semi',
    allowAuto: false,
    tracerColor: 0xffd584,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['scarl', 'mp5sd', 'barrett', 'beretta'];

export function createInitialArsenal(): Record<WeaponId, WeaponRuntime> {
  const result = {} as Record<WeaponId, WeaponRuntime>;
  for (const id of WEAPON_ORDER) {
    const spec = WEAPON_SPECS[id];
    result[id] = {
      spec,
      mag: spec.magSize,
      reserve: spec.maxReserve,
      fireMode: spec.defaultFireMode,
      cooldown: 0,
      reloading: false,
      reloadProgress: 0,
    };
  }
  return result;
}

export interface WeaponViewModel {
  root: THREE.Group;
  muzzlePoint: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  slideOrBolt: THREE.Object3D;
  hipPos: THREE.Vector3;
  adsPos: THREE.Vector3;
}

export function buildWeaponViewModel(id: WeaponId): WeaponViewModel {
  const root = new THREE.Group();

  const matDark = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.48, metalness: 0.65 });
  const matTan = new THREE.MeshStandardMaterial({ color: 0x9b8662, roughness: 0.62, metalness: 0.25 });
  const matMetal = new THREE.MeshStandardMaterial({ color: 0x3b4047, roughness: 0.35, metalness: 0.8 });
  const matGrip = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.85, metalness: 0.1 });
  const matRedDot = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
  const matCyanLed = new THREE.MeshBasicMaterial({ color: 0x57d6ff });
  const matSleeve = new THREE.MeshStandardMaterial({ color: 0x4b5145, roughness: 0.85 });
  const matGlove = new THREE.MeshStandardMaterial({ color: 0x252624, roughness: 0.9 });

  const slideOrBolt = new THREE.Group();
  const muzzlePoint = new THREE.Object3D();

  // Subtle tactical gloved hands holding weapon
  const addHand = (x: number, y: number, z: number, sx = 0.065, sy = 0.065, sz = 0.14) => {
    const glove = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), matGlove);
    glove.position.set(x, y, z);
    root.add(glove);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.15, sy * 1.15, 0.24), matSleeve);
    arm.position.set(x + (x > 0 ? 0.04 : -0.04), y - 0.07, z + 0.17);
    arm.rotation.x = 0.35;
    root.add(arm);
  };

  let hipPos = new THREE.Vector3(0.22, -0.22, -0.45);
  let adsPos = new THREE.Vector3(0, -0.132, -0.34);

  if (id === 'scarl') {
    // Iconic FDE tan SCAR-L receiver
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.072, 0.42), matTan);
    upper.position.set(0, 0.01, -0.05);
    root.add(upper);

    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.045, 0.24), matDark);
    lower.position.set(0, -0.036, 0.01);
    root.add(lower);

    // Barrel + flash hider
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 8), matMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.015, -0.38);
    root.add(barrel);

    // Side rails + PEQ laser box
    const peq = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.025, 0.09), matDark);
    peq.position.set(0.042, 0.02, -0.22);
    root.add(peq);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.007, 0.007), matCyanLed);
    led.position.set(0.044, 0.026, -0.174);
    root.add(led);

    // Curved STANAG magazine
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.145, 0.068), matTan);
    mag.position.set(0, -0.115, -0.065);
    mag.rotation.x = 0.16;
    root.add(mag);

    // Pistol grip + Ugg boot stock
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.11, 0.046), matGrip);
    grip.position.set(0, -0.095, 0.085);
    grip.rotation.x = -0.26;
    root.add(grip);

    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.085, 0.2), matTan);
    stock.position.set(0, -0.015, 0.24);
    root.add(stock);

    // Holographic sight + glowing red reticle dot
    const holoBase = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.024, 0.09), matDark);
    holoBase.position.set(0, 0.056, -0.01);
    root.add(holoBase);
    const holoHoodL = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.046, 0.075), matDark);
    holoHoodL.position.set(-0.022, 0.088, -0.01);
    const holoHoodR = holoHoodL.clone();
    holoHoodR.position.x = 0.022;
    const holoTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.006, 0.075), matDark);
    holoTop.position.set(0, 0.11, -0.01);
    root.add(holoHoodL, holoHoodR, holoTop);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 6, 6), matRedDot);
    dot.position.set(0, 0.086, -0.01);
    root.add(dot);

    // Charging handle
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.012, 0.014), matMetal);
    handle.position.set(-0.042, 0.024, -0.08);
    slideOrBolt.add(handle);
    root.add(slideOrBolt);

    addHand(-0.03, -0.045, -0.21, 0.065, 0.06, 0.1);
    addHand(0.025, -0.09, 0.09, 0.058, 0.065, 0.09);

    muzzlePoint.position.set(0, 0.015, -0.56);
    hipPos = new THREE.Vector3(0.22, -0.22, -0.44);
    adsPos = new THREE.Vector3(0, -0.086, -0.26);
  } else if (id === 'mp5sd') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.068, 0.34), matDark);
    body.position.set(0, 0.005, -0.02);
    root.add(body);

    // Thick integral suppressor
    const supp = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.32, 12), matGrip);
    supp.rotation.x = Math.PI / 2;
    supp.position.set(0, 0.01, -0.32);
    root.add(supp);

    // Curved 9mm mag
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.15, 0.04), matMetal);
    mag.position.set(0, -0.105, -0.09);
    mag.rotation.x = 0.22;
    root.add(mag);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.1, 0.044), matGrip);
    grip.position.set(0, -0.085, 0.075);
    grip.rotation.x = -0.24;
    root.add(grip);

    // Reflex sight
    const optic = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.085, 10), matDark);
    optic.rotation.x = Math.PI / 2;
    optic.position.set(0, 0.062, -0.02);
    root.add(optic);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 6, 6), matCyanLed);
    dot.position.set(0, 0.062, -0.015);
    root.add(dot);

    addHand(-0.025, -0.035, -0.24, 0.06, 0.055, 0.1);
    addHand(0.02, -0.08, 0.08, 0.055, 0.06, 0.085);

    root.add(slideOrBolt);
    muzzlePoint.position.set(0, 0.01, -0.5);
    hipPos = new THREE.Vector3(0.21, -0.21, -0.42);
    adsPos = new THREE.Vector3(0, -0.062, -0.26);
  } else if (id === 'barrett') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.088, 0.56), matDark);
    body.position.set(0, 0, -0.02);
    root.add(body);

    // Long heavy fluted barrel + iconic arrowhead muzzle brake
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.62, 10), matMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.015, -0.58);
    root.add(barrel);

    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.044, 0.11), matDark);
    brake.position.set(0, 0.015, -0.9);
    root.add(brake);

    // Heavy tactical scope
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.34, 12), matDark);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, 0.082, -0.08);
    root.add(scopeTube);
    const scopeBell = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.024, 0.08, 12), matMetal);
    scopeBell.rotation.x = Math.PI / 2;
    scopeBell.position.set(0, 0.082, -0.27);
    root.add(scopeBell);

    // Box mag
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.13, 0.11), matMetal);
    mag.position.set(0, -0.1, -0.12);
    root.add(mag);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.11, 0.048), matGrip);
    grip.position.set(0, -0.095, 0.12);
    grip.rotation.x = -0.22;
    root.add(grip);

    addHand(-0.035, -0.055, -0.26, 0.068, 0.06, 0.1);
    addHand(0.025, -0.09, 0.12, 0.06, 0.065, 0.09);

    root.add(slideOrBolt);
    muzzlePoint.position.set(0, 0.015, -0.96);
    hipPos = new THREE.Vector3(0.24, -0.24, -0.48);
    adsPos = new THREE.Vector3(0, -0.082, -0.2);
  } else {
    // M9 Beretta
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.038, 0.2), matDark);
    frame.position.set(0, 0, -0.02);
    root.add(frame);

    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.032, 0.21), matMetal);
    slide.position.set(0, 0.022, -0.025);
    slideOrBolt.add(slide);
    root.add(slideOrBolt);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.105, 0.052), matGrip);
    grip.position.set(0, -0.064, 0.05);
    grip.rotation.x = -0.25;
    root.add(grip);

    const sightDot = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.006, 0.005), matCyanLed);
    sightDot.position.set(0, 0.042, -0.12);
    root.add(sightDot);

    addHand(0.01, -0.065, 0.06, 0.06, 0.065, 0.095);

    muzzlePoint.position.set(0, 0.022, -0.15);
    hipPos = new THREE.Vector3(0.18, -0.2, -0.36);
    adsPos = new THREE.Vector3(0, -0.044, -0.25);
  }

  root.add(muzzlePoint);

  // Star-shaped muzzle flash mesh
  const flashGeo = new THREE.OctahedronGeometry(id === 'barrett' ? 0.12 : id === 'mp5sd' ? 0.025 : 0.065, 0);
  const flashMat = new THREE.MeshBasicMaterial({
    color: id === 'mp5sd' ? 0x88ccff : 0xffcc55,
    transparent: true,
    opacity: 0.9,
  });
  const muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
  muzzleFlash.position.copy(muzzlePoint.position);
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  return { root, muzzlePoint, muzzleFlash, slideOrBolt, hipPos, adsPos };
}
