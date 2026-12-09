import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(appDir, '..');

const LEGACY_ASSETS_DIR = path.join(
  repoRoot,
  'plaza-escapada-virtual-da7518cd-781d-4d6d-8d73-56101f85c794',
  'assets',
);
const COMPLEX_GLB_SRC = path.join(repoRoot, 'centro_san_luis_complejo_v1.glb');
const MEDIAPIPE_WASM_SRC = path.join(appDir, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');

const PUBLIC_ASSETS_DEST = path.join(appDir, 'public', 'assets');
const PUBLIC_COMPLEX_DEST = path.join(appDir, 'public', 'models', 'centro_san_luis_complejo_v1.glb');
const PUBLIC_WASM_DEST = path.join(appDir, 'public', 'mediapipe', 'wasm');
const PUBLIC_HAND_MODEL_DEST = path.join(appDir, 'public', 'mediapipe', 'hand_landmarker.task');

const HAND_LANDMARKER_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function copyDirectory(src, dest, label) {
  if (!fs.existsSync(src)) {
    throw new Error(`No se encontró origen para ${label}: ${src}`);
  }
  ensureDir(dest);
  fs.cpSync(src, dest, { recursive: true, force: true });
  const entries = fs.readdirSync(dest);
  console.log(`[setup] Copiado ${label} -> ${path.relative(appDir, dest)} (${entries.length} entradas)`);
}

function copyFile(src, dest, label) {
  if (!fs.existsSync(src)) {
    throw new Error(`No se encontró archivo origen para ${label}: ${src}`);
  }
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
  const stat = fs.statSync(dest);
  console.log(`[setup] Copiado ${label} -> ${path.relative(appDir, dest)} (${formatBytes(stat.size)})`);
}

async function ensureHandLandmarkerModel() {
  ensureDir(path.dirname(PUBLIC_HAND_MODEL_DEST));
  if (fs.existsSync(PUBLIC_HAND_MODEL_DEST)) {
    const stat = fs.statSync(PUBLIC_HAND_MODEL_DEST);
    if (stat.size > 0) {
      console.log(
        `[setup] Modelo MediaPipe existente: ${path.relative(appDir, PUBLIC_HAND_MODEL_DEST)} (${formatBytes(stat.size)})`,
      );
      return;
    }
  }

  console.log(`[setup] Descargando hand_landmarker.task desde ${HAND_LANDMARKER_URL} ...`);
  const response = await fetch(HAND_LANDMARKER_URL, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(
      `Error descargando hand_landmarker.task: HTTP ${response.status} ${response.statusText}`,
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.length === 0) {
    throw new Error('hand_landmarker.task descargado está vacío (0 bytes).');
  }

  const tmpPath = `${PUBLIC_HAND_MODEL_DEST}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, PUBLIC_HAND_MODEL_DEST);
  console.log(
    `[setup] Descargado hand_landmarker.task -> ${path.relative(appDir, PUBLIC_HAND_MODEL_DEST)} (${formatBytes(buffer.length)})`,
  );
}

async function main() {
  console.log('[setup] Preparando activos locales 100% offline...');
  copyDirectory(LEGACY_ASSETS_DIR, PUBLIC_ASSETS_DEST, 'assets del juego base');
  copyFile(COMPLEX_GLB_SRC, PUBLIC_COMPLEX_DEST, 'modelo complejo San Luis (.glb)');
  copyDirectory(MEDIAPIPE_WASM_SRC, PUBLIC_WASM_DEST, 'MediaPipe WASM');
  await ensureHandLandmarkerModel();
  console.log('[setup] Todos los activos offline están listos.');
}

main().catch((err) => {
  console.error('[setup] Error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
