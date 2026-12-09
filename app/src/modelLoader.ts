import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export interface LoadedModels {
  avatar: THREE.Group;
  bench: THREE.Group;
  tree: THREE.Group;
  pergola: THREE.Group;
  barrier: THREE.Group;
  bollard: THREE.Group;
  token: THREE.Group;
}

export interface ComplexModelMetrics {
  size: THREE.Vector3;
  visibleHeight: number;
  maxHorizontalRadius: number;
  groundY: number;
  meshCount: number;
  instancedMeshCount: number;
  culledInteriorCount: number;
  triangleCount: number;
}

export interface AvatarJoints {
  root: THREE.Object3D;
  hips: THREE.Object3D | null;
  head: THREE.Object3D | null;
  armLeft: THREE.Object3D | null;
  armRight: THREE.Object3D | null;
  legLeft: THREE.Object3D | null;
  legRight: THREE.Object3D | null;
  isCustomGlb: boolean;
}

function resolvePublicUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

const loader = new GLTFLoader();
let meshoptReadyPromise: Promise<void> | null = null;

async function ensureMeshoptReady(): Promise<void> {
  if (!meshoptReadyPromise) {
    meshoptReadyPromise = (async () => {
      if (MeshoptDecoder && 'ready' in MeshoptDecoder && MeshoptDecoder.ready) {
        await MeshoptDecoder.ready;
      }
      loader.setMeshoptDecoder(MeshoptDecoder);
    })();
  }
  await meshoptReadyPromise;
}

const CAMERA_NODE_PATTERN = /3D[\s_]*View|Camera/i;

// Mobiliario interior de muy alta densidad poligonal no visible desde la pista exterior
const INTERIOR_CLUTTER_PATTERN =
  /PLANTA_INTERIOR|Macetero|Mesa_dupla|Chair|iMac|MAC_MAC|Steelcase|Enscape|Bookcase|Whiteboard|KOKUYO|11_770|62_6_2|LowStool|SILLON|Bidet|Urinal|Floor-Lamp|Pivot_Table|Mesa_Circular|Toilet|Sink|Inodoro|Lavabo|Sanitario|Locker|Casillero|Desk|Estuche|Libreta/i;

interface ComplexMaterialPalette {
  limestone: THREE.MeshStandardMaterial;
  sandstone: THREE.MeshStandardMaterial;
  terracottaAccent: THREE.MeshStandardMaterial;
  bronzeSteel: THREE.MeshStandardMaterial;
  sunsetGlass: THREE.MeshStandardMaterial;
}

function createMaquettePalette(): ComplexMaterialPalette {
  // Paleta de maqueta arquitectónica cálida integrada al atardecer
  return {
    limestone: new THREE.MeshStandardMaterial({
      name: 'SanLuis_LimestoneMaquette',
      color: 0xe9dccb,
      roughness: 0.83,
      metalness: 0.03,
    }),
    sandstone: new THREE.MeshStandardMaterial({
      name: 'SanLuis_SandstoneBase',
      color: 0xdfd0bc,
      roughness: 0.82,
      metalness: 0.04,
    }),
    terracottaAccent: new THREE.MeshStandardMaterial({
      name: 'SanLuis_TerracottaAccent',
      color: 0xcfa686,
      roughness: 0.80,
      metalness: 0.04,
    }),
    bronzeSteel: new THREE.MeshStandardMaterial({
      name: 'SanLuis_BronzeSteel',
      color: 0x4c443d,
      roughness: 0.50,
      metalness: 0.46,
    }),
    sunsetGlass: new THREE.MeshStandardMaterial({
      name: 'SanLuis_SunsetGlazing',
      color: 0x7f9aa9,
      roughness: 0.24,
      metalness: 0.36,
    }),
  };
}

function selectMaquetteMaterial(
  meshName: string,
  isInstanced: boolean,
  palette: ComplexMaterialPalette,
): THREE.MeshStandardMaterial {
  if (!isInstanced) {
    return palette.limestone;
  }
  if (/Acristalado|Ventana|Janela|vidrio|Glass/i.test(meshName)) {
    return palette.sunsetGlass;
  }
  if (/Mullion|Railing|Cerco|Barrotes|cables/i.test(meshName)) {
    return palette.bronzeSteel;
  }
  if (/Wall_Panel|ornamental|Puerta|Planter_Bench/i.test(meshName)) {
    return palette.terracottaAccent;
  }
  if (/Parqueo/i.test(meshName)) {
    return palette.sandstone;
  }
  return palette.limestone;
}

