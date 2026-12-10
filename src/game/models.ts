import * as THREE from 'three';
import { PickupKind, ShipId } from './types';
import { getShipSpec } from './progression';
import { ProceduralTexturePack } from './textures';
import {
  buildAirfoilWingGeometry,
  buildConformalShieldGeometry,
  buildLoftedFuselageGeometry,
  buildSculptedAsteroidGeometry,
  buildSculptedCanopyGeometry,
  WingPlanform,
} from './aircraftGeometry';

export interface InterceptorRig {
  shipId: ShipId;
  root: THREE.Group;
  hullMaterials: THREE.MeshStandardMaterial[];
  hullMainMaterial: THREE.MeshPhysicalMaterial;
  elevonLeft: THREE.Mesh;
  elevonRight: THREE.Mesh;
  rudderLeft: THREE.Mesh;
  rudderRight: THREE.Mesh;
  muzzleFlashes: THREE.Mesh[];
  muzzleLight: THREE.PointLight;
  afterburners: THREE.Group[];
  afterburnerMaterial: THREE.ShaderMaterial;
  contrailLeft: THREE.Mesh;
  contrailRight: THREE.Mesh;
  contrailMat: THREE.MeshBasicMaterial;
  shieldGroup: THREE.Group;
  shieldMesh: THREE.Mesh;
  shieldMaterial: THREE.ShaderMaterial;
  shieldRingMesh: THREE.Mesh;
  shieldRingMat: THREE.MeshBasicMaterial;
  engineLight: THREE.PointLight;
  dispose: () => void;
}

/**
 * Volumetric Mach-Diamond Jet Afterburner Plume Shader.
 * Renders glowing incandescent shock diamonds inside an ionized translucent plasma sheath
 * with animated turbulence and soft edges (replaces solid opaque paper cones!).
 */
