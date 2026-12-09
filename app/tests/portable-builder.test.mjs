import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const builder = path.join(appDir, 'tools', 'build-portable.mjs');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'plaza-portable-test-'));
const portableDir = path.join(tempRoot, 'portable');

test('genera paquete portable offline y sirve sus recursos con los MIME correctos', async (t) => {
  const build = spawn(process.execPath, [builder, '--skip-build', '--out', portableDir], { cwd: appDir, stdio: 'inherit' });
  const buildCode = await new Promise((resolve, reject) => {
    build.once('error', reject);
    build.once('exit', resolve);
  });
  assert.equal(buildCode, 0, 'el generador debe completar correctamente');

  for (const relative of [
    'Iniciar_Juego.bat', 'serve.mjs', 'LEEME.txt', 'app/index.html',
    'app/models/centro_san_luis_complejo_v1.glb', 'app/mediapipe/hand_landmarker.task',
  ]) {
    assert.ok((await stat(path.join(portableDir, relative))).isFile(), `debe existir ${relative}`);
  }
  const batch = await readFile(path.join(portableDir, 'Iniciar_Juego.bat'), 'utf8');
  assert.match(batch, /\r\n/, 'el BAT usa saltos CRLF');
  assert.doesNotMatch(batch.replace(/\r\n/g, ''), /(?<!\r)\n/, 'todas las líneas del BAT usan CRLF');
  assert.ok(batch.indexOf('node\\node.exe') < batch.indexOf('where node'), 'prioriza Node portable');
  assert.match(batch, /where node/);
  assert.match(batch, /where py/);
  assert.match(batch, /where python/);

  const server = spawn(process.execPath, [path.join(portableDir, 'serve.mjs')], {
    cwd: portableDir,
    env: { ...process.env, NO_OPEN: '1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) server.kill('SIGTERM');
    await Promise.race([
      new Promise((resolve) => server.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
    await rm(tempRoot, { recursive: true, force: true });
  });

  const startup = await new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`Servidor no inició: ${output}`)), 5000);
    server.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    server.once('error', (error) => { clearTimeout(timeout); reject(error); });
    server.once('exit', (code) => { clearTimeout(timeout); reject(new Error(`Servidor terminó antes de iniciar (${code}): ${output}`)); });
  });
  const checks = [
    ['/', 'text/html'],
    ['/models/centro_san_luis_complejo_v1.glb', 'model/gltf-binary'],
    ['/mediapipe/hand_landmarker.task', 'application/octet-stream'],
  ];
  for (const [resource, expectedType] of checks) {
    const response = await fetch(new URL(resource, startup));
    assert.equal(response.status, 200, `${resource} responde HTTP 200`);
    assert.match(response.headers.get('content-type') || '', new RegExp(`^${expectedType.replaceAll('/', '\\/')}`));
    await response.arrayBuffer();
  }
  assert.match((await (await fetch(startup)).text()), /<html/i);
});