function getMeshTriangleCount(mesh: THREE.Mesh): number {
  const geo = mesh.geometry;
  const baseTris = geo.index
    ? geo.index.count / 3
    : geo.attributes.position
      ? geo.attributes.position.count / 3
      : 0;
  const instances = (mesh as THREE.InstancedMesh).isInstancedMesh
    ? (mesh as THREE.InstancedMesh).count
    : 1;
  return Math.round(baseTris * instances);
}

/**
 * Calcula la cota real de desplante arquitectónico ignorando faldones o zapatas
 * subterráneas de Revit (por ejemplo Toposolid que desciende a -16 m mientras
 * el 99% del complejo descansa sobre el nivel ±0.00).
 */
function estimateArchitecturalGroundY(
  meshes: THREE.Mesh[],
  meshBoxMinY: number,
): number {
  const primaryMesh = meshes.find((m) => !(m as THREE.InstancedMesh).isInstancedMesh);
  if (!primaryMesh) return meshBoxMinY;

  const pos = primaryMesh.geometry.attributes.position;
  if (!pos || pos.count < 200) return meshBoxMinY;

  const targetSamples = 20000;
  const stride = Math.max(1, Math.floor(pos.count / targetSamples));
  const ys: number[] = [];
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i += stride) {
    v.fromBufferAttribute(pos, i).applyMatrix4(primaryMesh.matrixWorld);
    if (Number.isFinite(v.y)) {
      ys.push(v.y);
    }
  }
  if (ys.length < 50) return meshBoxMinY;

  ys.sort((a, b) => a - b);
  const p01 = ys[Math.floor(ys.length * 0.01)];

  // Si existe una falda/cimentación subterránea profunda por debajo del nivel principal,
  // apoyamos el nivel arquitectónico principal en y = 0 (ocultando la cimentación bajo la explanada).
  if (p01 - meshBoxMinY > 2.0) {
    return Math.min(0, p01 - 0.05);
  }
  return meshBoxMinY;
}

function computeMaxHorizontalRadius(meshes: THREE.Mesh[]): number {
  let maxR = 0;
  const v = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const tempBox = new THREE.Box3();

  for (const mesh of meshes) {
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
      const inst = mesh as THREE.InstancedMesh;
      if (!inst.boundingBox) inst.computeBoundingBox();
      if (!inst.boundingBox) continue;
      tempBox.copy(inst.boundingBox).applyMatrix4(inst.matrixWorld);
      for (const x of [tempBox.min.x, tempBox.max.x]) {
        for (const z of [tempBox.min.z, tempBox.max.z]) {
          corner.set(x, 0, z);
          const r = Math.hypot(corner.x, corner.z);
          if (r > maxR) maxR = r;
        }
      }
    } else {
      const pos = mesh.geometry.attributes.position;
      if (!pos) continue;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const r = Math.hypot(v.x, v.z);
        if (r > maxR) maxR = r;
      }
    }
  }
  return maxR;
}

function prepareModel(scene: THREE.Group, targetHeight?: number): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(scene);

  scene.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });

  // Calcular bounding box y apoyar en y = 0 centrado en X/Z
  const box = new THREE.Box3().setFromObject(scene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  if (targetHeight && size.y > 0.001) {
    const scale = targetHeight / size.y;
    scene.scale.multiplyScalar(scale);
    box.setFromObject(scene);
    box.getCenter(center);
  }

  scene.position.x -= center.x;
  scene.position.z -= center.z;
  scene.position.y -= box.min.y;

  return wrapper;
}

async function loadGlb(url: string, targetHeight?: number): Promise<THREE.Group> {
  const gltf = await loader.loadAsync(url);
  return prepareModel(gltf.scene, targetHeight);
}