function createAfterburnerPlumeMaterial(engineHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColorOuter: { value: new THREE.Color(engineHex) },
      uColorCore: { value: new THREE.Color('#fff7e6') },
      uBoost: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      uniform float uTime;
      uniform vec3 uColorOuter;
      uniform vec3 uColorCore;
      uniform float uBoost;

      void main() {
        // vUv.y = 0 at exhaust nozzle throat, 1 at plume tail tip
        float axial = clamp(vUv.y, 0.0, 1.0);
        float facing = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float edgeSoft = pow(facing, 1.25);

        // Pulsing Mach shock diamonds spaced along exhaust axis
        float shockWave = sin((axial * 24.0 - uTime * 38.0)) * 0.5 + 0.5;
        float diamonds = pow(shockWave, 4.5) * exp(-axial * 2.1);

        // Fast plasma exhaust flutter
        float flutter = 0.86 + 0.14 * sin(uTime * 52.0 + axial * 18.0 + vUv.x * 12.56);
        float nozzleHot = exp(-axial * 5.2);
        float tailFade = smoothstep(1.0, 0.06, axial);
        float tipPinch = smoothstep(0.0, 0.05, axial);

        vec3 plasmaCol = mix(uColorOuter, uColorCore, clamp(nozzleHot * 0.9 + diamonds * 0.85, 0.0, 1.0));
        float intensity = (0.35 + nozzleHot * 0.95 + diamonds * 0.82) * tailFade * tipPinch * edgeSoft * flutter * uBoost;
        float alpha = clamp(intensity * 0.88, 0.0, 0.94);

        if (alpha < 0.01) discard;
        gl_FragColor = vec4(plasmaCol * (1.15 + diamonds * 0.65), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Conformal Reactive 3D Hex-Lattice Fresnel Aegis Force-Field Shader.
 * - Crystal clear over the sculpted aircraft body so every curve & cockpit detail stays sharp
 * - Electric cyan-sapphire Fresnel rim + hexagonal energy cells + subtle prismatic edge dispersion
 * - Localized 3D spherical impact shockwave ripple radiating from exact impact vector
 */
function createAegisShieldMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uColorPrimary: { value: new THREE.Color('#0ea5e9') },
      uColorRim: { value: new THREE.Color('#7dd3fc') },
      uExpiring: { value: 0 },
      uImpact: { value: 0 },
      uImpactPos: { value: new THREE.Vector3(0, 0, -1) },
      uImpactAge: { value: 10.0 },
      uOpacity: { value: 1 },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vNormLocal;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        vLocalPos = position;
        vNormLocal = normalize(position);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      varying vec3 vLocalPos;
      varying vec3 vNormLocal;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      uniform float uTime;
      uniform vec3 uColorPrimary;
      uniform vec3 uColorRim;
      uniform float uExpiring;
      uniform float uImpact;
      uniform vec3 uImpactPos;
      uniform float uImpactAge;
      uniform float uOpacity;

      float hexDist(vec2 p) {
        p = abs(p);
        float c = dot(p, vec2(0.5, 0.8660254));
        return max(c, p.x);
      }

      vec2 hexGrid(vec2 uv) {
        vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 a = mod(uv, r) - h;
        vec2 b = mod(uv - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float edgeDist = 0.5 - hexDist(gv);
        vec2 id = uv - gv;
        float cellRand = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5453);
        return vec2(edgeDist, cellRand);
      }

      void main() {
        vec3 n = normalize(vWorldNormal);
        vec3 v = normalize(vViewDir);
        float ndotv = clamp(abs(dot(n, v)), 0.0, 1.0);

        float fresnelSoft = pow(1.0 - ndotv, 2.45);
        float fresnelSharp = pow(1.0 - ndotv, 5.0);

        vec3 ap = abs(vNormLocal);
        vec3 weights = pow(ap, vec3(4.0));
        weights /= (weights.x + weights.y + weights.z + 0.0001);

        float scale = 3.2;
        vec2 hxYZ = hexGrid(vLocalPos.yz * scale);
        vec2 hxXZ = hexGrid(vLocalPos.xz * scale);
        vec2 hxXY = hexGrid(vLocalPos.xy * scale);

        float edgeDist = hxYZ.x * weights.x + hxXZ.x * weights.y + hxXY.x * weights.z;
        float cellId = hxYZ.y * weights.x + hxXZ.y * weights.y + hxXY.y * weights.z;

        float hexLine = 1.0 - smoothstep(0.018, 0.068, edgeDist);

        float waveCoord = vLocalPos.z * 1.15 - uTime * 3.9;
        float scanWave = pow(max(0.0, sin(waveCoord)), 7.0);

        float impactRipple = 0.0;
        float impactHotspot = 0.0;
        if (uImpactAge < 1.15) {
          float angDist = acos(clamp(dot(vNormLocal, normalize(uImpactPos)), -1.0, 1.0));
          float ringRadius = uImpactAge * 2.85;
          float fade = exp(-uImpactAge * 2.4);
          impactRipple = exp(-pow((angDist - ringRadius) * 6.5, 2.0)) * fade;
          impactHotspot = exp(-angDist * 3.8) * exp(-uImpactAge * 4.5);
        }

        float cellPulse = 0.5 + 0.5 * sin(uTime * 4.6 + cellId * 21.0);
        float cellFill = smoothstep(0.58, 0.96, cellPulse) *
          (fresnelSoft * 0.32 + scanWave * 0.18 + impactRipple * 0.85 + impactHotspot * 0.75);

        vec3 warnCol = vec3(1.0, 0.56, 0.14);
        vec3 warnRim = vec3(1.0, 0.88, 0.62);
        vec3 baseCol = mix(uColorPrimary, warnCol, uExpiring);
        vec3 rimCol = mix(uColorRim, warnRim, uExpiring);

        float expirePulse = 1.0 - uExpiring * (0.26 * (0.5 + 0.5 * sin(uTime * 15.0)));

        float hexVisibility = clamp(
          fresnelSoft * 1.12 + scanWave * 0.40 + impactRipple * 1.35 + impactHotspot * 0.95 + uImpact * 0.45,
          0.0,
          1.45
        );

        float intensity =
          fresnelSharp * 0.76 +
          fresnelSoft * 0.08 +
          hexLine * hexVisibility * 0.72 +
          cellFill * 0.26 +
          impactRipple * 0.76 +
          impactHotspot * 0.58;

        vec3 finalCol = mix(
          baseCol,
          rimCol,
          clamp(fresnelSharp * 0.75 + scanWave * 0.30 + impactRipple * 0.65 + impactHotspot * 0.75, 0.0, 1.0)
        );
        float alpha = clamp(intensity * expirePulse * uOpacity, 0.0, 0.66);

        if (alpha < 0.015) discard;
        gl_FragColor = vec4(finalCol * (0.90 + impactRipple * 0.34 + impactHotspot * 0.28), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Builds one of 3 AAA sculpted 5th-generation lofted orbital stealth fighters:
 * - 'kestrel' : VX-9 Kestrel (Sculpted Blended-Wing-Body Stealth Delta Interceptor)
 * - 'valkyrie': F-42 Valkyrie (Aggressive Forward-Swept High-Agility Strike Fighter)
 * - 'aegis'   : A-17 Aegis Heavy (Wide Armored Triple-Engine Triple-Rail Gunship)
 */
export function buildInterceptorModel(
  textures: ProceduralTexturePack,
  shipId: ShipId = 'kestrel'
): InterceptorRig {
  const spec = getShipSpec(shipId);
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // 1. Calibrated 5th-Gen Radar-Absorbent Satin Titanium PBR Hull Material
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(spec.hullColor),
    map: textures.hullAlbedo,
    bumpMap: textures.hullBump,
    bumpScale: 0.042,
    roughnessMap: textures.hullRoughness,
    roughness: 0.56,
    metalness: 0.52,
    clearcoat: 0.14,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.52,
  });

  // Woven carbon-fiber composite material (radome, intakes, leading edges, tail fins)
  const darkCarbonMat = new THREE.MeshStandardMaterial({
    color: 0x161f2e,
    map: textures.carbonAlbedo,
    roughness: 0.68,
    metalness: 0.36,
    envMapIntensity: 0.44,
  });

  // Brushed heat-blued titanium exhaust nozzle & weapon barrel metal
  const nozzleMetalMat = new THREE.MeshStandardMaterial({
    color: 0x2a3548,
    roughness: 0.26,
    metalness: 0.90,
    envMapIntensity: 0.72,
  });

  const heatBlueMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d6b,
    emissive: 0x1e3a5f,
    emissiveIntensity: 0.22,
    roughness: 0.22,
    metalness: 0.94,
    envMapIntensity: 0.85,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.accentColor),
    emissive: new THREE.Color(spec.accentColor),
    emissiveIntensity: 0.26,
    roughness: 0.34,
    metalness: 0.48,
    envMapIntensity: 0.55,
  });

  const missileBodyMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4f0,
    roughness: 0.38,
    metalness: 0.35,
  });

  // Sculpted reflective aerospace gold/sapphire polycarbonate teardrop canopy glass
  const canopyGlassMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(spec.canopyTint).multiplyScalar(0.36),
    emissive: new THREE.Color(spec.canopyTint),
    emissiveIntensity: 0.14,
    roughness: 0.08,
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.74,
    envMapIntensity: 1.15,
  });

  const avionicsMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(spec.engineColor),
  });

  const gunCoilMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
  });

  const muzzleMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  materials.push(
    hullMat,
    darkCarbonMat,
    nozzleMetalMat,
    heatBlueMat,
    accentMat,
    missileBodyMat,
    canopyGlassMat,
    avionicsMat,
    gunCoilMat,
    muzzleMat
  );

  // 2. Sculpted Lofted Blended-Wing-Body Fuselage (ZERO boxy flat walls!)
  const fuselageGeo = buildLoftedFuselageGeometry(shipId);
  geometries.push(fuselageGeo);
  const fuselageMesh = new THREE.Mesh(fuselageGeo, hullMat);
  fuselageMesh.castShadow = true;
  fuselageMesh.receiveShadow = true;
  root.add(fuselageMesh);

  // Sleek carbon-fiber radome tip collar & precision pitot sensor probe
  const noseScaleZ = shipId === 'valkyrie' ? 1.10 : shipId === 'aegis' ? 0.94 : 1.0;
  const radomeGeo = new THREE.ConeGeometry(shipId === 'aegis' ? 0.24 : 0.18, 0.95, 16);
  radomeGeo.rotateX(-Math.PI / 2);
  radomeGeo.scale(1.15, 0.68, 1);
  geometries.push(radomeGeo);
  const radomeMesh = new THREE.Mesh(radomeGeo, darkCarbonMat);
  radomeMesh.position.set(0, -0.004, -3.12 * noseScaleZ);
  root.add(radomeMesh);

  const pitotGeo = new THREE.CylinderGeometry(0.011, 0.024, 0.56, 8);
  pitotGeo.rotateX(Math.PI / 2);
  geometries.push(pitotGeo);
  const pitot = new THREE.Mesh(pitotGeo, nozzleMetalMat);
  pitot.position.set(0, -0.004, -3.72 * noseScaleZ);
  root.add(pitot);

  // 3. Detailed Interior Cockpit Tub + Ejection Seat + Pilot Helmet + Holographic HUD + Teardrop Glass Canopy
  const tubGeo = new THREE.BoxGeometry(0.44, 0.14, 1.38);
  const seatGeo = new THREE.BoxGeometry(0.24, 0.24, 0.22);
  const helmetGeo = new THREE.SphereGeometry(0.105, 12, 10);
  const hudGlassGeo = new THREE.PlaneGeometry(0.22, 0.13);
  const canopyGeo = buildSculptedCanopyGeometry(shipId);
  const canopyBowGeo = new THREE.TorusGeometry(shipId === 'aegis' ? 0.34 : 0.275, 0.016, 8, 22, Math.PI);
  canopyBowGeo.scale(1.0, 0.78, 1.0);
  geometries.push(tubGeo, seatGeo, helmetGeo, hudGlassGeo, canopyGeo, canopyBowGeo);

  const cockpitTub = new THREE.Mesh(tubGeo, darkCarbonMat);
  cockpitTub.position.set(0, 0.22, -0.84);
  root.add(cockpitTub);

  const pilotSeat = new THREE.Mesh(seatGeo, nozzleMetalMat);
  pilotSeat.position.set(0, 0.30, -0.64);
  pilotSeat.rotation.x = -0.22;
  root.add(pilotSeat);

  const pilotHelmet = new THREE.Mesh(helmetGeo, missileBodyMat);
  pilotHelmet.position.set(0, 0.37, -0.74);
  root.add(pilotHelmet);

  const hudConsole = new THREE.Mesh(hudGlassGeo, avionicsMat);
  hudConsole.position.set(0, 0.33, -1.24);
  hudConsole.rotation.x = -0.35;
  root.add(hudConsole);

  const canopyBow = new THREE.Mesh(canopyBowGeo, darkCarbonMat);
  canopyBow.position.set(0, 0.245, -1.04);
  root.add(canopyBow);

  const canopyMesh = new THREE.Mesh(canopyGeo, canopyGlassMat);
  canopyMesh.renderOrder = 3;
  root.add(canopyMesh);

  // 4. Twin Sculpted Supersonic S-Duct Side Air Intakes with Carbon Splitter Lips
  const intakeOuterGeo = new THREE.BoxGeometry(0.36, 0.28, 1.55);
  const intakeMouthGeo = new THREE.PlaneGeometry(0.26, 0.20);
  const intakeLipGeo = new THREE.BoxGeometry(0.40, 0.04, 0.42);
  geometries.push(intakeOuterGeo, intakeMouthGeo, intakeLipGeo);
  const intakeDarkMat = new THREE.MeshBasicMaterial({ color: 0x05080f });
  materials.push(intakeDarkMat);

  const intakeX = shipId === 'aegis' ? 0.94 : shipId === 'valkyrie' ? 0.62 : 0.70;
  for (const s of [-1, 1]) {
    const intake = new THREE.Mesh(intakeOuterGeo, hullMat);
    intake.position.set(s * intakeX, -0.06, -0.18);
    intake.rotation.y = s * -0.10;
    root.add(intake);

    const lip = new THREE.Mesh(intakeLipGeo, darkCarbonMat);
    lip.position.set(s * (intakeX + 0.02), 0.08, -0.88);
    lip.rotation.y = s * -0.12;
    root.add(lip);

    const mouth = new THREE.Mesh(intakeMouthGeo, intakeDarkMat);
    mouth.position.set(s * (intakeX + 0.03), -0.06, -0.96);
    mouth.rotation.y = Math.PI + s * -0.10;
    root.add(mouth);
  }

  // 5. True Cambered NACA Airfoil Swept Main Wings (Unique silhouettes per craft!)
  const wingPlanform: WingPlanform =
    shipId === 'valkyrie'
      ? {
          // Aggressive forward-swept razor striker wings
          rootX: 0.62,
          tipX: 2.86,
          rootLeadZ: -0.05,
          rootTrailZ: 1.48,
          tipLeadZ: -0.82,
          tipTrailZ: -0.12,
          rootThick: 0.145,
          tipThick: 0.038,
          dihedralY: 0.08,
        }
      : shipId === 'aegis'
      ? {
          // Broad armored gull-wing gunship wings
          rootX: 0.88,
          tipX: 3.12,
          rootLeadZ: -0.78,
          rootTrailZ: 1.56,
          tipLeadZ: 0.22,
          tipTrailZ: 1.44,
          rootThick: 0.19,
          tipThick: 0.06,
          dihedralY: -0.12,
        }
      : {
          // F-22 / Stealth orbital delta swept wings
          rootX: 0.68,
          tipX: 2.82,
          rootLeadZ: -0.72,
          rootTrailZ: 1.46,
          tipLeadZ: 0.68,
          tipTrailZ: 1.46,
          rootThick: 0.16,
          tipThick: 0.042,
          dihedralY: -0.04,
        };

  const rightWingGeo = buildAirfoilWingGeometry(wingPlanform, 1);
  const leftWingGeo = buildAirfoilWingGeometry(wingPlanform, -1);
  geometries.push(rightWingGeo, leftWingGeo);

  const rightWing = new THREE.Mesh(rightWingGeo, hullMat);
  rightWing.position.set(0, -0.02, 0);
  rightWing.castShadow = true;
  rightWing.receiveShadow = true;
  root.add(rightWing);

  const leftWing = new THREE.Mesh(leftWingGeo, hullMat);
  leftWing.position.set(0, -0.02, 0);
  leftWing.castShadow = true;
  leftWing.receiveShadow = true;
  root.add(leftWing);

  // 6. Articulated Animated Wing Elevons / Ailerons
  const elevonGeo = new THREE.BoxGeometry(1.18, 0.045, 0.30);
  elevonGeo.translate(0, 0, 0.15);
  geometries.push(elevonGeo);

  const elevonY = -0.025;
  const elevonZ = shipId === 'valkyrie' ? 0.56 : 1.38;
  const elevonX = shipId === 'aegis' ? 1.88 : 1.66;

  const elevonRight = new THREE.Mesh(elevonGeo, darkCarbonMat);
  elevonRight.position.set(elevonX, elevonY, elevonZ);
  root.add(elevonRight);

  const elevonLeft = new THREE.Mesh(elevonGeo, darkCarbonMat);
  elevonLeft.position.set(-elevonX, elevonY, elevonZ);
  root.add(elevonLeft);

  // 7. Sculpted Airfoil Forward Canards
  const canardPlanform: WingPlanform = {
    rootX: shipId === 'aegis' ? 0.44 : 0.34,
    tipX: shipId === 'valkyrie' ? 1.34 : 1.16,
    rootLeadZ: -1.78,
    rootTrailZ: -1.16,
    tipLeadZ: -1.14,
    tipTrailZ: -0.84,
    rootThick: 0.065,
    tipThick: 0.024,
    dihedralY: 0.05,
  };
  const rightCanardGeo = buildAirfoilWingGeometry(canardPlanform, 1);
  const leftCanardGeo = buildAirfoilWingGeometry(canardPlanform, -1);
  geometries.push(rightCanardGeo, leftCanardGeo);
  root.add(new THREE.Mesh(rightCanardGeo, darkCarbonMat));
  root.add(new THREE.Mesh(leftCanardGeo, darkCarbonMat));

  // 8. Twin Canted Stealth Vertical Stabilizers + Articulated Animated Rudders
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.08, 0);
  finShape.lineTo(0.46, 0.86);
  finShape.lineTo(-0.08, 0.86);
  finShape.closePath();

  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  finGeo.rotateY(Math.PI / 2);
  geometries.push(finGeo);

  const finOffset = shipId === 'aegis' ? 0.88 : 0.62;
  const rightFin = new THREE.Mesh(finGeo, darkCarbonMat);
  rightFin.position.set(finOffset, 0.16, 1.72);
  rightFin.rotation.z = -0.36;
  root.add(rightFin);

  const leftFin = new THREE.Mesh(finGeo, darkCarbonMat);
  leftFin.position.set(-finOffset, 0.16, 1.72);
  leftFin.rotation.z = 0.36;
  root.add(leftFin);

  const rudderGeo = new THREE.BoxGeometry(0.036, 0.66, 0.24);
  rudderGeo.translate(0, 0, 0.12);
  geometries.push(rudderGeo);

  const rudderRight = new THREE.Mesh(rudderGeo, accentMat);
  rudderRight.position.set(finOffset + 0.15, 0.50, 1.84);
  rudderRight.rotation.z = -0.36;
  root.add(rudderRight);

  const rudderLeft = new THREE.Mesh(rudderGeo, accentMat);
  rudderLeft.position.set(-(finOffset + 0.15), 0.50, 1.84);
  rudderLeft.rotation.z = 0.36;
  root.add(rudderLeft);

  // Dorsal tactical avionics spine strip & heat-vent fairing
  const spineGeo = new THREE.BoxGeometry(0.18, 0.045, 1.48);
  geometries.push(spineGeo);
  const spine = new THREE.Mesh(spineGeo, avionicsMat);
  spine.position.set(0, 0.355, 0.68);
  root.add(spine);

  // 9. Under-Wing Plasma Railgun Pods + Mounted Homing Missiles on Wingtip Rails!
  const barrelGeo = new THREE.CylinderGeometry(0.042, 0.056, 1.42, 10);
  barrelGeo.rotateX(Math.PI / 2);
  const gunShroudGeo = new THREE.BoxGeometry(0.16, 0.12, 0.85);
  const coilGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.18, 10);
  coilGeo.rotateX(Math.PI / 2);
  const flashGeo = new THREE.ConeGeometry(0.18, 0.95, 8);
  flashGeo.rotateX(-Math.PI / 2);
  const missileBodyGeo = new THREE.CylinderGeometry(0.042, 0.042, 1.15, 8);
  missileBodyGeo.rotateX(Math.PI / 2);
  const missileTipGeo = new THREE.ConeGeometry(0.042, 0.20, 8);
  missileTipGeo.rotateX(-Math.PI / 2);
  geometries.push(barrelGeo, gunShroudGeo, coilGeo, flashGeo, missileBodyGeo, missileTipGeo);

  const gunXPositions = shipId === 'aegis' ? [-1.52, 0, 1.52] : [-1.22, 1.22];
  const muzzleFlashes: THREE.Mesh[] = [];
  for (const gx of gunXPositions) {
    const gy = gx === 0 ? -0.26 : -0.15;
    const gz = gx === 0 ? -1.45 : -0.45;
    const barrel = new THREE.Mesh(barrelGeo, nozzleMetalMat);
    barrel.position.set(gx, gy, gz);
    root.add(barrel);

    const shroud = new THREE.Mesh(gunShroudGeo, darkCarbonMat);
    shroud.position.set(gx, gy + 0.03, gz + 0.18);
    root.add(shroud);

    const coil = new THREE.Mesh(coilGeo, gunCoilMat);
    coil.position.set(gx, gy, gz - 0.50);
    root.add(coil);

    const flash = new THREE.Mesh(flashGeo, muzzleMat);
    flash.position.set(gx, gy, gz - 1.15);
    flash.visible = false;
    root.add(flash);
    muzzleFlashes.push(flash);
  }

  // Dynamic muzzle flash point light illuminating wings & fuselage during cannon bursts!
  const muzzleLight = new THREE.PointLight(0x38bdf8, 0, 12, 2);
  muzzleLight.position.set(0, -0.15, -1.9);
  root.add(muzzleLight);

  // Visible sleek wingtip AIM-9X/Orbital Homing Missiles mounted on underwing pylons
  const mPylonX = shipId === 'aegis' ? 2.42 : 2.12;
  const mPylonZ = shipId === 'valkyrie' ? -0.18 : 0.62;
  for (const s of [-1, 1]) {
    const mGroup = new THREE.Group();
    mGroup.position.set(s * mPylonX, -0.11, mPylonZ);
    mGroup.add(new THREE.Mesh(missileBodyGeo, missileBodyMat));
    const tip = new THREE.Mesh(missileTipGeo, darkCarbonMat);
    tip.position.z = -0.67;
    mGroup.add(tip);
    root.add(mGroup);
  }

  // 10. Wingtip Navigation Strobe Lights + Aerodynamic Wingtip Contrails
  const navGeo = new THREE.SphereGeometry(0.055, 8, 8);
  const redNavMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
  const greenNavMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
  const contrailGeo = new THREE.PlaneGeometry(0.075, 4.8);
  contrailGeo.rotateX(Math.PI / 2);
  contrailGeo.translate(0, 0, 2.4);
  const contrailMat = new THREE.MeshBasicMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.26,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  geometries.push(navGeo, contrailGeo);
  materials.push(redNavMat, greenNavMat, contrailMat);

  const tipX = wingPlanform.tipX - 0.04;
  const tipZ = (wingPlanform.tipLeadZ + wingPlanform.tipTrailZ) * 0.5;
  const tipY = wingPlanform.dihedralY - 0.01;

  const leftNav = new THREE.Mesh(navGeo, redNavMat);
  leftNav.position.set(-tipX, tipY, tipZ);
  root.add(leftNav);
  const rightNav = new THREE.Mesh(navGeo, greenNavMat);
  rightNav.position.set(tipX, tipY, tipZ);
  root.add(rightNav);

  const contrailLeft = new THREE.Mesh(contrailGeo, contrailMat);
  contrailLeft.position.set(-tipX, tipY, tipZ);
  root.add(contrailLeft);
  const contrailRight = new THREE.Mesh(contrailGeo, contrailMat);
  contrailRight.position.set(tipX, tipY, tipZ);
  root.add(contrailRight);

  // 11. Serrated Heat-Blued Titanium Exhaust Nozzles + Volumetric Mach-Diamond Afterburner Shader
  const nozzleOuterGeo = new THREE.CylinderGeometry(0.27, 0.21, 0.52, 16, 1, true);
  nozzleOuterGeo.rotateX(Math.PI / 2);
  const nozzleRingGeo = new THREE.TorusGeometry(0.215, 0.032, 8, 18);
  const turbineGlowGeo = new THREE.CircleGeometry(0.19, 16);
  const plumeOuterGeo = new THREE.CylinderGeometry(0.22, 0.03, 2.75, 16, 10, true);
  plumeOuterGeo.rotateX(Math.PI / 2);
  plumeOuterGeo.translate(0, 0, 1.375);
  const plumeCoreGeo = new THREE.CylinderGeometry(0.13, 0.015, 1.85, 12, 8, true);
  plumeCoreGeo.rotateX(Math.PI / 2);
  plumeCoreGeo.translate(0, 0, 0.925);
  geometries.push(nozzleOuterGeo, nozzleRingGeo, turbineGlowGeo, plumeOuterGeo, plumeCoreGeo);

  const afterburnerMaterial = createAfterburnerPlumeMaterial(spec.engineColor);
  const turbineGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(spec.engineColor).lerp(new THREE.Color('#ffffff'), 0.55),
    side: THREE.DoubleSide,
  });
  materials.push(afterburnerMaterial, turbineGlowMat);

  const nozzleOffsets = shipId === 'aegis' ? [-0.62, 0, 0.62] : [-0.36, 0.36];
  const afterburners: THREE.Group[] = [];
  for (const nx of nozzleOffsets) {
    const nozzle = new THREE.Mesh(nozzleOuterGeo, heatBlueMat);
    nozzle.position.set(nx, 0.01, 1.98);
    root.add(nozzle);

    const lipRing = new THREE.Mesh(nozzleRingGeo, nozzleMetalMat);
    lipRing.position.set(nx, 0.01, 2.22);
    root.add(lipRing);

    const throat = new THREE.Mesh(turbineGlowGeo, turbineGlowMat);
    throat.position.set(nx, 0.01, 2.02);
    root.add(throat);

    const g = new THREE.Group();
    g.position.set(nx, 0.01, 2.18);
    const outerPlume = new THREE.Mesh(plumeOuterGeo, afterburnerMaterial);
    const innerPlume = new THREE.Mesh(plumeCoreGeo, afterburnerMaterial);
    g.add(outerPlume, innerPlume);
    root.add(g);
    afterburners.push(g);
  }

  const engineLight = new THREE.PointLight(new THREE.Color(spec.engineColor), 1.1, 10.5, 2);
  engineLight.position.set(0, -0.05, 3.6);
  root.add(engineLight);

  // 12. Conformal Sculpted Teardrop Aegis Forcefield Shield + Precision Equatorial Plasma Ring
  const shieldGroup = new THREE.Group();
  shieldGroup.position.set(0, 0.03, 0.0);
  shieldGroup.visible = false;
  root.add(shieldGroup);

  const shieldGeo = buildConformalShieldGeometry(shipId);
  // Sleek ultra-fine equatorial energy seam conformed tightly to the teardrop field
  const shieldRingGeo = new THREE.TorusGeometry(shipId === 'aegis' ? 3.45 : 3.16, 0.014, 6, 64);
  shieldRingGeo.rotateX(Math.PI / 2);
  shieldRingGeo.scale(1.0, 1.0, 1.28);
  shieldRingGeo.translate(0, 0, -0.45);
  geometries.push(shieldGeo, shieldRingGeo);

  const shieldMaterial = createAegisShieldMaterial();
  const shieldRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  materials.push(shieldMaterial, shieldRingMat);

  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMaterial);
  shieldMesh.renderOrder = 8;
  shieldGroup.add(shieldMesh);

  const shieldRingMesh = new THREE.Mesh(shieldRingGeo, shieldRingMat);
  shieldRingMesh.renderOrder = 8;
  shieldRingMesh.visible = false; // Pure conformal teardrop hex forcefield reads cleanest!
  shieldGroup.add(shieldRingMesh);

  return {
    shipId,
    root,
    hullMaterials: [hullMat, darkCarbonMat],
    hullMainMaterial: hullMat,
    elevonLeft,
    elevonRight,
    rudderLeft,
    rudderRight,
    muzzleFlashes,
    muzzleLight,
    afterburners,
    afterburnerMaterial,
    contrailLeft,
    contrailRight,
    contrailMat,
    shieldGroup,
    shieldMesh,
    shieldMaterial,
    shieldRingMesh,
    shieldRingMat,
    engineLight,
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Generates 3 high-detail craggy metallic-volcanic asteroid geometries with real 3D carved impact craters.
 */
export function createAsteroidGeometries(): THREE.BufferGeometry[] {
  return [
    buildSculptedAsteroidGeometry(1031, 3),
    buildSculptedAsteroidGeometry(4729, 3),
    buildSculptedAsteroidGeometry(9157, 3),
  ];
}

export interface SeekerMineVisual {
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  eyeMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createSeekerMineVisual(shared: {
  coreGeo: THREE.BufferGeometry;
  ringGeo: THREE.BufferGeometry;
  eyeGeo: THREE.BufferGeometry;
  armorMat: THREE.MeshStandardMaterial;
  ringMat: THREE.MeshStandardMaterial;
}): SeekerMineVisual {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(shared.coreGeo, shared.armorMat));

  const outerRing = new THREE.Mesh(shared.ringGeo, shared.ringMat);
  outerRing.scale.setScalar(1.25);
  group.add(outerRing);

  const innerRing = new THREE.Mesh(shared.ringGeo, shared.ringMat);
  innerRing.scale.setScalar(0.95);
  innerRing.rotation.x = Math.PI / 2;
  group.add(innerRing);

  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
  const eye = new THREE.Mesh(shared.eyeGeo, eyeMat);
  eye.position.set(0, 0, 0.72);
  group.add(eye);

  return {
    group,
    outerRing,
    innerRing,
    eyeMat,
    dispose() {
      eyeMat.dispose();
    },
  };
}

export interface FighterDroneVisual {
  group: THREE.Group;
  eyeMat: THREE.MeshBasicMaterial;
  hullMat: THREE.MeshStandardMaterial;
  chargeOrbMesh: THREE.Mesh;
  chargeOrbMat: THREE.MeshBasicMaterial;
  aimBeamMesh: THREE.Mesh;
  aimBeamMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export interface SharedDroneAssets {
  bodyGeo: THREE.BufferGeometry;
  wingGeo: THREE.BufferGeometry;
  finGeo: THREE.BufferGeometry;
  eyeGeo: THREE.BufferGeometry;
  thrusterGeo: THREE.BufferGeometry;
  chargeOrbGeo: THREE.BufferGeometry;
  aimBeamGeo: THREE.BufferGeometry;
  baseArmorMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  thrusterMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createSharedDroneAssets(): SharedDroneAssets {
  const bodyGeo = new THREE.ConeGeometry(0.76, 3.1, 6);
  bodyGeo.rotateX(Math.PI / 2);
  bodyGeo.scale(1.15, 0.52, 1.0);

  // Swept predator drone blade wings
  const wShape = new THREE.Shape();
  wShape.moveTo(0, 0.65);
  wShape.lineTo(2.15, -0.55);
  wShape.lineTo(1.85, -1.05);
  wShape.lineTo(0, -0.45);
  wShape.lineTo(-1.85, -1.05);
  wShape.lineTo(-2.15, -0.55);
  wShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 1,
  });
  wingGeo.rotateX(Math.PI / 2);

  const finGeo = new THREE.BoxGeometry(0.08, 0.65, 0.85);
  const eyeGeo = new THREE.SphereGeometry(0.28, 12, 10);
  eyeGeo.scale(1.3, 0.65, 1.0);
  const thrusterGeo = new THREE.ConeGeometry(0.26, 1.15, 8);
  thrusterGeo.rotateX(-Math.PI / 2);

  const chargeOrbGeo = new THREE.SphereGeometry(0.58, 10, 8);
  // Unit-length targeting sightline beam along +Z from origin (0..1)
  const aimBeamGeo = new THREE.CylinderGeometry(0.068, 0.135, 1.0, 6);
  aimBeamGeo.rotateX(Math.PI / 2);
  aimBeamGeo.translate(0, 0, 0.5);

  const baseArmorMat = new THREE.MeshStandardMaterial({
    color: 0x222c3c,
    roughness: 0.36,
    metalness: 0.82,
    envMapIntensity: 0.65,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    roughness: 0.42,
    metalness: 0.55,
  });
  const thrusterMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });

  return {
    bodyGeo,
    wingGeo,
    finGeo,
    eyeGeo,
    thrusterGeo,
    chargeOrbGeo,
    aimBeamGeo,
    baseArmorMat,
    accentMat,
    thrusterMat,
    dispose() {
      bodyGeo.dispose();
      wingGeo.dispose();
      finGeo.dispose();
      eyeGeo.dispose();
      thrusterGeo.dispose();
      chargeOrbGeo.dispose();
      aimBeamGeo.dispose();
      baseArmorMat.dispose();
      accentMat.dispose();
      thrusterMat.dispose();
    },
  };
}

