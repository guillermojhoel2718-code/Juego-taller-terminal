import http from 'node:http';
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