/**
 * Carga los modelos modulares de avatar y mobiliario urbano desde public/assets/models/.
 */
export async function loadAllModels(): Promise<LoadedModels> {
  const [avatar, bench, tree, pergola, barrier, bollard, token] = await Promise.all([
    loadGlb(resolvePublicUrl('assets/models/avatar.glb'), 1.75),
    loadGlb(resolvePublicUrl('assets/models/bench.glb'), 0.84),
    loadGlb(resolvePublicUrl('assets/models/tree.glb'), 4.2),
    loadGlb(resolvePublicUrl('assets/models/pergola.glb'), 3.05),
    loadGlb(resolvePublicUrl('assets/models/barrier.glb'), 0.96),
    loadGlb(resolvePublicUrl('assets/models/bollard.glb'), 1.48),
    loadGlb(resolvePublicUrl('assets/models/token.glb'), 0.72),
  ]);

  // Orientar el avatar hacia -Z local (tangente del circuito circular)
  avatar.children[0].rotation.y = Math.PI;

  return { avatar, bench, tree, pergola, barrier, bollard, token };
}

/**
 * Carga el complejo arquitectónico Centro Comunitario San Luis (`centro_san_luis_complejo_v1.glb`)
 * usando MeshoptDecoder local, removiendo nodos de cámara/mobiliario interior pesado,
 * aplicando acabado de maqueta arquitectónica cálida al atardecer y centrando en X/Z con desplante en y = 0.
 * Si ocurre cualquier fallo, registra advertencia y devuelve `null` para activar el fallback procedural.
 */
export async function loadComplexModel(): Promise<THREE.Group | null> {
  try {
    await ensureMeshoptReady();
    const url = resolvePublicUrl('models/centro_san_luis_complejo_v1.glb');
    const gltf = await loader.loadAsync(url);
    const root = gltf.scene;

    // 1. Retirar nodos de cámara (ej. "3D View: {3D}") y mobiliario interior de altísima densidad
    const nodesToRemove: THREE.Object3D[] = [];
    let culledInteriorCount = 0;

    root.traverse((child) => {
      if ((child as THREE.Camera).isCamera || CAMERA_NODE_PATTERN.test(child.name)) {
        nodesToRemove.push(child);
        return;
      }
      if ((child as THREE.InstancedMesh).isInstancedMesh && INTERIOR_CLUTTER_PATTERN.test(child.name)) {
        nodesToRemove.push(child);
        culledInteriorCount++;
      }
    });

    for (const node of nodesToRemove) {
      node.parent?.remove(node);
      if ((node as THREE.Mesh).isMesh) {
        (node as THREE.Mesh).geometry?.dispose();
      }
    }

    // 2. Aplicar paleta de maqueta arquitectónica cálida y configurar sombras/culling
    const palette = createMaquettePalette();
    const oldMaterials = new Set<THREE.Material>();
    const retainedMeshes: THREE.Mesh[] = [];
    let meshCount = 0;
    let instancedMeshCount = 0;
    let triangleCount = 0;

    root.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      const isInstanced = Boolean((mesh as THREE.InstancedMesh).isInstancedMesh);

      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) oldMaterials.add(m);
      } else if (mesh.material) {
        oldMaterials.add(mesh.material);
      }

      mesh.material = selectMaquetteMaterial(mesh.name || '', isInstanced, palette);
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;

      const tris = getMeshTriangleCount(mesh);
      triangleCount += tris;

      if (isInstanced) {
        const inst = mesh as THREE.InstancedMesh;
        inst.computeBoundingBox();
        inst.computeBoundingSphere();
        // Proyección de sombras controlada para mantener FPS altos sin saturar el shadow map
        inst.castShadow = tris <= 60000;
        instancedMeshCount++;
      } else {
        mesh.geometry.computeBoundingBox();
        mesh.geometry.computeBoundingSphere();
        mesh.castShadow = true;
        meshCount++;
      }

      retainedMeshes.push(mesh);
    });

    for (const mat of oldMaterials) {
      mat.dispose();
    }

    if (retainedMeshes.length === 0) {
      console.warn('[modelLoader] El GLB del complejo San Luis no contiene mallas válidas; usando fallback.');
      return null;
    }

    // 3. Calcular Box3 únicamente sobre mallas reales (sin cámaras) y centrar en X/Z con desplante en y = 0
    root.updateMatrixWorld(true);
    const meshBox = new THREE.Box3();
    const tempBox = new THREE.Box3();

    for (const mesh of retainedMeshes) {
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
        const inst = mesh as THREE.InstancedMesh;
        if (inst.boundingBox) {
          tempBox.copy(inst.boundingBox).applyMatrix4(inst.matrixWorld);
          meshBox.union(tempBox);
        }
      } else if (mesh.geometry.boundingBox) {
        tempBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        meshBox.union(tempBox);
      }
    }

    if (meshBox.isEmpty()) {
      console.warn('[modelLoader] Bounding box vacío para el complejo San Luis; usando fallback.');
      return null;
    }

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    meshBox.getSize(size);
    meshBox.getCenter(center);

    const groundY = estimateArchitecturalGroundY(retainedMeshes, meshBox.min.y);

    const wrapper = new THREE.Group();
    wrapper.name = 'CentroSanLuisComplex';
    root.position.x -= center.x;
    root.position.z -= center.z;
    root.position.y -= groundY;
    wrapper.add(root);

    // Recalcular matrices y radio horizontal máximo exacto ya centrado en wrapper
    wrapper.updateMatrixWorld(true);
    const maxHorizontalRadius = computeMaxHorizontalRadius(retainedMeshes);

    const visibleHeight = Math.max(0.1, meshBox.max.y - groundY);

    const metrics: ComplexModelMetrics = {
      size,
      visibleHeight,
      maxHorizontalRadius: maxHorizontalRadius > 0.01 ? maxHorizontalRadius : Math.hypot(size.x * 0.5, size.z * 0.5),
      groundY,
      meshCount,
      instancedMeshCount,
      culledInteriorCount,
      triangleCount,
    };
    wrapper.userData.complexMetrics = metrics;

    return wrapper;
  } catch (err) {
    console.warn('[modelLoader] No se pudo cargar centro_san_luis_complejo_v1.glb; activando fallback procedural:', err);
    return null;
  }
}