export function createFighterDroneVisual(shared: SharedDroneAssets): FighterDroneVisual {
  const group = new THREE.Group();
  const hullMat = shared.baseArmorMat.clone();
  const body = new THREE.Mesh(shared.bodyGeo, hullMat);
  group.add(body);

  const wings = new THREE.Mesh(shared.wingGeo, hullMat);
  wings.position.set(0, 0.06, -0.1);
  group.add(wings);

  for (const s of [-1, 1]) {
    const fin = new THREE.Mesh(shared.finGeo, shared.accentMat);
    fin.position.set(s * 0.95, 0.25, -0.62);
    fin.rotation.z = s * -0.42;
    group.add(fin);
  }

  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2a55 });
  const eye = new THREE.Mesh(shared.eyeGeo, eyeMat);
  eye.position.set(0, 0.14, 0.88);
  group.add(eye);

  const thruster = new THREE.Mesh(shared.thrusterGeo, shared.thrusterMat);
  thruster.position.set(0, 0, -1.65);
  group.add(thruster);

  // Visible charging muzzle orb + crimson laser targeting sightline
  const chargeOrbMat = new THREE.MeshBasicMaterial({
    color: 0xff4d6d,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const chargeOrbMesh = new THREE.Mesh(shared.chargeOrbGeo, chargeOrbMat);
  chargeOrbMesh.position.set(0, 0, 1.55);
  chargeOrbMesh.visible = false;
  group.add(chargeOrbMesh);

  const aimBeamMat = new THREE.MeshBasicMaterial({
    color: 0xff2a55,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const aimBeamMesh = new THREE.Mesh(shared.aimBeamGeo, aimBeamMat);
  aimBeamMesh.position.set(0, 0, 1.55);
  aimBeamMesh.visible = false;
  group.add(aimBeamMesh);

  return {
    group,
    eyeMat,
    hullMat,
    chargeOrbMesh,
    chargeOrbMat,
    aimBeamMesh,
    aimBeamMat,
    dispose() {
      eyeMat.dispose();
      hullMat.dispose();
      chargeOrbMat.dispose();
      aimBeamMat.dispose();
    },
  };
}

export interface DefenseTurretVisual {
  group: THREE.Group;
  head: THREE.Group;
  beaconMat: THREE.MeshBasicMaterial;
  hullMat: THREE.MeshStandardMaterial;
  chargeOrbMesh: THREE.Mesh;
  chargeOrbMat: THREE.MeshBasicMaterial;
  aimBeamMesh: THREE.Mesh;
  aimBeamMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export interface SharedTurretAssets {
  baseGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  barrelGeo: THREE.BufferGeometry;
  beaconGeo: THREE.BufferGeometry;
  chargeOrbGeo: THREE.BufferGeometry;
  aimBeamGeo: THREE.BufferGeometry;
  baseMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createSharedTurretAssets(): SharedTurretAssets {
  const baseGeo = new THREE.CylinderGeometry(1.35, 1.75, 1.2, 8);
  const headGeo = new THREE.BoxGeometry(1.55, 1.0, 1.75);
  const barrelGeo = new THREE.CylinderGeometry(0.14, 0.17, 2.0, 10);
  barrelGeo.rotateX(Math.PI / 2);
  const beaconGeo = new THREE.SphereGeometry(0.32, 10, 10);
  const chargeOrbGeo = new THREE.SphereGeometry(0.68, 10, 8);
  const aimBeamGeo = new THREE.CylinderGeometry(0.08, 0.15, 1.0, 6);
  aimBeamGeo.rotateX(Math.PI / 2);
  aimBeamGeo.translate(0, 0, 0.5);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x2d384a,
    roughness: 0.42,
    metalness: 0.80,
    envMapIntensity: 0.6,
  });

  return {
    baseGeo,
    headGeo,
    barrelGeo,
    beaconGeo,
    chargeOrbGeo,
    aimBeamGeo,
    baseMat,
    dispose() {
      baseGeo.dispose();
      headGeo.dispose();
      barrelGeo.dispose();
      beaconGeo.dispose();
      chargeOrbGeo.dispose();
      aimBeamGeo.dispose();
      baseMat.dispose();
    },
  };
}

export function createDefenseTurretVisual(shared: SharedTurretAssets): DefenseTurretVisual {
  const group = new THREE.Group();
  const hullMat = shared.baseMat.clone();
  const base = new THREE.Mesh(shared.baseGeo, hullMat);
  base.rotation.x = Math.PI / 2;
  group.add(base);

  const head = new THREE.Group();
  head.position.set(0, 0, 0.55);
  head.add(new THREE.Mesh(shared.headGeo, hullMat));

  const barrelL = new THREE.Mesh(shared.barrelGeo, hullMat);
  barrelL.position.set(-0.52, 0, 1.25);
  const barrelR = new THREE.Mesh(shared.barrelGeo, hullMat);
  barrelR.position.set(0.52, 0, 1.25);
  head.add(barrelL, barrelR);

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const beacon = new THREE.Mesh(shared.beaconGeo, beaconMat);
  beacon.position.set(0, 0.56, 0.12);
  head.add(beacon);

  group.add(head);

  const chargeOrbMat = new THREE.MeshBasicMaterial({
    color: 0xfb923c,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const chargeOrbMesh = new THREE.Mesh(shared.chargeOrbGeo, chargeOrbMat);
  chargeOrbMesh.position.set(0, 0, 2.0);
  chargeOrbMesh.visible = false;
  group.add(chargeOrbMesh);

  const aimBeamMat = new THREE.MeshBasicMaterial({
    color: 0xff3b5c,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const aimBeamMesh = new THREE.Mesh(shared.aimBeamGeo, aimBeamMat);
  aimBeamMesh.position.set(0, 0, 2.0);
  aimBeamMesh.visible = false;
  group.add(aimBeamMesh);

  return {
    group,
    head,
    beaconMat,
    hullMat,
    chargeOrbMesh,
    chargeOrbMat,
    aimBeamMesh,
    aimBeamMat,
    dispose() {
      beaconMat.dispose();
      hullMat.dispose();
      chargeOrbMat.dispose();
      aimBeamMat.dispose();
    },
  };
}

export interface BossDreadnoughtVisual {
  group: THREE.Group;
  leftNodeMesh: THREE.Mesh;
  rightNodeMesh: THREE.Mesh;
  leftNodeMat: THREE.MeshStandardMaterial;
  rightNodeMat: THREE.MeshStandardMaterial;
  hullMat: THREE.MeshStandardMaterial;
  telegraphBeam: THREE.Mesh;
  activeBeam: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

/**
 * Sculpted Monumental Orbital Boss Dreadnought Capital Warship:
 * Tapered twin-prow armored wedge hull, tiered command citadel with glowing bridge windows,
 * flanking armored shield-generator outriggers, ventral spinal railgun accelerator prongs,
 * and massive glowing reactor core!
 */
export function createBossDreadnoughtVisual(textures: ProceduralTexturePack): BossDreadnoughtVisual {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x566884,
    map: textures.hullAlbedo,
    bumpMap: textures.hullBump,
    bumpScale: 0.09,
    roughnessMap: textures.hullRoughness,
    roughness: 0.36,
    metalness: 0.80,
    envMapIntensity: 0.92,
  });
  const darkArmorMat = new THREE.MeshStandardMaterial({
    color: 0x222d42,
    map: textures.carbonAlbedo,
    roughness: 0.54,
    metalness: 0.60,
    envMapIntensity: 0.65,
  });
  const leftNodeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.25,
    roughness: 0.18,
    metalness: 0.55,
  });
  const rightNodeMat = leftNodeMat.clone();
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xff2a55 });
  const bridgeMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const telegraphMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xff1e56,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  mats.push(hullMat, darkArmorMat, leftNodeMat, rightNodeMat, coreMat, bridgeMat, telegraphMat, beamMat);

  // Tapered imperial arrowhead main warship hull
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 9.2);
  hullShape.lineTo(5.8, 3.2);
  hullShape.lineTo(10.8, -2.5);
  hullShape.lineTo(8.5, -7.8);
  hullShape.lineTo(-8.5, -7.8);
  hullShape.lineTo(-10.8, -2.5);
  hullShape.lineTo(-5.8, 3.2);
  hullShape.closePath();
  const mainHullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 2.6,
    bevelEnabled: true,
    bevelThickness: 0.65,
    bevelSize: 0.55,
    bevelSegments: 2,
  });
  mainHullGeo.rotateX(Math.PI / 2);
  mainHullGeo.translate(0, 1.3, 0);

  // Sculpted armored twin forward railgun prongs
  const prongGeo = new THREE.BoxGeometry(1.5, 1.2, 7.6);
  const bridgeTier1Geo = new THREE.BoxGeometry(5.6, 1.8, 6.2);
  const bridgeTier2Geo = new THREE.BoxGeometry(3.4, 1.6, 3.6);
  const bridgeSlitGeo = new THREE.BoxGeometry(2.9, 0.34, 0.28);
  const antennaGeo = new THREE.CylinderGeometry(0.08, 0.14, 2.8, 6);
  const nodeGeo = new THREE.OctahedronGeometry(1.85, 1);
  const nodeCageGeo = new THREE.TorusGeometry(2.35, 0.18, 8, 24);
  const emitterGeo = new THREE.CylinderGeometry(1.2, 1.65, 3.2, 12);
  emitterGeo.rotateX(Math.PI / 2);
  const coreGeo = new THREE.SphereGeometry(1.05, 14, 14);
  const telegraphGeo = new THREE.CylinderGeometry(0.32, 0.32, 110, 8);
  telegraphGeo.rotateX(Math.PI / 2);
  telegraphGeo.translate(0, 0, 55);
  const beamGeo = new THREE.CylinderGeometry(1.75, 1.75, 110, 12);
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, 55);

  geos.push(
    mainHullGeo,
    prongGeo,
    bridgeTier1Geo,
    bridgeTier2Geo,
    bridgeSlitGeo,
    antennaGeo,
    nodeGeo,
    nodeCageGeo,
    emitterGeo,
    coreGeo,
    telegraphGeo,
    beamGeo
  );

  group.add(new THREE.Mesh(mainHullGeo, hullMat));

  // Flanking forward spinal cannon prongs + glowing crimson trench strips
  const trenchGeo = new THREE.BoxGeometry(0.28, 0.22, 9.2);
  geos.push(trenchGeo);
  for (const s of [-1, 1]) {
    const prong = new THREE.Mesh(prongGeo, darkArmorMat);
    prong.position.set(s * 2.4, -0.35, 7.4);
    group.add(prong);

    const trench = new THREE.Mesh(trenchGeo, coreMat);
    trench.position.set(s * 3.8, 1.48, 1.2);
    trench.rotation.y = s * -0.44;
    group.add(trench);
  }

  // Tiered Command Citadel Bridge + Sensor Masts
  const tier1 = new THREE.Mesh(bridgeTier1Geo, hullMat);
  tier1.position.set(0, 2.55, -2.0);
  group.add(tier1);

  const tier2 = new THREE.Mesh(bridgeTier2Geo, darkArmorMat);
  tier2.position.set(0, 4.15, -2.4);
  group.add(tier2);

  const bridgeSlit = new THREE.Mesh(bridgeSlitGeo, bridgeMat);
  bridgeSlit.position.set(0, 4.25, -0.55);
  group.add(bridgeSlit);

  for (const s of [-1, 1]) {
    const mast = new THREE.Mesh(antennaGeo, darkArmorMat);
    mast.position.set(s * 1.1, 6.0, -2.6);
    group.add(mast);
  }

  // Destructible Port & Starboard Shield Generator Cores
  const leftNodeMesh = new THREE.Mesh(nodeGeo, leftNodeMat);
  leftNodeMesh.position.set(-7.6, 0.4, 1.4);
  group.add(leftNodeMesh);
  const leftCage = new THREE.Mesh(nodeCageGeo, darkArmorMat);
  leftCage.position.copy(leftNodeMesh.position);
  group.add(leftCage);

  const rightNodeMesh = new THREE.Mesh(nodeGeo, rightNodeMat);
  rightNodeMesh.position.set(7.6, 0.4, 1.4);
  group.add(rightNodeMesh);
  const rightCage = new THREE.Mesh(nodeCageGeo, darkArmorMat);
  rightCage.position.copy(rightNodeMesh.position);
  group.add(rightCage);

  // Central Spinal Railgun Emitter & Beams
  const emitter = new THREE.Mesh(emitterGeo, darkArmorMat);
  emitter.position.set(0, -0.25, 8.2);
  group.add(emitter);

  const core = new THREE.Mesh(coreGeo, coreMat);
  core.position.set(0, -0.25, 9.4);
  group.add(core);

  const telegraphBeam = new THREE.Mesh(telegraphGeo, telegraphMat);
  telegraphBeam.position.set(0, -0.25, 9.4);
  telegraphBeam.visible = false;
  group.add(telegraphBeam);

  const activeBeam = new THREE.Mesh(beamGeo, beamMat);
  activeBeam.position.set(0, -0.25, 9.4);
  activeBeam.visible = false;
  group.add(activeBeam);

  group.visible = false;

  return {
    group,
    leftNodeMesh,
    rightNodeMesh,
    leftNodeMat,
    rightNodeMat,
    hullMat,
    telegraphBeam,
    activeBeam,
    coreMat,
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

export interface LaserGateVisual {
  group: THREE.Group;
  pylonA: THREE.Mesh;
  pylonB: THREE.Mesh;
  emitterOrbA: THREE.Mesh;
  emitterOrbB: THREE.Mesh;
  warningRingA: THREE.Mesh;
  warningRingB: THREE.Mesh;
  emitterOrbMat: THREE.MeshBasicMaterial;
  telegraphBeam: THREE.Mesh;
  telegraphMat: THREE.MeshBasicMaterial;
  activeBeam: THREE.Mesh;
  activeCore: THREE.Mesh;
  activeMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createLaserGateVisual(shared: {
  pylonGeo: THREE.BufferGeometry;
  collarGeo: THREE.BufferGeometry;
  emitterOrbGeo: THREE.BufferGeometry;
  warningRingGeo: THREE.BufferGeometry;
  beamGeo: THREE.BufferGeometry;
  coreGeo: THREE.BufferGeometry;
  telegraphGeo: THREE.BufferGeometry;
  pylonMat: THREE.MeshStandardMaterial;
  emitterCollarMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshBasicMaterial;
}): LaserGateVisual {
  const group = new THREE.Group();

  const emitterOrbMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Prominent armored emitter towers positioned inside visible camera corridor (dynamically scaled in engine)
  const pylonA = new THREE.Mesh(shared.pylonGeo, shared.pylonMat);
  pylonA.position.set(-13.8, 0, 0);
  pylonA.add(new THREE.Mesh(shared.collarGeo, shared.emitterCollarMat));
  const emitterOrbA = new THREE.Mesh(shared.emitterOrbGeo, emitterOrbMat);
  emitterOrbA.position.set(0.85, 0, 0);
  pylonA.add(emitterOrbA);
  const warningRingA = new THREE.Mesh(shared.warningRingGeo, shared.emitterCollarMat);
  warningRingA.position.set(0.85, 0, 0);
  warningRingA.rotation.y = Math.PI / 2;
  pylonA.add(warningRingA);
  group.add(pylonA);

  const pylonB = new THREE.Mesh(shared.pylonGeo, shared.pylonMat);
  pylonB.position.set(13.8, 0, 0);
  pylonB.add(new THREE.Mesh(shared.collarGeo, shared.emitterCollarMat));
  const emitterOrbB = new THREE.Mesh(shared.emitterOrbGeo, emitterOrbMat);
  emitterOrbB.position.set(-0.85, 0, 0);
  pylonB.add(emitterOrbB);
  const warningRingB = new THREE.Mesh(shared.warningRingGeo, shared.emitterCollarMat);
  warningRingB.position.set(-0.85, 0, 0);
  warningRingB.rotation.y = Math.PI / 2;
  pylonB.add(warningRingB);
  group.add(pylonB);

  const telegraphMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const telegraphBeam = new THREE.Mesh(shared.telegraphGeo, telegraphMat);
  group.add(telegraphBeam);

  const activeMat = new THREE.MeshBasicMaterial({
    color: 0xff1e56,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const activeBeam = new THREE.Mesh(shared.beamGeo, activeMat);
  activeBeam.visible = false;
  group.add(activeBeam);

  const activeCore = new THREE.Mesh(shared.coreGeo, shared.coreMat);
  activeCore.visible = false;
  group.add(activeCore);

  return {
    group,
    pylonA,
    pylonB,
    emitterOrbA,
    emitterOrbB,
    warningRingA,
    warningRingB,
    emitterOrbMat,
    telegraphBeam,
    telegraphMat,
    activeBeam,
    activeCore,
    activeMat,
    dispose() {
      emitterOrbMat.dispose();
      telegraphMat.dispose();
      activeMat.dispose();
    },
  };
}

export interface RingGateVisual {
  group: THREE.Group;
  apertureMat: THREE.MeshBasicMaterial;
  innerRingMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createRingGateVisual(shared: {
  torusGeo: THREE.BufferGeometry;
  innerTorusGeo: THREE.BufferGeometry;
  clampGeo: THREE.BufferGeometry;
  apertureGeo: THREE.BufferGeometry;
  frameMat: THREE.MeshStandardMaterial;
  clampMat: THREE.MeshStandardMaterial;
}): RingGateVisual {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(shared.torusGeo, shared.frameMat));

  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.94,
  });
  group.add(new THREE.Mesh(shared.innerTorusGeo, innerRingMat));

  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const clamp = new THREE.Mesh(shared.clampGeo, shared.clampMat);
    clamp.position.set(Math.cos(angle) * 3.7, Math.sin(angle) * 3.7, 0);
    clamp.rotation.z = angle;
    group.add(clamp);
  }

  const apertureMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(shared.apertureGeo, apertureMat));

  return {
    group,
    apertureMat,
    innerRingMat,
    dispose() {
      apertureMat.dispose();
      innerRingMat.dispose();
    },
  };
}

