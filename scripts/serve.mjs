// A small server for the demos: node scripts/serve.mjs [port] [host].
// The page asks for all its files at once, more than python's http.server
// answers without dropping some.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg',
};
const [port = '4180', host = '127.0.0.1'] = process.argv.slice(2);

const sizeOf = file => {
  try {
    const found = statSync(file);
    return found.isDirectory() ? -1 : found.size;
  } catch {
    return -2;
  }
};

createServer((request, response) => {
  let path;
  try {
    path = normalize(decodeURIComponent(new URL(request.url, 'http://here').pathname));
  } catch {
    path = '';
  }
  let file = join(ROOT, path);
  const hidden = !path || !file.startsWith(ROOT) || path.split(sep).some(part => part.startsWith('.'));
  let size = hidden ? -2 : sizeOf(file);
  if (size === -1) {
    if (!path.endsWith(sep)) return response.writeHead(301, { location: `${path.replaceAll(sep, '/')}/` }).end();
    file = join(file, 'index.html');
    size = sizeOf(file);
  }
  if (size < 0) return response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  response.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'content-length': size, 'cache-control': 'no-store' });
  if (request.method === 'HEAD') return response.end();
  createReadStream(file).on('error', () => response.destroy()).pipe(response);
}).listen(Number(port), host, () => console.log(`http://${host}:${port}/demo/human-vs-bots/`));