export async function loadCustomGlbFromFile(file: File): Promise<THREE.Group> {
  await ensureMeshoptReady();
  const url = URL.createObjectURL(file);
  try {
    const model = await loadGlb(url, 1.78);
    return model;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function extractAvatarJoints(avatarGroup: THREE.Group, isCustomGlb = false): AvatarJoints {
  return {
    root: avatarGroup,
    hips: avatarGroup.getObjectByName('Hips') ?? null,
    head: avatarGroup.getObjectByName('Head') ?? null,
    armLeft: avatarGroup.getObjectByName('ArmLeft') ?? null,
    armRight: avatarGroup.getObjectByName('ArmRight') ?? null,
    legLeft: avatarGroup.getObjectByName('LegLeft') ?? null,
    legRight: avatarGroup.getObjectByName('LegRight') ?? null,
    isCustomGlb,
  };
}

const AVATAR_PALETTES = [
  { jacket: 0xc85232, pack: 0x2a6f7f, visor: 0x22d3ee, sole: 0xf5b041 }, // Terracota
  { jacket: 0x2563eb, pack: 0x1e293b, visor: 0x38bdf8, sole: 0xfacc15 }, // Cobalto
  { jacket: 0xd97706, pack: 0x3f2e21, visor: 0xfef08a, sole: 0xef4444 }, // Ámbar
];

export function applyAvatarPalette(avatarGroup: THREE.Group, paletteIndex: number): void {
  const pal = AVATAR_PALETTES[paletteIndex % AVATAR_PALETTES.length];
  avatarGroup.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (!mat || !mat.name) return;
    if (mat.name.includes('Jacket')) mat.color.setHex(pal.jacket);
    else if (mat.name.includes('Pack')) mat.color.setHex(pal.pack);
    else if (mat.name.includes('Sole')) mat.color.setHex(pal.sole);
    else if (mat.name.includes('Visor')) {
      mat.color.setHex(pal.visor);
      mat.emissive.setHex(pal.visor);
    }
  });
}