export interface SharedPickupAssets {
  healthBarHGeo: THREE.BufferGeometry;
  healthBarVGeo: THREE.BufferGeometry;
  shieldPrismGeo: THREE.BufferGeometry;
  shieldShellGeo: THREE.BufferGeometry;
  energyCellGeo: THREE.BufferGeometry;
  overdriveGeo: THREE.BufferGeometry;
  creditsGeo: THREE.BufferGeometry;
  ringGeo: THREE.BufferGeometry;
  cageMat: THREE.MeshStandardMaterial;
  coreMats: Record<PickupKind, THREE.MeshStandardMaterial>;
  shieldAuraMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createSharedPickupAssets(): SharedPickupAssets {
  const healthBarHGeo = new THREE.BoxGeometry(0.95, 0.3, 0.3);
  const healthBarVGeo = new THREE.BoxGeometry(0.3, 0.95, 0.3);
  const shieldPrismGeo = new THREE.OctahedronGeometry(0.56, 0);
  shieldPrismGeo.scale(0.88, 1.22, 0.88);
  const shieldShellGeo = new THREE.IcosahedronGeometry(0.76, 1);
  const energyCellGeo = new THREE.OctahedronGeometry(0.62, 0);
  const overdriveGeo = new THREE.DodecahedronGeometry(0.56, 0);
  const creditsGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.24, 6);
  const ringGeo = new THREE.TorusGeometry(0.95, 0.055, 8, 24);

