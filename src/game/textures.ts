import * as THREE from 'three';

export interface ProceduralTexturePack {
  hullAlbedo: THREE.CanvasTexture;
  hullBump: THREE.CanvasTexture;
  hullRoughness: THREE.CanvasTexture;
  carbonAlbedo: THREE.CanvasTexture;
  asteroidAlbedo: THREE.CanvasTexture;
  asteroidBump: THREE.CanvasTexture;
  asteroidRoughness: THREE.CanvasTexture;
  ringAlbedo: THREE.CanvasTexture;
  cloudWisp: THREE.CanvasTexture;
  particleGlow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0xffffffff;
  };
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeat = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-Craft 1024x1024 5th-Generation Stealth Aerospace Composite PBR Textures.
 * Smooth satin titanium-slate finish with precision hairline panel seams, subtle directional
 * brushed grain, heat-weathered inspection access ports, and crisp aerospace markings.
 * ZERO blocky camo rectangles!
 */
function createHullTextures(anisotropy: number, isLowEnd: boolean) {
  const baseSize = 1024;
  const size = isLowEnd ? 512 : 1024;
  const scale = size / baseSize;
  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  if (scale !== 1) {
    aCtx.scale(scale, scale);
    bCtx.scale(scale, scale);
    rCtx.scale(scale, scale);
  }
  const rand = makeSeededRandom(2049);

  // Sleek radar-absorbent satin titanium-graphite composite gradient
  const baseGrad = aCtx.createLinearGradient(0, 0, 0, baseSize);
  baseGrad.addColorStop(0, '#5a687d');
  baseGrad.addColorStop(0.5, '#526074');
  baseGrad.addColorStop(1, '#485669');
  aCtx.fillStyle = baseGrad;
  aCtx.fillRect(0, 0, baseSize, baseSize);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, baseSize, baseSize);

  // Calibrated satin roughness (~0.48) for crisp specular grazing highlights without white glare
  rCtx.fillStyle = '#7e7e7e';
  rCtx.fillRect(0, 0, baseSize, baseSize);

  // Fine directional aerospace brushed titanium micro-grain
  const grainCount = isLowEnd ? 1800 : 3600;
  for (let i = 0; i < grainCount; i++) {
    const x = rand() * baseSize;
    const y = rand() * baseSize;
    const len = 40 + rand() * 160;
    const delta = Math.floor((rand() - 0.5) * 18);
    const base = 86 + delta;
    aCtx.fillStyle = `rgba(${base}, ${base + 11}, ${base + 24}, 0.085)`;
    aCtx.fillRect(x, y, 1.1, len);

    const bLum = Math.floor(120 + (rand() - 0.5) * 18);
    bCtx.fillStyle = `rgba(${bLum}, ${bLum}, ${bLum}, 0.16)`;
    bCtx.fillRect(x, y, 1.0, len);
  }

  // Subtle stealth sawtooth / polygonal radar-absorbent skin seams (ultra-fine lines, subtle tonal shift)
  const seamLinesY = [128, 296, 480, 668, 844];
  for (const sy of seamLinesY) {
    // Faint tonal panel differentiation
    aCtx.fillStyle = sy % 256 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(8,14,26,0.035)';
    aCtx.fillRect(0, sy, baseSize, 168);

    // Hairline recessed seam
    aCtx.strokeStyle = 'rgba(10, 16, 28, 0.52)';
    aCtx.lineWidth = 1.6;
    aCtx.beginPath();
    aCtx.moveTo(0, sy);
    aCtx.lineTo(baseSize, sy);
    aCtx.stroke();

    // Subtle specular chamfer edge
    aCtx.strokeStyle = 'rgba(215, 228, 245, 0.13)';
    aCtx.lineWidth = 1.0;
    aCtx.beginPath();
    aCtx.moveTo(0, sy + 2);
    aCtx.lineTo(baseSize, sy + 2);
    aCtx.stroke();

    bCtx.strokeStyle = '#303030';
    bCtx.lineWidth = 2.4;
    bCtx.beginPath();
    bCtx.moveTo(0, sy);
    bCtx.lineTo(baseSize, sy);
    bCtx.stroke();

    // Fine roughness seam accent
    rCtx.strokeStyle = '#a8a8a8';
    rCtx.lineWidth = 3.0;
    rCtx.beginPath();
    rCtx.moveTo(0, sy);
    rCtx.lineTo(baseSize, sy);
    rCtx.stroke();
  }

  // Longitudinal aerospace ribs & flush fastener rows
  const seamLinesX = [0, 256, 512, 768];
  for (const sx of seamLinesX) {
    aCtx.strokeStyle = 'rgba(10, 16, 28, 0.44)';
    aCtx.lineWidth = 1.5;
    aCtx.beginPath();
    aCtx.moveTo(sx + 1, 0);
    aCtx.lineTo(sx + 1, baseSize);
    aCtx.stroke();

    bCtx.strokeStyle = '#343434';
    bCtx.lineWidth = 2.2;
    bCtx.beginPath();
    bCtx.moveTo(sx + 1, 0);
    bCtx.lineTo(sx + 1, baseSize);
    bCtx.stroke();

    // Micro flush fasteners flanking the rib
    aCtx.fillStyle = 'rgba(14, 22, 36, 0.35)';
    bCtx.fillStyle = '#404040';
    for (let ry = 18; ry < baseSize; ry += 36) {
      aCtx.beginPath();
      aCtx.arc(sx + 10, ry, 1.3, 0, Math.PI * 2);
      bCtx.beginPath();
      bCtx.arc(sx + 10, ry, 1.5, 0, Math.PI * 2);
      aCtx.fill();
      bCtx.fill();
    }
  }

  // Sleek diamond stealth maintenance inspection ports & heat exhaust louvers
  for (let i = 0; i < 4; i++) {
    const cx = 128 + i * 256;
    const cy = i % 2 === 0 ? 388 : 756;
    aCtx.save();
    aCtx.translate(cx, cy);
    aCtx.strokeStyle = 'rgba(12, 18, 30, 0.55)';
    aCtx.lineWidth = 1.6;
    aCtx.fillStyle = 'rgba(30, 42, 60, 0.25)';
    aCtx.beginPath();
    aCtx.moveTo(-36, 0);
    aCtx.lineTo(-18, -22);
    aCtx.lineTo(18, -22);
    aCtx.lineTo(36, 0);
    aCtx.lineTo(18, 22);
    aCtx.lineTo(-18, 22);
    aCtx.closePath();
    aCtx.fill();
    aCtx.stroke();

    bCtx.save();
    bCtx.translate(cx, cy);
    bCtx.strokeStyle = '#282828';
    bCtx.lineWidth = 2.4;
    bCtx.beginPath();
    bCtx.moveTo(-36, 0);
    bCtx.lineTo(-18, -22);
    bCtx.lineTo(18, -22);
    bCtx.lineTo(36, 0);
    bCtx.lineTo(18, 22);
    bCtx.lineTo(-18, 22);
    bCtx.closePath();
    bCtx.stroke();
    bCtx.restore();
    aCtx.restore();
  }

  // Crisp subtle tactical accent stripe & airflow stenciling
  aCtx.fillStyle = 'rgba(245, 158, 11, 0.58)';
  aCtx.fillRect(0, 290, baseSize, 4);
  aCtx.fillStyle = 'rgba(226, 232, 240, 0.22)';
  aCtx.fillRect(0, 298, baseSize, 2);

  return {
    hullAlbedo: configureTexture(albedoCanvas, true, anisotropy),
    hullBump: configureTexture(bumpCanvas, false, anisotropy),
    hullRoughness: configureTexture(roughCanvas, false, anisotropy),
  };
}

