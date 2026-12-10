import * as THREE from 'three';
import { ShipId } from './types';

interface LoftStation {
  z: number; // Longitudinal position (-Z = nose tip, +Z = exhaust tail)
  halfWidth: number;
  topY: number;
  botY: number;
  chineY: number; // Height of sharp stealth chine edge
  chineSharpness: number; // 0 = elliptical, 1 = crisp F-22 stealth diamond chine
  dorsalRidge: number; // Extra central spine ridge height
  twinBump: number; // Twin-nacelle separation bump near rear engines
}

/**
 * Generates a continuous, smooth-shaded, UV-mapped, multi-section lofted aerospace fuselage
 * BufferGeometry (blended wing-body stealth chine profile, zero boxy flat extrusions!).
 */
export function buildLoftedFuselageGeometry(shipId: ShipId): THREE.BufferGeometry {
  const isValkyrie = shipId === 'valkyrie';
  const isAegis = shipId === 'aegis';

  const wScale = isAegis ? 1.38 : isValkyrie ? 0.88 : 1.0;
  const hScale = isAegis ? 1.18 : isValkyrie ? 0.90 : 1.0;
  const lenScale = isValkyrie ? 1.10 : isAegis ? 0.94 : 1.0;

  // 19 sculpted aerospace stations from needle radome tip (-3.45) to serrated tail shroud (+2.05)
  const rawStations: LoftStation[] = [
    { z: -3.45, halfWidth: 0.012, topY: 0.005, botY: -0.010, chineY: -0.002, chineSharpness: 0.2, dorsalRidge: 0.0, twinBump: 0.0 },
    { z: -3.10, halfWidth: 0.085, topY: 0.055, botY: -0.055, chineY: -0.008, chineSharpness: 0.45, dorsalRidge: 0.01, twinBump: 0.0 },
    { z: -2.65, halfWidth: 0.19,  topY: 0.125, botY: -0.105, chineY: -0.012, chineSharpness: 0.65, dorsalRidge: 0.02, twinBump: 0.0 },
    { z: -2.15, halfWidth: 0.31,  topY: 0.195, botY: -0.155, chineY: -0.016, chineSharpness: 0.78, dorsalRidge: 0.03, twinBump: 0.0 },
    // Cockpit front coaming
    { z: -1.65, halfWidth: 0.42,  topY: 0.255, botY: -0.200, chineY: -0.020, chineSharpness: 0.85, dorsalRidge: 0.035, twinBump: 0.0 },
    // Cockpit mid-section (slight recessed saddle for flush bubble canopy)
    { z: -1.10, halfWidth: 0.56,  topY: 0.275, botY: -0.235, chineY: -0.022, chineSharpness: 0.88, dorsalRidge: 0.02, twinBump: 0.0 },
    { z: -0.55, halfWidth: 0.74,  topY: 0.295, botY: -0.255, chineY: -0.025, chineSharpness: 0.90, dorsalRidge: 0.03, twinBump: 0.02 },
    // Wing-root blended shoulder chines & twin engine humps begin
    { z:  0.00, halfWidth: 0.92,  topY: 0.345, botY: -0.265, chineY: -0.028, chineSharpness: 0.86, dorsalRidge: 0.055, twinBump: 0.05 },
    { z:  0.55, halfWidth: 0.96,  topY: 0.335, botY: -0.255, chineY: -0.025, chineSharpness: 0.82, dorsalRidge: 0.06, twinBump: 0.09 },
    { z:  1.10, halfWidth: 0.88,  topY: 0.295, botY: -0.235, chineY: -0.020, chineSharpness: 0.75, dorsalRidge: 0.045, twinBump: 0.12 },
    { z:  1.58, halfWidth: 0.74,  topY: 0.245, botY: -0.200, chineY: -0.015, chineSharpness: 0.65, dorsalRidge: 0.025, twinBump: 0.13 },
    { z:  1.92, halfWidth: 0.60,  topY: 0.195, botY: -0.165, chineY: -0.010, chineSharpness: 0.50, dorsalRidge: 0.01, twinBump: 0.11 },
    { z:  2.05, halfWidth: 0.48,  topY: 0.155, botY: -0.130, chineY: -0.006, chineSharpness: 0.40, dorsalRidge: 0.0, twinBump: 0.08 },
  ];

  // Subdivide longitudinally with smooth Catmull-like interpolation for ultra-clean highlights
  const stations: LoftStation[] = [];
  for (let i = 0; i < rawStations.length - 1; i++) {
    const a = rawStations[i];
    const b = rawStations[i + 1];
    const sub = i < 3 ? 2 : 2;
    for (let s = 0; s < sub; s++) {
      const t = s / sub;
      const st = t * t * (3 - 2 * t);
      stations.push({
        z: (a.z + (b.z - a.z) * t) * lenScale,
        halfWidth: (a.halfWidth + (b.halfWidth - a.halfWidth) * st) * wScale,
        topY: (a.topY + (b.topY - a.topY) * st) * hScale,
        botY: (a.botY + (b.botY - a.botY) * st) * hScale,
        chineY: (a.chineY + (b.chineY - a.chineY) * st) * hScale,
        chineSharpness: a.chineSharpness + (b.chineSharpness - a.chineSharpness) * st,
        dorsalRidge: (a.dorsalRidge + (b.dorsalRidge - a.dorsalRidge) * st) * hScale,
        twinBump: (a.twinBump + (b.twinBump - a.twinBump) * st) * hScale,
      });
    }
  }
  const last = rawStations[rawStations.length - 1];
  stations.push({
    z: last.z * lenScale,
    halfWidth: last.halfWidth * wScale,
    topY: last.topY * hScale,
    botY: last.botY * hScale,
    chineY: last.chineY * hScale,
    chineSharpness: last.chineSharpness,
    dorsalRidge: last.dorsalRidge * hScale,
    twinBump: last.twinBump * hScale,
  });

  const radialSegs = 28;
  const ringCount = stations.length;
  const vertCount = ringCount * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const st = stations[i];
    const vCoord = i / (ringCount - 1);

    for (let j = 0; j <= radialSegs; j++) {
      const uCoord = j / radialSegs;
      const angle = uCoord * Math.PI * 2; // 0 = +X chine, PI/2 = top spine, PI = -X chine, 3PI/2 = belly
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      const x = cosA * st.halfWidth;
      const absCos = Math.abs(cosA);

      let y = 0;
      if (sinA >= 0) {
        // Upper stealth dorsal shell with crisp chine edge + central dorsal spine + twin engine nacelles
        const power = 1.0 - st.chineSharpness * 0.36;
        const arch = Math.pow(Math.max(0, sinA), power);
        const spine = Math.pow(Math.max(0, sinA), 6.0) * st.dorsalRidge;
        // Twin engine fairing humps at ~45 deg off centerline
        const nacelleProfile = Math.exp(-Math.pow((absCos - 0.52) / 0.24, 2)) * Math.max(0, sinA);
        const valley = Math.exp(-Math.pow(absCos / 0.18, 2)) * st.twinBump * 0.45 * Math.max(0, sinA);
        y = st.chineY + (st.topY - st.chineY) * arch + spine + nacelleProfile * st.twinBump - valley;
      } else {
        // Flattened stealth ventral weapons-bay belly
        const negSin = Math.max(0, -sinA);
        const bellyCurve = Math.pow(negSin, 0.72);
        const nacelleBelly = Math.exp(-Math.pow((absCos - 0.52) / 0.26, 2)) * negSin * st.twinBump * 0.55;
        y = st.chineY + (st.botY - st.chineY) * bellyCurve - nacelleBelly;
      }

      const idx = i * (radialSegs + 1) + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = st.z;

      // Clean planar-cylindrical UVs tuned so aerospace panel lines flow naturally along fuselage!
      uvs[idx * 2] = uCoord * 2.0;
      uvs[idx * 2 + 1] = vCoord * 2.2;
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * (radialSegs + 1) + j;
      const b = (i + 1) * (radialSegs + 1) + j;
      const c = (i + 1) * (radialSegs + 1) + (j + 1);
      const d = i * (radialSegs + 1) + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Close rear exhaust bulkhead cap cleanly
  const rearCenterIdx = vertCount;
  const fullPositions = new Float32Array((vertCount + 2) * 3);
  const fullUvs = new Float32Array((vertCount + 2) * 2);
  fullPositions.set(positions);
  fullUvs.set(uvs);

  // Nose tip cap vertex
  fullPositions[rearCenterIdx * 3] = 0;
  fullPositions[rearCenterIdx * 3 + 1] = 0;
  fullPositions[rearCenterIdx * 3 + 2] = stations[0].z - 0.08;
  fullUvs[rearCenterIdx * 2] = 0.5;
  fullUvs[rearCenterIdx * 2 + 1] = 0;

  // Rear center cap vertex
  const tailCenterIdx = vertCount + 1;
  fullPositions[tailCenterIdx * 3] = 0;
  fullPositions[tailCenterIdx * 3 + 1] = 0;
  fullPositions[tailCenterIdx * 3 + 2] = stations[ringCount - 1].z;
  fullUvs[tailCenterIdx * 2] = 0.5;
  fullUvs[tailCenterIdx * 2 + 1] = 1;

  for (let j = 0; j < radialSegs; j++) {
    indices.push(rearCenterIdx, j, j + 1);
    const lastRing = (ringCount - 1) * (radialSegs + 1);
    indices.push(tailCenterIdx, lastRing + j + 1, lastRing + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(fullPositions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(fullUvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export interface WingPlanform {
  rootX: number;
  tipX: number;
  rootLeadZ: number;
  rootTrailZ: number;
  tipLeadZ: number;
  tipTrailZ: number;
  rootThick: number;
  tipThick: number;
  dihedralY: number; // Slight upward or downward gull angle at tip
}

/**
 * Generates a true cambered NACA-style supersonic airfoil swept wing BufferGeometry
 * (tapered smoothly from blended thick root to razor stealth wingtip, mirrored cleanly for left/right!).
 */
export function buildAirfoilWingGeometry(
  planform: WingPlanform,
  side: 1 | -1
): THREE.BufferGeometry {
  const spanSegs = 10;
  const chordSegs = 14; // Points around closed airfoil loop (top trailing -> leading -> bottom trailing)
  const ringVerts = chordSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s <= spanSegs; s++) {
    const t = s / spanSegs;
    const x = (planform.rootX + (planform.tipX - planform.rootX) * t) * side;
    const leadZ = planform.rootLeadZ + (planform.tipLeadZ - planform.rootLeadZ) * t;
    const trailZ = planform.rootTrailZ + (planform.tipTrailZ - planform.rootTrailZ) * t;
    const chord = Math.max(0.15, trailZ - leadZ);
    const thick = planform.rootThick + (planform.tipThick - planform.rootThick) * Math.pow(t, 0.85);
    const yOffset = planform.dihedralY * Math.pow(t, 1.15);

    for (let c = 0; c <= chordSegs; c++) {
      // Parametric angle around NACA diamond-cambered airfoil:
      // 0 = trailing edge, 0.5 = sharp leading edge, 1.0 = trailing edge
      const u = c / chordSegs;
      const theta = u * Math.PI * 2;
      // xChord: 0 at leading edge, 1 at trailing edge
      const xChord = 0.5 * (1 + Math.cos(theta));
      const isUpper = Math.sin(theta) >= 0;

      // Supersonic stealth diamond-cambered NACA thickness distribution
      const yt =
        thick *
        (1.48 * Math.sqrt(Math.max(0.0001, xChord)) -
          0.63 * xChord -
          0.85 * xChord * xChord);
      const camber = thick * 0.14 * Math.sin(Math.PI * xChord);
      const y = yOffset + camber + (isUpper ? Math.max(0.004, yt) : -Math.max(0.003, yt * 0.65));
      const z = leadZ + xChord * chord;

      positions.push(x, y, z);
      uvs.push(t * 1.4, xChord * 1.4);
    }
  }

  for (let s = 0; s < spanSegs; s++) {
    for (let c = 0; c < chordSegs; c++) {
      const a = s * ringVerts + c;
      const b = (s + 1) * ringVerts + c;
      const d = (s + 1) * ringVerts + (c + 1);
      const e = s * ringVerts + (c + 1);
      if (side === 1) {
        indices.push(a, b, e);
        indices.push(b, d, e);
      } else {
        indices.push(a, e, b);
        indices.push(b, e, d);
      }
    }
  }

  // Cap the wingtip cleanly
  const tipStart = spanSegs * ringVerts;
  const tipCenterIndex = positions.length / 3;
  const tipX = planform.tipX * side;
  const tipMidZ = (planform.tipLeadZ + planform.tipTrailZ) * 0.5;
  positions.push(tipX, planform.dihedralY, tipMidZ);
  uvs.push(1.4, 0.5);

  for (let c = 0; c < chordSegs; c++) {
    if (side === 1) {
      indices.push(tipCenterIndex, tipStart + c, tipStart + c + 1);
    } else {
      indices.push(tipCenterIndex, tipStart + c + 1, tipStart + c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a sculpted sleek aerodynamic teardrop canopy glass shell
 * (flush front windscreen taper -> curved apex -> smooth dorsal fairing merge).
 */
export function buildSculptedCanopyGeometry(shipId: ShipId): THREE.BufferGeometry {
  const isAegis = shipId === 'aegis';
  const length = isAegis ? 1.75 : 1.98;
  const maxHalfW = isAegis ? 0.36 : 0.285;
  const maxH = isAegis ? 0.28 : 0.25;

  const segsZ = 18;
  const segsArc = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segsZ; i++) {
    const t = i / segsZ; // 0 = front windscreen base, 1 = rear fairing merge
    const z = -1.78 + t * length;
    // Asymmetric teardrop profile peaking around t = 0.36 (classic F-22 fighter canopy!)
    const profile = Math.sin(Math.pow(t, 0.78) * Math.PI);
    const w = maxHalfW * Math.pow(Math.max(0, profile), 0.72);
    const h = maxH * Math.pow(Math.max(0, profile), 0.85);
    const baseY = 0.22 + (1 - Math.abs(t - 0.45)) * 0.03;

    for (let j = 0; j <= segsArc; j++) {
      const u = j / segsArc;
      const phi = u * Math.PI; // 0 = +X sill, PI/2 = apex, PI = -X sill
      const x = Math.cos(phi) * w;
      const y = baseY + Math.sin(phi) * h;
      positions.push(x, y, z);
      uvs.push(u, t);
    }
  }

  const stride = segsArc + 1;
  for (let i = 0; i < segsZ; i++) {
    for (let j = 0; j < segsArc; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a sleek conformal aerodynamic teardrop forcefield shell for the Aegis Shield
 * (wraps tightly around nose, wings, and twin tails instead of looking like a round soap bubble!).
 */
export function buildConformalShieldGeometry(shipId: ShipId): THREE.BufferGeometry {
  const isAegis = shipId === 'aegis';
  const radiusX = isAegis ? 3.65 : 3.32;
  const radiusY = isAegis ? 1.58 : 1.42;
  const radiusZ = isAegis ? 4.55 : 4.82;

  const geo = new THREE.SphereGeometry(1, 36, 24);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);

    // Taper smoothly toward the fighter nose (-Z) and flare slightly over the swept wings (+Z)
    const noseTaper = nz < 0 ? 1.0 - Math.pow(-nz, 1.65) * 0.44 : 1.0 + nz * 0.08;
    const x = nx * radiusX * noseTaper;
    const y = ny * radiusY * (0.85 + 0.15 * (1 - Math.abs(nz)));
    const z = nz * radiusZ - 0.52;
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a high-detail craggy multi-octave Voronoi/ridged displaced metallic asteroid geometry
 * (zero painted flat circles — real 3D recessed impact craters & jagged volcanic ridges!).
 */
export function buildSculptedAsteroidGeometry(seed: number, detail = 3): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = geo.attributes.position;

  // Deterministic seeded craters
  let s = seed >>> 0;
  const rand = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0xffffffff;
  };

  const craters: { dir: THREE.Vector3; radius: number; depth: number }[] = [];
  for (let c = 0; c < 11; c++) {
    const u = rand();
    const v = rand();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    craters.push({
      dir: new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta)
      ),
      radius: 0.24 + rand() * 0.34,
      depth: 0.14 + rand() * 0.16,
    });
  }

  const stretchX = 0.85 + rand() * 0.35;
  const stretchY = 0.78 + rand() * 0.32;
  const stretchZ = 0.88 + rand() * 0.36;
  const phaseA = rand() * 10;
  const phaseB = rand() * 10;

  const dir = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    dir.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();

    // Multi-frequency rocky crag displacement
    const w1 = Math.sin(dir.x * 3.1 + phaseA) * Math.cos(dir.y * 2.7 + phaseB) * Math.sin(dir.z * 3.3);
    const w2 = Math.abs(Math.sin(dir.x * 6.4 - dir.z * 5.2 + phaseB) * Math.cos(dir.y * 6.1 + phaseA));
    const w3 = Math.sin(dir.x * 12.5 + dir.y * 11.2 - dir.z * 13.1) * 0.04;
    let r = 0.92 + w1 * 0.18 + (1 - w2) * 0.11 + w3;

    // Carve real 3D recessed impact craters with raised outer ejecta rims!
    for (let c = 0; c < craters.length; c++) {
      const cr = craters[c];
      const d = dir.distanceTo(cr.dir);
      if (d < cr.radius * 1.35) {
        const nd = d / cr.radius;
        if (nd < 1.0) {
          // Smooth concave crater bowl
          const bowl = (1 - nd * nd) * cr.depth;
          r -= bowl;
        } else {
          // Subtle raised impact ejecta rim
          const rimT = (nd - 1.0) / 0.35;
          r += Math.sin(rimT * Math.PI) * cr.depth * 0.28;
        }
      }
    }

    pos.setXYZ(i, dir.x * r * stretchX, dir.y * r * stretchY, dir.z * r * stretchZ);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}