  const cageMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.22,
    metalness: 0.90,
  });

  const makeCoreMat = (color: number) =>
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 1.1,
      roughness: 0.16,
      metalness: 0.45,
    });

  const coreMats: Record<PickupKind, THREE.MeshStandardMaterial> = {
    health: makeCoreMat(0x34d399),
    shield: makeCoreMat(0x38bdf8),
    energy: makeCoreMat(0xf59e0b),
    overdrive: makeCoreMat(0xc084fc),
    credits: makeCoreMat(0xfacc15),
  };

  const shieldAuraMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  return {
    healthBarHGeo,
    healthBarVGeo,
    shieldPrismGeo,
    shieldShellGeo,
    energyCellGeo,
    overdriveGeo,
    creditsGeo,
    ringGeo,
    cageMat,
    coreMats,
    shieldAuraMat,
    dispose() {
      healthBarHGeo.dispose();
      healthBarVGeo.dispose();
      shieldPrismGeo.dispose();
      shieldShellGeo.dispose();
      energyCellGeo.dispose();
      overdriveGeo.dispose();
      creditsGeo.dispose();
      ringGeo.dispose();
      cageMat.dispose();
      coreMats.health.dispose();
      coreMats.shield.dispose();
      coreMats.energy.dispose();
      coreMats.overdrive.dispose();
      coreMats.credits.dispose();
      shieldAuraMat.dispose();
    },
  };
}

