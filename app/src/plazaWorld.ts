import * as THREE from 'three';
import type { ComplexModelMetrics, LoadedModels } from './modelLoader';

export const TRACK_RADIUS = 92;
export const LANE_WIDTH = 2.85;
export const LANE_OFFSETS = [-LANE_WIDTH, 0, LANE_WIDTH];
export const LAP_LENGTH = 2 * Math.PI * TRACK_RADIUS;
export const COMPLEX_TARGET_RADIUS = 81.5; // Diámetro máx. 163 m (holgura 5.30 m al centro del murete interior en 86.8 m / 4.68 m a su cara interior)
const COMPLEX_TARGET_MIN_VISIBLE_HEIGHT = 10.2;
const COMPLEX_MAX_VERTICAL_BOOST = 1.45;

export interface MountedComplexMetrics {
  width: number;
  visibleHeight: number;
  totalHeight: number;
  depth: number;
  maxRadius: number;
  clearanceToInnerCurbCenter: number;
  clearanceToInnerCurbFace: number;
  clearanceToInnerLane: number;
  scaleXZ: number;
  scaleY: number;
  verticalBoost: number;
}

function resolvePublicUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

export function trackToWorld(
  theta: number,
  laneOffset: number,
  y = 0,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const r = TRACK_RADIUS + laneOffset;
  return out.set(Math.cos(theta) * r, y, -Math.sin(theta) * r);
}

export function trackTangent(theta: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(-Math.sin(theta), 0, -Math.cos(theta));
}

export function trackRadial(theta: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(Math.cos(theta), 0, -Math.sin(theta));
}

