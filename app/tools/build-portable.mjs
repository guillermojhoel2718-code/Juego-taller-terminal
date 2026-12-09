import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, cp, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = path.resolve(appDir, '..');

function parseArgs(args) {
  const options = { withNode: false, requireNode: false, skipBuild: false, out: path.join(repoDir, 'portable') };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--with-node') options.withNode = true;
    else if (arg === '--require-node') { options.withNode = true; options.requireNode = true; }
    else if (arg === '--skip-build') options.skipBuild = true;
    else if (arg === '--out') {
      const value = args[++index];
      if (!value) throw new Error('Falta la ruta después de --out.');
      options.out = path.resolve(value);
    } else throw new Error(`Opción desconocida: ${arg}`);
  }
  return options;
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`${command} terminó con código ${code ?? 'desconocido'}.`)));
  });
}

async function exists(file) {
  try { await access(file); return true; } catch { return false; }
}

async function ensureWindowsNode(outDir, required) {
  const nodeExe = path.join(outDir, 'node', 'node.exe');
  if (await exists(nodeExe)) { console.log('Node.js portable ya está disponible.'); return; }
  const version = 'v22.14.0';
  const url = `https://nodejs.org/dist/${version}/node-${version}-win-x64.zip`;
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'plaza-node-'));
  const zipPath = path.join(tempDir, 'node.zip');
  try {
    console.log(`Descargando Node.js ${version} para Windows x64...`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await new Promise((resolve, reject) => {
      const stream = createWriteStream(zipPath);
      stream.once('error', reject);
      stream.once('finish', resolve);
      response.body.pipeTo(new WritableStream({ write(chunk) { stream.write(chunk); }, close() { stream.end(); }, abort(reason) { stream.destroy(reason); } })).catch(reject);
    });
    await mkdir(path.dirname(nodeExe), { recursive: true });
    if (process.platform === 'win32') {
      const extractDir = path.join(tempDir, 'extract');
      await mkdir(extractDir);
      await run('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath.replaceAll("'", "''")}' -DestinationPath '${extractDir.replaceAll("'", "''")}'`]);
      const candidate = path.join(extractDir, `node-${version}-win-x64`, 'node.exe');
      await cp(candidate, nodeExe);
    } else {
      const python = await findCommand(['python3', 'python']);
      if (!python) throw new Error('No se encontró Python para extraer el ZIP.');
      const extractDir = path.join(tempDir, 'extract');
      await mkdir(extractDir);
      await run(python, ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); n=next(x for x in z.namelist() if x.endswith("/node.exe")); open(sys.argv[2],"wb").write(z.read(n))', zipPath, nodeExe]);
    }
    console.log(`Node.js portable guardado en ${nodeExe}`);
  } catch (error) {
    await rm(nodeExe, { force: true });
    const message = `No fue posible descargar o extraer Node.js portable (${error.message}). El paquete se generará sin node/node.exe.`;
    if (required) throw new Error(`${message} --require-node exige que la descarga funcione.`);
    console.warn(`ADVERTENCIA: ${message}`);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

async function findCommand(commands) {
  for (const command of commands) {
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(command, ['--version'], { stdio: 'ignore' });
        child.once('error', reject);
        child.once('exit', (code) => code === 0 ? resolve() : reject(new Error('no disponible')));
      });
      return command;
    } catch { /* probar el siguiente */ }
  }
  return null;
}

const serverSource = String.raw`import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'app');
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.wasm':'application/wasm', '.glb':'model/gltf-binary', '.gltf':'model/gltf+json', '.task':'application/octet-stream', '.bin':'application/octet-stream', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.svg':'image/svg+xml', '.ttf':'font/ttf', '.otf':'font/otf', '.woff':'font/woff', '.woff2':'font/woff2', '.mp3':'audio/mpeg', '.wav':'audio/wav', '.ogg':'audio/ogg', '.ico':'image/x-icon' };
function listen(port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch { res.writeHead(400).end('Solicitud inválida'); return; }
      if (pathname.includes('..') || pathname.includes('\\')) { res.writeHead(403).end('Prohibido'); return; }
      const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const file = path.resolve(root, relative);
      if (!file.startsWith(root + path.sep)) { res.writeHead(403).end('Prohibido'); return; }
      try {
        if (!(await stat(file)).isFile()) throw new Error('No es archivo');
        const body = await readFile(file);
        const headers = { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream' };
        if (path.extname(file).toLowerCase() === '.html') headers['Cache-Control'] = 'no-cache';
        res.writeHead(200, headers).end(body);
      } catch { res.writeHead(404, { 'Content-Type':'text/plain; charset=utf-8' }).end('No encontrado'); }
    });
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
const first = Number(process.env.PORT || 5173);
let server;
for (let offset = 0; offset <= 20; offset += 1) {
  const port = first === 0 ? 0 : first + offset;
  try { server = await listen(port); break; } catch (error) { if (error.code !== 'EADDRINUSE' || offset === 20) throw error; }
}
const address = server.address();
const url = 'http://127.0.0.1:' + address.port + '/';
console.log('Juego listo en ' + url + '\nPara cerrar, pulsa Ctrl+C o cierra esta ventana.');
if (process.env.NO_OPEN !== '1') {
  const platform = process.platform;
  if (platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached:true, stdio:'ignore' }).unref();
  else if (platform === 'darwin') spawn('open', [url], { detached:true, stdio:'ignore' }).unref();
  else spawn('xdg-open', [url], { detached:true, stdio:'ignore' }).unref();
}
`;

const batch = String.raw`@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo ============================================================
echo PLAZA ESCAPADA VIRTUAL - CENTRO COMUNITARIO SAN LUIS (PORTABLE OFFLINE)
echo ============================================================
if exist "%~dp0node\node.exe" (
  "%~dp0node\node.exe" "%~dp0serve.mjs"
  if errorlevel 1 pause
  exit /b
)
where node >nul 2>&1
if not errorlevel 1 (
  node "%~dp0serve.mjs"
  if errorlevel 1 pause
  exit /b
)
where py >nul 2>&1
if not errorlevel 1 (
  start "" "http://127.0.0.1:5173/"
  py -m http.server 5173 --bind 127.0.0.1 --directory "%~dp0app"
  if errorlevel 1 pause
  exit /b
)
where python >nul 2>&1
if not errorlevel 1 (
  start "" "http://127.0.0.1:5173/"
  python -m http.server 5173 --bind 127.0.0.1 --directory "%~dp0app"
  if errorlevel 1 pause
  exit /b
)
echo No se encontro Node.js portable, Node.js, Python ni el iniciador py.
echo Instala Node.js o Python, o vuelve a generar el paquete con --with-node.
pause
`;

const readme = `PLAZA ESCAPADA VIRTUAL - PAQUETE PORTABLE OFFLINE

JUGAR EN OTRO EQUIPO WINDOWS
1. Copia la carpeta completa portable a tu equipo Windows.
2. Abre la carpeta y haz doble clic en Iniciar_Juego.bat.
3. Se abrirá el juego en el navegador predeterminado. Para cerrar, cierra la ventana negra.

WEBCAM Y PRIVACIDAD
La webcam funciona desde http://127.0.0.1 sin internet. El video y el procesamiento de manos permanecen localmente en tu equipo.

CONTROLES
Con una mano, haz swipes rápidos: arriba para saltar, abajo para agacharte, izquierda/derecha para cambiar de carril.
El selector Normal/Rápido/Ultra cambia la velocidad del juego.
También puedes usar teclado: flechas o A/D para carriles, Espacio/Arriba para saltar, Abajo/S para agacharte, R para reiniciar y P para pausar.
`;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.skipBuild) {
    await run('npm', ['run', 'build'], { cwd: appDir });
    await run(process.execPath, ['tools/check-offline.mjs'], { cwd: appDir });
  }
  const distDir = path.join(appDir, 'dist');
  const required = ['index.html', 'models/centro_san_luis_complejo_v1.glb', 'mediapipe/hand_landmarker.task'];
  for (const file of required) {
    const target = path.join(distDir, file);
    if (!(await exists(target)) || !(await stat(target)).isFile()) throw new Error(`Falta un archivo obligatorio en app/dist/: ${file}`);
  }
  await rm(options.out, { recursive: true, force: true });
  await mkdir(options.out, { recursive: true });
  await cp(distDir, path.join(options.out, 'app'), {
    recursive: true,
    filter: (source) => !/\.fbx$/i.test(source) && !/(^|[\\/])temp_[^\\/]*$/i.test(source),
  });
  await import('node:fs/promises').then(({ writeFile }) => Promise.all([
    writeFile(path.join(options.out, 'serve.mjs'), serverSource, 'utf8'),
    writeFile(path.join(options.out, 'Iniciar_Juego.bat'), batch.replace(/\n/g, '\r\n'), 'binary'),
    writeFile(path.join(options.out, 'LEEME.txt'), readme, 'utf8'),
  ]));
  if (options.withNode) await ensureWindowsNode(options.out, options.requireNode);
  console.log(`Paquete portable generado en: ${options.out}`);
}

main().catch((error) => {
  console.error(`Error al generar el paquete portable: ${error.message}`);
  process.exitCode = 1;
});