export function createPickupVisual(kind: PickupKind, shared: SharedPickupAssets): THREE.Group {
  const group = new THREE.Group();
  const coreMat = shared.coreMats[kind];

  if (kind === 'health') {
    group.add(new THREE.Mesh(shared.healthBarHGeo, coreMat));
    group.add(new THREE.Mesh(shared.healthBarVGeo, coreMat));
  } else if (kind === 'shield') {
    group.add(new THREE.Mesh(shared.shieldPrismGeo, coreMat));
    group.add(new THREE.Mesh(shared.shieldShellGeo, shared.shieldAuraMat));
  } else if (kind === 'overdrive') {
    group.add(new THREE.Mesh(shared.overdriveGeo, coreMat));
  } else if (kind === 'credits') {
    const coin = new THREE.Mesh(shared.creditsGeo, coreMat);
    coin.rotation.x = Math.PI / 2;
    group.add(coin);
  } else {
    group.add(new THREE.Mesh(shared.energyCellGeo, coreMat));
  }

  const ringA = new THREE.Mesh(shared.ringGeo, shared.cageMat);
  ringA.rotation.x = Math.PI * 0.22;
  const ringB = new THREE.Mesh(shared.ringGeo, shared.cageMat);
  ringB.rotation.y = Math.PI * 0.5;
  ringB.rotation.x = -Math.PI * 0.28;
  group.add(ringA, ringB);

  return group;
}
