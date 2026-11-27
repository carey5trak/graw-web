import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function makeTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function addNoise(ctx: CanvasRenderingContext2D, w: number, h: number, intensity: number, seed = 1337) {
  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * intensity;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

export interface TextureLibrary {
  asphalt: THREE.CanvasTexture;
  plazaTile: THREE.CanvasTexture;
  dirtGround: THREE.CanvasTexture;
  ochreFacade: THREE.CanvasTexture;
  terracottaFacade: THREE.CanvasTexture;
  colonialFacade: THREE.CanvasTexture;
  concreteFacade: THREE.CanvasTexture;
  shantyFacade: THREE.CanvasTexture;
  industrialFacade: THREE.CanvasTexture;
  nightBuilding: THREE.CanvasTexture;
  sandbag: THREE.CanvasTexture;
  crate: THREE.CanvasTexture;
  metalHazard: THREE.CanvasTexture;
  concreteBarrier: THREE.CanvasTexture;
}

let cachedLib: TextureLibrary | null = null;

function buildFacadeTexture(
  baseColor: string,
  trimColor: string,
  windowColor: string,
  litChance: number,
  seed: number,
  grimeColor = 'rgba(40,28,18,0.22)'
): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 256);
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle horizontal plaster bands & weathering
  ctx.fillStyle = grimeColor;
  ctx.fillRect(0, 224, 256, 32);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 0; y < 256; y += 64) {
    ctx.fillRect(0, y, 256, 4);
  }

  // Cornices / floor dividers
  ctx.fillStyle = trimColor;
  for (let y = 60; y < 256; y += 64) {
    ctx.fillRect(0, y, 256, 5);
  }

  // Windows grid (4 cols x 4 rows)
  let s = seed;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const wx = 14 + col * 62;
      const wy = 12 + row * 64;
      // Frame
      ctx.fillStyle = trimColor;
      ctx.fillRect(wx - 3, wy - 3, 38, 42);
      // Glass
      const lit = rand() < litChance;
      ctx.fillStyle = lit ? '#ffdd99' : windowColor;
      ctx.fillRect(wx, wy, 32, 36);
      // Mullion cross
      ctx.fillStyle = 'rgba(20,20,20,0.55)';
      ctx.fillRect(wx + 15, wy, 2, 36);
      ctx.fillRect(wx, wy + 17, 32, 2);
      // Sill shadow
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(wx - 4, wy + 38, 40, 4);
    }
  }

  addNoise(ctx, 256, 256, 22, seed);
  return makeTexture(c, 1, 1);
}