/**
 * Woven Carbon-Fiber Stealth Composite texture for radome, leading edges, intakes & fins.
 */
function createCarbonFiberTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#131b29';
  ctx.fillRect(0, 0, size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const parity = ((x / cell) + (y / cell)) % 2 === 0;
      ctx.fillStyle = parity ? '#1d2738' : '#0f1622';
      ctx.fillRect(x, y, cell - 1, cell - 1);
      ctx.fillStyle = parity ? 'rgba(148, 163, 184, 0.08)' : 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(x + 1, y + 1, cell - 3, 2);
    }
  }
  const tex = configureTexture(canvas, true, anisotropy, true);
  tex.repeat.set(6, 6);
  return tex;
}

/**
 * High-detail craggy metallic-volcanic asteroid surface PBR textures (works with 3D carved craters!).
 */
function createAsteroidTextures(anisotropy: number, isLowEnd: boolean) {
  const baseSize = 512;
  const size = isLowEnd ? 256 : 512;
  const scale = size / baseSize;
  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  if (scale !== 1) {
    aCtx.scale(scale, scale);
    bCtx.scale(scale, scale);
    rCtx.scale(scale, scale);
  }
  const rand = makeSeededRandom(4421);

  aCtx.fillStyle = '#4a4e57';
  aCtx.fillRect(0, 0, baseSize, baseSize);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, baseSize, baseSize);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, baseSize, baseSize);

  // Granular regolith rock strata & mineral specks
  const speckCount = isLowEnd ? 750 : 1400;
  for (let i = 0; i < speckCount; i++) {
    const x = rand() * baseSize;
    const y = rand() * baseSize;
    const rad = 2 + rand() * 14;
    const shade = Math.floor(38 + rand() * 58);
    const warm = Math.floor(rand() * 14);
    aCtx.fillStyle = `rgba(${shade + warm}, ${shade + Math.floor(warm * 0.55)}, ${shade}, 0.24)`;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();

    const bShade = Math.floor(70 + rand() * 115);
    bCtx.fillStyle = `rgba(${bShade}, ${bShade}, ${bShade}, 0.24)`;
    bCtx.beginPath();
    bCtx.arc(x, y, rad, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Subtle fractured ore veins (slightly smoother metallic roughness)
  for (let i = 0; i < 24; i++) {
    let vx = rand() * baseSize;
    let vy = rand() * baseSize;
    aCtx.strokeStyle = 'rgba(130, 140, 158, 0.26)';
    aCtx.lineWidth = 1.2 + rand() * 1.4;
    rCtx.strokeStyle = '#787878';
    rCtx.lineWidth = 2.0;
    bCtx.strokeStyle = '#383838';
    bCtx.lineWidth = 1.8;

    aCtx.beginPath();
    rCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(vx, vy);
    rCtx.moveTo(vx, vy);
    bCtx.moveTo(vx, vy);
    for (let s = 0; s < 5; s++) {
      vx += (rand() - 0.5) * 48;
      vy += (rand() - 0.5) * 48;
      aCtx.lineTo(vx, vy);
      rCtx.lineTo(vx, vy);
      bCtx.lineTo(vx, vy);
    }
    aCtx.stroke();
    rCtx.stroke();
    bCtx.stroke();
  }

  return {
    asteroidAlbedo: configureTexture(albedoCanvas, true, anisotropy),
    asteroidBump: configureTexture(bumpCanvas, false, anisotropy),
    asteroidRoughness: configureTexture(roughCanvas, false, anisotropy),
  };
}

function createRingGateTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2d3748';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#cbd5e1';
  for (let i = -size; i < size * 2; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 18, 0);
    ctx.lineTo(i + 18 - size, size);
    ctx.lineTo(i - size, size);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fillRect(0, 42, size, size - 84);

  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, size / 2 - 4, size, 8);

  return configureTexture(canvas, true, anisotropy, true);
}

function createCloudWispTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRandom(7331);

  ctx.clearRect(0, 0, w, h);
  for (let i = 0; i < 18; i++) {
    const px = w * (0.2 + rand() * 0.6);
    const py = h * (0.32 + rand() * 0.36);
    const rx = 28 + rand() * 52;
    const ry = 12 + rand() * 24;
    const grad = ctx.createRadialGradient(px, py, 2, px, py, rx);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    grad.addColorStop(0.45, 'rgba(232, 244, 255, 0.12)');
    grad.addColorStop(1, 'rgba(200, 224, 255, 0)');
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(1, ry / rx);
    ctx.translate(-px, -py);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft incandescent radial ember/explosion sprite texture (replaces blocky square confetti particles!).
 */
function createParticleGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 250, 235, 0.92)');
  grad.addColorStop(0.52, 'rgba(255, 220, 180, 0.38)');
  grad.addColorStop(0.82, 'rgba(255, 190, 140, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 180, 120, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTexturePack(
  maxAnisotropy: number,
  isLowEnd = false
): ProceduralTexturePack {
  const aniso = Math.min(maxAnisotropy, isLowEnd ? 2 : 8);
  const hull = createHullTextures(aniso, isLowEnd);
  const carbonAlbedo = createCarbonFiberTexture(aniso);
  const asteroid = createAsteroidTextures(aniso, isLowEnd);
  const ringAlbedo = createRingGateTexture(aniso);
  const cloudWisp = createCloudWispTexture();
  const particleGlow = createParticleGlowTexture();

  return {
    ...hull,
    carbonAlbedo,
    ...asteroid,
    ringAlbedo,
    cloudWisp,
    particleGlow,
    dispose() {
      hull.hullAlbedo.dispose();
      hull.hullBump.dispose();
      hull.hullRoughness.dispose();
      carbonAlbedo.dispose();
      asteroid.asteroidAlbedo.dispose();
      asteroid.asteroidBump.dispose();
      asteroid.asteroidRoughness.dispose();
      ringAlbedo.dispose();
      cloudWisp.dispose();
      particleGlow.dispose();
    },
  };
}