function createAnnularRingGeometry(
  innerR: number,
  outerR: number,
  segments: number,
  uTileMeters: number,
  vTileMeters: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const midR = (innerR + outerR) * 0.5;
  const radialSpan = outerR - innerR;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = t * Math.PI * 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const u = (angle * midR) / uTileMeters;

    // Inner vertex
    positions.push(cosA * innerR, 0, -sinA * innerR);
    normals.push(0, 1, 0);
    uvs.push(u, 0);

    // Outer vertex
    positions.push(cosA * outerR, 0, -sinA * outerR);
    normals.push(0, 1, 0);
    uvs.push(u, radialSpan / vTileMeters);
  }

  for (let i = 0; i < segments; i++) {
    const i0 = i * 2;
    const o0 = i * 2 + 1;
    const i1 = (i + 1) * 2;
    const o1 = (i + 1) * 2 + 1;

    // Upward (+Y) winding
    indices.push(i0, o0, i1);
    indices.push(o0, o1, i1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
}

export class PlazaWorld {
  public readonly group = new THREE.Group();
  public readonly complexLoaded: boolean;
  public complexMountedMetrics: MountedComplexMetrics | null = null;
  private particles: Particle[] = [];
  private particleGeo = new THREE.OctahedronGeometry(0.11, 0);
  private skyMesh: THREE.Mesh | null = null;
  private sunLight: THREE.DirectionalLight;
  private sunOffset = new THREE.Vector3(-28, 17, -22);

  constructor(
    scene: THREE.Scene,
    models: LoadedModels,
    complexModel: THREE.Group | null = null,
  ) {
    this.complexLoaded = complexModel !== null;
    if (this.complexLoaded) {
      // Ángulo solar amplio para proyectar sombras limpias sobre la pista y el complejo monumental
      this.sunOffset.set(-46, 34, -36);
    }
    scene.add(this.group);

    // 1. Warm Golden-Hour Sunset Sky Dome
    this.skyMesh = this.createSunsetSky();
    scene.add(this.skyMesh);

    // Niebla cálida de atardecer más suave con el complejo monumental para verlo nítido y luminoso
    scene.fog = new THREE.FogExp2(0xe3a579, this.complexLoaded ? 0.0026 : 0.0055);

    // 2. Golden Hour Physical Lighting with long dramatic shadows
    const hemi = new THREE.HemisphereLight(0xffddb0, 0x6b4332, this.complexLoaded ? 1.65 : 1.5);
    scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffb86c, 3.15);
    this.sunLight.position.copy(this.sunOffset);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = this.complexLoaded ? 195 : 130;
    const d = this.complexLoaded ? 60 : 34;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    if (this.complexLoaded) {
      this.sunLight.shadow.normalBias = 0.035;
    }
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Subtle cool sky rim fill
    const rimLight = new THREE.DirectionalLight(0x88b4e6, 0.7);
    rimLight.position.set(26, 16, 22);
    scene.add(rimLight);

    // 3. Architectural Materials
    const texLoader = new THREE.TextureLoader();

    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0xe8e0d4,
      roughness: 0.76,
      metalness: 0.03,
    });

    const courtyardMat = new THREE.MeshStandardMaterial({
      color: 0xdfd4c5,
      roughness: 0.80,
      metalness: 0.02,
    });

    const smoothConcreteMat = new THREE.MeshStandardMaterial({
      color: 0xe6dfd5,
      roughness: 0.74,
      metalness: 0.03,
    });

    const brickMat = new THREE.MeshStandardMaterial({
      color: 0xc24c32,
      roughness: 0.82,
      metalness: 0.02,
    });

    const charcoalSteelMat = new THREE.MeshStandardMaterial({
      color: 0x1b1e24,
      roughness: 0.36,
      metalness: 0.72,
    });

    const laneInlayMat = new THREE.MeshStandardMaterial({
      color: 0xb85236,
      roughness: 0.85,
    });

    const facadeMat = new THREE.MeshStandardMaterial({
      color: 0xe5d4c0,
      roughness: 0.70,
    });

    const lampGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffe4a8,
      emissive: 0xffb347,
      emissiveIntensity: 1.55,
      roughness: 0.2,
    });

    const desertSandMat = new THREE.MeshStandardMaterial({
      color: 0xd4b08c,
      roughness: 0.92,
      metalness: 0.0,
    });

    texLoader.load(resolvePublicUrl('assets/textures/sidewalk_stone.png'), (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      concreteMat.map = tex;
      concreteMat.color.setHex(0xf7f2ea);
      concreteMat.needsUpdate = true;

      const courtTex = tex.clone();
      courtTex.needsUpdate = true;
      courtTex.repeat.set(26, 26);
      courtyardMat.map = courtTex;
      courtyardMat.color.setHex(0xf0e6d8);
      courtyardMat.needsUpdate = true;
    });

    texLoader.load(resolvePublicUrl('assets/textures/plaza_pavers_normal.png'), (tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      concreteMat.normalMap = tex;
      concreteMat.normalScale.set(0.28, 0.28);
      concreteMat.needsUpdate = true;
    });

    texLoader.load(resolvePublicUrl('assets/textures/plaza_pavers_roughness.png'), (tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      concreteMat.roughnessMap = tex;
      concreteMat.needsUpdate = true;
    });

    texLoader.load(resolvePublicUrl('assets/textures/terracotta_brick.png'), (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 1.5);
      brickMat.map = tex;
      brickMat.color.setHex(0xd96b4b);
      brickMat.needsUpdate = true;
    });

    texLoader.load(resolvePublicUrl('assets/textures/facade_warm.png'), (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(4, 1.5);
      facadeMat.map = tex;
      facadeMat.color.setHex(0xf0e4d6);
      facadeMat.needsUpdate = true;
    });

    // 4. Build Complete 360-Degree Circular Architectural Plaza
    this.buildCircularTrack(
      concreteMat,
      courtyardMat,
      smoothConcreteMat,
      brickMat,
      charcoalSteelMat,
      laneInlayMat,
      facadeMat,
      lampGlowMat,
      desertSandMat,
      models,
      complexModel,
    );
  }

  private createSunsetSky(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(360, 32, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color(0x3a4268) },
        uMidSky: { value: new THREE.Color(0xd67c5c) },
        uHorizon: { value: new THREE.Color(0xffbe76) },
        uSunDir: { value: this.sunOffset.clone().normalize() },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uMidSky;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;
        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMidSky, smoothstep(0.0, 0.28, h));
          col = mix(col, uZenith, smoothstep(0.24, 0.78, h));
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunHalo = pow(sunDot, 12.0) * 0.45;
          float sunDisc = smoothstep(0.9965, 0.9988, sunDot);
          col += vec3(1.0, 0.82, 0.45) * sunHalo + vec3(1.0, 0.96, 0.82) * sunDisc * 1.4;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    return new THREE.Mesh(geo, mat);
  }

  private buildCircularTrack(
    concreteMat: THREE.Material,
    courtyardMat: THREE.Material,
    smoothConcreteMat: THREE.Material,
    brickMat: THREE.Material,
    steelMat: THREE.Material,
    inlayMat: THREE.Material,
    facadeMat: THREE.Material,
    lampGlowMat: THREE.Material,
    desertSandMat: THREE.Material,
    models: LoadedModels,
    complexModel: THREE.Group | null,
  ): void {
    // 1. Main Annular Concrete Plaza Deck
    const deckGeo = createAnnularRingGeometry(TRACK_RADIUS - 10, TRACK_RADIUS + 18, 160, 3.2, 3.2);
    const deckMesh = new THREE.Mesh(deckGeo, concreteMat);
    deckMesh.receiveShadow = true;
    this.group.add(deckMesh);

    // Outer ground apron extending beyond the outer pavilions
    const outerApron = new THREE.Mesh(
      createAnnularRingGeometry(TRACK_RADIUS + 18, TRACK_RADIUS + 95, 84, 6, 6),
      desertSandMat,
    );
    outerApron.position.y = -0.06;
    outerApron.receiveShadow = true;
    this.group.add(outerApron);

    // 2. Four Concentric Terracotta Brick Lane Dividers
    for (const laneEdge of [-LANE_WIDTH * 1.5, -LANE_WIDTH * 0.5, LANE_WIDTH * 0.5, LANE_WIDTH * 1.5]) {
      const rEdge = TRACK_RADIUS + laneEdge;
      const stripGeo = createAnnularRingGeometry(rEdge - 0.08, rEdge + 0.08, 160, 4, 1);
      const strip = new THREE.Mesh(stripGeo, inlayMat);
      strip.position.y = 0.012;
      strip.receiveShadow = true;
      this.group.add(strip);
    }

    // 3. Radial Concrete Expansion Joints every ~3.3 degrees
    const jointGeo = new THREE.BoxGeometry(LANE_WIDTH * 3.2, 0.014, 0.09);
    const jointCount = 108;
    for (let i = 0; i < jointCount; i++) {
      const theta = (i / jointCount) * Math.PI * 2;
      const joint = new THREE.Mesh(jointGeo, inlayMat);
      trackToWorld(theta, 0, 0.009, joint.position);
      joint.rotation.y = theta;
      joint.receiveShadow = true;
      this.group.add(joint);
    }

    // 4. Inner & Outer Continuous Terracotta Brick Planter Border Walls
    const wallSegments = 96;
    const dTheta = (Math.PI * 2) / wallSegments;

    for (const side of [-1, 1]) {
      const borderOffset = side * 5.2;
      const borderR = TRACK_RADIUS + borderOffset;
      const chordLen = 2 * borderR * Math.sin(dTheta * 0.5) + 0.16;

      const brickSegGeo = new THREE.BoxGeometry(1.12, 0.65, chordLen);
      const capSegGeo = new THREE.BoxGeometry(1.24, 0.09, chordLen);

      for (let i = 0; i < wallSegments; i++) {
        const theta = (i + 0.5) * dTheta;

        const curb = new THREE.Mesh(brickSegGeo, brickMat);
        trackToWorld(theta, borderOffset, 0.325, curb.position);
        curb.rotation.y = theta;
        curb.castShadow = true;
        curb.receiveShadow = true;
        this.group.add(curb);

        const cap = new THREE.Mesh(capSegGeo, smoothConcreteMat);
        trackToWorld(theta, borderOffset, 0.68, cap.position);
        cap.rotation.y = theta;
        cap.castShadow = true;
        cap.receiveShadow = true;
        this.group.add(cap);
      }

      // En el borde interior espaciamos más las luminarias cuando está el complejo para despejar su fachada
      const lampCount = side === -1 && this.complexLoaded ? 14 : 24;
      const podGeo = new THREE.CylinderGeometry(0.92, 0.92, 0.64, 14);
      const poleGeo = new THREE.BoxGeometry(0.14, 3.6, 0.14);
      const armGeo = new THREE.BoxGeometry(0.85, 0.10, 0.14);
      const lanternGeo = new THREE.BoxGeometry(0.45, 0.08, 0.20);

      for (let i = 0; i < lampCount; i++) {
        const theta = ((i + 0.5) / lampCount) * Math.PI * 2;

        const pod = new THREE.Mesh(podGeo, brickMat);
        trackToWorld(theta, borderOffset - side * 0.15, 0.32, pod.position);
        pod.castShadow = true;
        pod.receiveShadow = true;
        this.group.add(pod);

        const lampGroup = new THREE.Group();
        trackToWorld(theta, borderOffset, 0, lampGroup.position);
        lampGroup.rotation.y = theta;

        const pole = new THREE.Mesh(poleGeo, steelMat);
        pole.position.set(0, 2.4, 0);
        pole.castShadow = true;
        lampGroup.add(pole);

        const arm = new THREE.Mesh(armGeo, steelMat);
        arm.position.set(-side * 0.36, 4.15, 0);
        lampGroup.add(arm);

        const lantern = new THREE.Mesh(lanternGeo, lampGlowMat);
        lantern.position.set(-side * 0.55, 4.08, 0);
        lampGroup.add(lantern);

        this.group.add(lampGroup);
      }
    }

    // 5. Outer Perimeter Architecture
    const outerSectors = 22;
    const tallWallGeo = new THREE.BoxGeometry(0.95, 4.6, 15.5);

    for (let i = 0; i < outerSectors; i++) {
      const theta = ((i + 0.5) / outerSectors) * Math.PI * 2;
      if (i % 2 === 0) {
        this.addFoldedRoofPavilion(theta, 11.4, 1, steelMat, brickMat, facadeMat);
      } else {
        const wall = new THREE.Mesh(tallWallGeo, brickMat);
        trackToWorld(theta, 11.6, 2.3, wall.position);
        wall.rotation.y = theta;
        wall.castShadow = true;
        wall.receiveShadow = true;
        this.group.add(wall);

        const decoTree = models.tree.clone();
        trackToWorld(theta, 8.4, 0, decoTree.position);
        decoTree.rotation.y = i * 1.4;
        this.group.add(decoTree);
      }
    }

    // 6. Núcleo de la plaza central: complejo real San Luis o fallback procedural
    if (complexModel) {
      this.mountComplexCentralPlaza(
        complexModel,
        courtyardMat,
        smoothConcreteMat,
        inlayMat,
        brickMat,
        models,
      );
    } else {
      this.buildCentralCourtyard(
        courtyardMat,
        smoothConcreteMat,
        brickMat,
        steelMat,
        lampGlowMat,
        desertSandMat,
        models,
      );
    }

    // 7. Start / Finish Architectural Lap Gate at theta = 0
    this.buildStartFinishArch(steelMat, brickMat, smoothConcreteMat, lampGlowMat);
  }

  private addFoldedRoofPavilion(
    theta: number,
    radialOffset: number,
    side: number,
    steelMat: THREE.Material,
    brickMat: THREE.Material,
    facadeMat: THREE.Material,
  ): void {
    const pav = new THREE.Group();
    trackToWorld(theta, radialOffset, 0, pav.position);
    pav.rotation.y = theta;

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(3.0, 5.2, 20), facadeMat);
    backWall.position.set(side * 2.7, 2.6, 0);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    pav.add(backWall);

    const brickAccent = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.8, 10), brickMat);
    brickAccent.position.set(side * 1.0, 1.9, 0);
    brickAccent.castShadow = true;
    brickAccent.receiveShadow = true;
    pav.add(brickAccent);

    for (const cz of [-7.8, 0, 7.8]) {
      const colA = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.9, 0.18), steelMat);
      colA.position.set(-side * 1.8, 2.35, cz - 0.55);
      colA.rotation.x = 0.22;
      colA.castShadow = true;
      pav.add(colA);

      const colB = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.9, 0.18), steelMat);
      colB.position.set(-side * 1.8, 2.35, cz + 0.55);
      colB.rotation.x = -0.22;
      colB.castShadow = true;
      pav.add(colB);
    }

    for (let i = 0; i < 5; i++) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.16, 4.6), steelMat);
      panel.position.set(-side * 0.2, 4.95, -8.8 + i * 4.4);
      panel.rotation.x = i % 2 === 0 ? 0.22 : -0.22;
      panel.castShadow = true;
      panel.receiveShadow = true;
      pav.add(panel);
    }

    this.group.add(pav);
  }

  private mountComplexCentralPlaza(
    complexModel: THREE.Group,
    courtyardMat: THREE.Material,
    smoothConcreteMat: THREE.Material,
    inlayMat: THREE.Material,
    brickMat: THREE.Material,
    models: LoadedModels,
  ): void {
    // 1. Explanada arquitectónica cálida que cubre todo el núcleo central al nivel y = 0
    //    y oculta de forma limpia la cimentación subterránea bajo la cota ±0.00.
    const innerFloor = new THREE.Mesh(
      new THREE.CircleGeometry(TRACK_RADIUS - 4.8, 96),
      courtyardMat,
    );
    innerFloor.rotation.x = -Math.PI / 2;
    innerFloor.position.y = -0.02;
    innerFloor.receiveShadow = true;
    this.group.add(innerFloor);

    // 2. Paseo perimetral y remate visual que vincula la explanada del complejo con la pista
    const promenadeInnerR = COMPLEX_TARGET_RADIUS + 0.7;
    const promenadeOuterR = TRACK_RADIUS - 5.65;
    const promenadeRing = new THREE.Mesh(
      createAnnularRingGeometry(promenadeInnerR, promenadeOuterR, 120, 4.5, 4.5),
      smoothConcreteMat,
    );
    promenadeRing.position.y = 0.008;
    promenadeRing.receiveShadow = true;
    this.group.add(promenadeRing);

    const accentRing = new THREE.Mesh(
      createAnnularRingGeometry(COMPLEX_TARGET_RADIUS + 0.35, COMPLEX_TARGET_RADIUS + 0.72, 120, 4, 1),
      inlayMat,
    );
    accentRing.position.y = 0.016;
    accentRing.receiveShadow = true;
    this.group.add(accentRing);

    // Cuatro accesos radiales cardinales conectando la pista con el perímetro del complejo
    const linkSpan = Math.max(3.6, promenadeOuterR - COMPLEX_TARGET_RADIUS + 0.4);
    const linkGeo = new THREE.BoxGeometry(linkSpan, 0.022, 3.4);
    const linkBorderGeo = new THREE.BoxGeometry(linkSpan, 0.026, 0.24);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const rMid = (COMPLEX_TARGET_RADIUS + promenadeOuterR) * 0.5;
      const linkGroup = new THREE.Group();
      linkGroup.position.set(Math.cos(a) * rMid, 0, -Math.sin(a) * rMid);
      linkGroup.rotation.y = a;

      const strip = new THREE.Mesh(linkGeo, smoothConcreteMat);
      strip.position.y = 0.012;
      strip.receiveShadow = true;
      linkGroup.add(strip);

      for (const side of [-1, 1]) {
        const border = new THREE.Mesh(linkBorderGeo, brickMat);
        border.position.set(0, 0.015, side * 1.65);
        border.receiveShadow = true;
        linkGroup.add(border);
      }

      this.group.add(linkGroup);
    }

    // 3. Escalar y montar el complejo GLB a escala monumental manteniendo holgura segura antes del murete interior
    const metrics = complexModel.userData.complexMetrics as ComplexModelMetrics | undefined;
    let rawMaxRadius = metrics?.maxHorizontalRadius ?? 0;
    let rawVisibleHeight = metrics?.visibleHeight ?? 0;

    if (rawMaxRadius <= 0.01 || rawVisibleHeight <= 0.01) {
      complexModel.updateMatrixWorld(true);
      const fallbackBox = new THREE.Box3().setFromObject(complexModel);
      const fallbackSize = new THREE.Vector3();
      fallbackBox.getSize(fallbackSize);
      if (rawMaxRadius <= 0.01) {
        rawMaxRadius = Math.hypot(fallbackSize.x * 0.5, fallbackSize.z * 0.5);
      }
      if (rawVisibleHeight <= 0.01) {
        rawVisibleHeight = Math.max(0.1, fallbackBox.max.y);
      }
    }

    const scaleXZ = rawMaxRadius > 0.01 ? COMPLEX_TARGET_RADIUS / rawMaxRadius : 1;
    const proportionalVisibleHeight = rawVisibleHeight * scaleXZ;
    // Realce arquitectónico sutil en Y (máx. 1.45×) si el predio amplio deja la altura visible bajo ~10.2 m
    const verticalBoost =
      proportionalVisibleHeight < COMPLEX_TARGET_MIN_VISIBLE_HEIGHT
        ? Math.min(COMPLEX_MAX_VERTICAL_BOOST, COMPLEX_TARGET_MIN_VISIBLE_HEIGHT / proportionalVisibleHeight)
        : 1.0;
    const scaleY = scaleXZ * verticalBoost;

    complexModel.scale.set(scaleXZ, scaleY, scaleXZ);
    complexModel.position.set(0, 0.02, 0);
    this.group.add(complexModel);

    // 4. Calcular huella real del complejo ya montado para diagnóstico y despeje de árboles
    complexModel.updateMatrixWorld(true);
    const mountedBox = new THREE.Box3().setFromObject(complexModel);
    const mountedSize = new THREE.Vector3();
    mountedBox.getSize(mountedSize);
    const innerCurbCenter = TRACK_RADIUS - 5.2;
    const innerCurbFace = innerCurbCenter - 0.62;
    const innerLaneEdge = TRACK_RADIUS - LANE_WIDTH * 1.5;

    this.complexMountedMetrics = {
      width: Number(mountedSize.x.toFixed(2)),
      visibleHeight: Number(Math.max(0, mountedBox.max.y).toFixed(2)),
      totalHeight: Number(mountedSize.y.toFixed(2)),
      depth: Number(mountedSize.z.toFixed(2)),
      maxRadius: Number((rawMaxRadius * scaleXZ).toFixed(2)),
      clearanceToInnerCurbCenter: Number((innerCurbCenter - rawMaxRadius * scaleXZ).toFixed(2)),
      clearanceToInnerCurbFace: Number((innerCurbFace - rawMaxRadius * scaleXZ).toFixed(2)),
      clearanceToInnerLane: Number((innerLaneEdge - rawMaxRadius * scaleXZ).toFixed(2)),
      scaleXZ: Number(scaleXZ.toFixed(4)),
      scaleY: Number(scaleY.toFixed(4)),
      verticalBoost: Number(verticalBoost.toFixed(3)),
    };

    const complexFootprintBox = mountedBox.clone();
    const treeExclusionMargin = 4.5;
    complexFootprintBox.min.x -= treeExclusionMargin;
    complexFootprintBox.max.x += treeExclusionMargin;
    complexFootprintBox.min.z -= treeExclusionMargin;
    complexFootprintBox.max.z += treeExclusionMargin;

    // Árboles de enmarque muy escasos, fuera del volumen del complejo y nunca tapando la vista principal del título
    const candidateCount = 8;
    const candidateRadius = TRACK_RADIUS - 7.8;
    for (let i = 0; i < candidateCount; i++) {
      const a = ((i + 0.5) / candidateCount) * Math.PI * 2;
      if (a < 0.7 || a > Math.PI * 2 - 0.25) continue; // Despeja por completo la fachada protagonista de inicio
      const tx = Math.cos(a) * candidateRadius;
      const tz = -Math.sin(a) * candidateRadius;
      const insideComplexVolume =
        tx >= complexFootprintBox.min.x &&
        tx <= complexFootprintBox.max.x &&
        tz >= complexFootprintBox.min.z &&
        tz <= complexFootprintBox.max.z;
      if (insideComplexVolume) continue;

      const tree = models.tree.clone();
      tree.position.set(tx, 0, tz);
      tree.rotation.y = a * 1.9;
      tree.scale.setScalar(1.0);
      this.group.add(tree);
    }
  }

  private buildCentralCourtyard(
    courtyardMat: THREE.Material,
    smoothConcreteMat: THREE.Material,
    brickMat: THREE.Material,
    steelMat: THREE.Material,
    lampGlowMat: THREE.Material,
    desertSandMat: THREE.Material,
    models: LoadedModels,
  ): void {
    const innerFloor = new THREE.Mesh(
      new THREE.CircleGeometry(TRACK_RADIUS - 4.8, 72),
      courtyardMat,
    );
    innerFloor.rotation.x = -Math.PI / 2;
    innerFloor.position.y = -0.02;
    innerFloor.receiveShadow = true;
    this.group.add(innerFloor);

    const gardenRing = new THREE.Mesh(
      createAnnularRingGeometry(24, 38, 64, 6, 6),
      desertSandMat,
    );
    gardenRing.position.y = 0.01;
    gardenRing.receiveShadow = true;
    this.group.add(gardenRing);

    const treeCount = 14;
    for (let i = 0; i < treeCount; i++) {
      const a = (i / treeCount) * Math.PI * 2;
      const r = i % 2 === 0 ? 33 : 42;
      const tree = models.tree.clone();
      tree.position.set(Math.cos(a) * r, 0, -Math.sin(a) * r);
      tree.rotation.y = a * 2.1;
      tree.scale.setScalar(1.15);
      this.group.add(tree);
    }

    const plinth1 = new THREE.Mesh(new THREE.CylinderGeometry(14, 14.8, 0.7, 32), brickMat);
    plinth1.position.y = 0.35;
    plinth1.receiveShadow = true;
    plinth1.castShadow = true;
    this.group.add(plinth1);

    const plinth2 = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 12.2, 0.55, 32), smoothConcreteMat);
    plinth2.position.y = 0.95;
    plinth2.receiveShadow = true;
    plinth2.castShadow = true;
    this.group.add(plinth2);

    const centerRing = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.24, 12, 48), lampGlowMat);
    centerRing.rotation.x = Math.PI / 2;
    centerRing.position.y = 1.45;
    this.group.add(centerRing);

    const colCount = 8;
    for (let i = 0; i < colCount; i++) {
      const a = (i / colCount) * Math.PI * 2;
      const colGroup = new THREE.Group();
      colGroup.position.set(Math.cos(a) * 10.2, 1.2, -Math.sin(a) * 10.2);
      colGroup.rotation.y = a;

      const cA = new THREE.Mesh(new THREE.BoxGeometry(0.26, 7.2, 0.26), steelMat);
      cA.position.set(0, 3.5, -0.75);
      cA.rotation.x = 0.22;
      cA.castShadow = true;
      colGroup.add(cA);

      const cB = new THREE.Mesh(new THREE.BoxGeometry(0.26, 7.2, 0.26), steelMat);
      cB.position.set(0, 3.5, 0.75);
      cB.rotation.x = -0.22;
      cB.castShadow = true;
      colGroup.add(cB);

      const roofPanel = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.22, 8.6), steelMat);
      roofPanel.position.set(-1.2, 7.2, 0);
      roofPanel.rotation.x = i % 2 === 0 ? 0.16 : -0.16;
      roofPanel.castShadow = true;
      colGroup.add(roofPanel);

      this.group.add(colGroup);
    }

    const crownRing = new THREE.Mesh(new THREE.TorusGeometry(9.0, 0.35, 10, 48), steelMat);
    crownRing.rotation.x = Math.PI / 2;
    crownRing.position.y = 7.15;
    crownRing.castShadow = true;
    this.group.add(crownRing);
  }

  private buildStartFinishArch(
    steelMat: THREE.Material,
    brickMat: THREE.Material,
    smoothConcreteMat: THREE.Material,
    lampGlowMat: THREE.Material,
  ): void {
    const arch = new THREE.Group();
    trackToWorld(0, 0, 0, arch.position);
    arch.rotation.y = 0;

    const threshold = new THREE.Mesh(
      new THREE.BoxGeometry(LANE_WIDTH * 3.15, 0.025, 1.15),
      brickMat,
    );
    threshold.position.set(0, 0.015, 0);
    threshold.receiveShadow = true;
    arch.add(threshold);

    const thresholdLine = new THREE.Mesh(
      new THREE.BoxGeometry(LANE_WIDTH * 3.15, 0.028, 0.22),
      smoothConcreteMat,
    );
    thresholdLine.position.set(0, 0.018, 0);
    arch.add(thresholdLine);

    for (const side of [-1, 1]) {
      const px = side * 5.30;
      const pA = new THREE.Mesh(new THREE.BoxGeometry(0.22, 5.95, 0.22), steelMat);
      pA.position.set(px, 2.95, -0.52);
      pA.rotation.x = 0.16;
      pA.castShadow = true;
      arch.add(pA);

      const pB = new THREE.Mesh(new THREE.BoxGeometry(0.22, 5.95, 0.22), steelMat);
      pB.position.set(px, 2.95, 0.52);
      pB.rotation.x = -0.16;
      pB.castShadow = true;
      arch.add(pB);
    }

    const beam = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.40, 1.32), steelMat);
    beam.position.set(0, 5.95, 0);
    beam.castShadow = true;
    arch.add(beam);

    const glow = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.12, 1.38), lampGlowMat);
    glow.position.set(0, 5.75, 0);
    arch.add(glow);

    this.group.add(arch);
  }

  public spawnBurst(pos: THREE.Vector3, colorHex: number, count = 14, speed = 5.5): void {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.copy(pos);
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const up = 1.5 + Math.random() * 3.8;
      const radial = (0.4 + Math.random() * 0.8) * speed;
      const vel = new THREE.Vector3(Math.cos(ang) * radial, up, Math.sin(ang) * radial);
      const baseScale = 0.65 + Math.random() * 0.75;
      mesh.scale.setScalar(baseScale);
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vel,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        baseScale,
      });
    }
  }

  public update(playerPos: THREE.Vector3, dt: number): void {
    if (this.skyMesh) {
      this.skyMesh.position.set(playerPos.x, 0, playerPos.z);
    }
    this.sunLight.position.set(
      playerPos.x + this.sunOffset.x,
      this.sunOffset.y,
      playerPos.z + this.sunOffset.z,
    );
    this.sunLight.target.position.set(playerPos.x, 0, playerPos.z);
    this.sunLight.target.updateMatrixWorld();

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 12 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += 6 * dt;
      p.mesh.rotation.y += 5 * dt;
      const s = p.baseScale * (p.life / p.maxLife);
      p.mesh.scale.setScalar(Math.max(0.01, s));
    }
  }

  public reset(): void {
    for (const p of this.particles) {
      this.group.remove(p.mesh);
    }
    this.particles = [];
  }
}