export function getTextureLibrary(): TextureLibrary {
  if (cachedLib) return cachedLib;

  // Asphalt road
  const [asphC, asph] = createCanvas(256, 256);
  asph.fillStyle = '#363432';
  asph.fillRect(0, 0, 256, 256);
  // Subtle cracks & tire marks
  asph.fillStyle = 'rgba(22,20,18,0.35)';
  asph.fillRect(36, 0, 28, 256);
  asph.fillRect(192, 0, 28, 256);
  // Dashed amber road center line
  asph.fillStyle = '#c89b3c';
  asph.fillRect(124, 16, 8, 84);
  asph.fillRect(124, 144, 8, 84);
  addNoise(asph, 256, 256, 26, 101);

  // Mexico City stone plaza tile
  const [plazaC, plaza] = createCanvas(256, 256);
  plaza.fillStyle = '#a89478';
  plaza.fillRect(0, 0, 256, 256);
  plaza.strokeStyle = 'rgba(65,52,38,0.45)';
  plaza.lineWidth = 3;
  for (let x = 0; x <= 256; x += 64) {
    plaza.beginPath();
    plaza.moveTo(x, 0);
    plaza.lineTo(x, 256);
    plaza.stroke();
  }
  for (let y = 0; y <= 256; y += 64) {
    plaza.beginPath();
    plaza.moveTo(0, y);
    plaza.lineTo(256, y);
    plaza.stroke();
  }
  addNoise(plaza, 256, 256, 24, 202);

  // Dusty dirt ground
  const [dirtC, dirt] = createCanvas(256, 256);
  dirt.fillStyle = '#8e7556';
  dirt.fillRect(0, 0, 256, 256);
  dirt.fillStyle = '#7b6346';
  for (let i = 0; i < 40; i++) {
    dirt.fillRect((i * 53) % 240, (i * 97) % 240, 24, 14);
  }
  addNoise(dirt, 256, 256, 34, 303);

  // Shanty corrugated metal + brick
  const [shantyC, shanty] = createCanvas(256, 256);
  shanty.fillStyle = '#9c6e53';
  shanty.fillRect(0, 0, 256, 256);
  // Bricks bottom half
  shanty.strokeStyle = 'rgba(60,35,20,0.45)';
  shanty.lineWidth = 2;
  for (let y = 128; y < 256; y += 16) {
    shanty.beginPath();
    shanty.moveTo(0, y);
    shanty.lineTo(256, y);
    shanty.stroke();
    const off = ((y / 16) % 2) * 16;
    for (let x = off; x < 256; x += 32) {
      shanty.beginPath();
      shanty.moveTo(x, y);
      shanty.lineTo(x, y + 16);
      shanty.stroke();
    }
  }
  // Corrugated tin top half
  for (let x = 0; x < 256; x += 8) {
    shanty.fillStyle = x % 16 === 0 ? '#6e7376' : '#575c60';
    shanty.fillRect(x, 0, 8, 128);
  }
  // Small dark window
  shanty.fillStyle = '#1e1b18';
  shanty.fillRect(96, 152, 56, 44);
  shanty.strokeStyle = '#4b3727';
  shanty.lineWidth = 4;
  shanty.strokeRect(96, 152, 56, 44);
  addNoise(shanty, 256, 256, 30, 404);

  // Industrial wall
  const [indC, ind] = createCanvas(256, 256);
  ind.fillStyle = '#4c545b';
  ind.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    ind.fillStyle = x % 32 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
    ind.fillRect(x, 0, 16, 256);
  }
  ind.fillStyle = '#2d3339';
  ind.fillRect(0, 200, 256, 56);
  // Hazard stripe
  ind.fillStyle = '#c49022';
  ind.fillRect(0, 192, 256, 10);
  ind.fillStyle = '#1a1a1a';
  for (let x = -20; x < 280; x += 24) {
    ind.beginPath();
    ind.moveTo(x, 192);
    ind.lineTo(x + 12, 192);
    ind.lineTo(x + 4, 202);
    ind.lineTo(x - 8, 202);
    ind.closePath();
    ind.fill();
  }
  addNoise(ind, 256, 256, 22, 505);

  // Sandbag weave
  const [sbC, sb] = createCanvas(128, 128);
  sb.fillStyle = '#a28f6c';
  sb.fillRect(0, 0, 128, 128);
  sb.strokeStyle = '#6c5c40';
  sb.lineWidth = 3;
  for (let y = 0; y < 128; y += 32) {
    const off = ((y / 32) % 2) * 32;
    for (let x = -32; x < 160; x += 64) {
      sb.beginPath();
      sb.roundRect(x + off + 2, y + 3, 60, 26, 8);
      sb.stroke();
    }
  }
  addNoise(sb, 128, 128, 26, 606);

  // Military wooden crate
  const [crC, cr] = createCanvas(128, 128);
  cr.fillStyle = '#736243';
  cr.fillRect(0, 0, 128, 128);
  cr.strokeStyle = '#473a25';
  cr.lineWidth = 8;
  cr.strokeRect(4, 4, 120, 120);
  cr.lineWidth = 5;
  cr.beginPath();
  cr.moveTo(8, 8);
  cr.lineTo(120, 120);
  cr.moveTo(120, 8);
  cr.lineTo(8, 120);
  cr.stroke();
  cr.fillStyle = '#d4b86a';
  cr.font = 'bold 14px monospace';
  cr.fillText('ORDNANCE', 26, 68);
  addNoise(cr, 128, 128, 20, 707);

  // Explosive barrel / hazard metal
  const [mhC, mh] = createCanvas(128, 128);
  mh.fillStyle = '#a8281c';
  mh.fillRect(0, 0, 128, 128);
  mh.fillStyle = '#e2aa24';
  mh.fillRect(0, 48, 128, 30);
  mh.fillStyle = '#1b1b1b';
  mh.font = 'bold 15px monospace';
  mh.fillText('FLAMMABLE', 18, 68);
  addNoise(mh, 128, 128, 20, 808);

  // Concrete Jersey Barrier
  const [cbC, cb] = createCanvas(128, 128);
  cb.fillStyle = '#8b8984';
  cb.fillRect(0, 0, 128, 128);
  cb.fillStyle = '#a89242';
  cb.fillRect(0, 8, 128, 12);
  addNoise(cb, 128, 128, 28, 909);

  cachedLib = {
    asphalt: makeTexture(asphC, 1, 1),
    plazaTile: makeTexture(plazaC, 18, 18),
    dirtGround: makeTexture(dirtC, 20, 20),
    ochreFacade: buildFacadeTexture('#c99d68', '#9c7344', '#2d353b', 0.08, 11),
    terracottaFacade: buildFacadeTexture('#b96c4d', '#874830', '#2b2f34', 0.06, 22),
    colonialFacade: buildFacadeTexture('#d5bc96', '#b3956e', '#283138', 0.1, 33),
    concreteFacade: buildFacadeTexture('#97948c', '#747068', '#2c3740', 0.08, 44),
    shantyFacade: makeTexture(shantyC, 1, 1),
    industrialFacade: makeTexture(indC, 1, 1),
    nightBuilding: buildFacadeTexture('#2b333e', '#1c222a', '#11161d', 0.24, 55, 'rgba(0,0,0,0.45)'),
    sandbag: makeTexture(sbC, 2, 1),
    crate: makeTexture(crC, 1, 1),
    metalHazard: makeTexture(mhC, 1, 1),
    concreteBarrier: makeTexture(cbC, 2, 1),
  };

  return cachedLib;
}
