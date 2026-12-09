import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appDir = path.resolve(__dirname, '..');
const publicDir = path.join(appDir, 'public');

function assertNonEmptyFile(relativePath, minBytes = 1) {
  const fullPath = path.join(publicDir, relativePath);
  assert.ok(fs.existsSync(fullPath), `Falta archivo requerido: public/${relativePath}`);
  const stat = fs.statSync(fullPath);
  assert.ok(stat.isFile(), `No es un archivo regular: public/${relativePath}`);
  assert.ok(
    stat.size >= minBytes,
    `Archivo demasiado pequeño (${stat.size} B < ${minBytes} B): public/${relativePath}`,
  );
  return stat.size;
}

test('El modelo arquitectónico centro_san_luis_complejo_v1.glb existe y no está vacío', () => {
  const size = assertNonEmptyFile('models/centro_san_luis_complejo_v1.glb', 1024 * 1024);
  assert.ok(size > 1_000_000, `Tamaño inesperado del complejo GLB: ${size}`);
});

test('Los 7 modelos base del corredor y mobiliario existen en public/assets/models/', () => {
  const requiredModels = [
    'avatar.glb',
    'bench.glb',
    'tree.glb',
    'pergola.glb',
    'barrier.glb',
    'bollard.glb',
    'token.glb',
  ];

  for (const fileName of requiredModels) {
    assertNonEmptyFile(path.join('assets', 'models', fileName), 100);
  }
});

test('El modelo MediaPipe hand_landmarker.task existe y no está vacío', () => {
  assertNonEmptyFile('mediapipe/hand_landmarker.task', 1024 * 100);
});

test('Los binarios WASM de MediaPipe existen en public/mediapipe/wasm/', () => {
  const wasmDir = path.join(publicDir, 'mediapipe', 'wasm');
  assert.ok(fs.existsSync(wasmDir), 'Falta el directorio public/mediapipe/wasm/');
  const entries = fs.readdirSync(wasmDir);
  const wasmFiles = entries.filter((name) => name.endsWith('.wasm'));
  const jsFiles = entries.filter((name) => name.endsWith('.js'));

  assert.ok(wasmFiles.length >= 1, 'No se encontraron archivos .wasm en public/mediapipe/wasm/');
  assert.ok(jsFiles.length >= 1, 'No se encontraron loaders .js en public/mediapipe/wasm/');

  for (const fileName of [...wasmFiles, ...jsFiles]) {
    assertNonEmptyFile(path.join('mediapipe', 'wasm', fileName), 100);
  }
});
