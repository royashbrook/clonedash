import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
const root = resolve('dist'), port = Number(process.env.PORT || 4191);
// The browser derives the sign-in form's Origin from the document policy.
const policy = (await readFile(resolve(root, '_headers'), 'utf8')).match(/^\s*Referrer-Policy:\s*(\S+)/im)[1];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
http.createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    // like the host: everything in dist but _headers (the worker precaches /.vite/manifest.json)
    if (path === '/_headers') { res.writeHead(404).end(); return; }
    const file = resolve(root, `.${path === '/' ? '/index.html' : path}`);
    if (!file.startsWith(root + '/')) { res.writeHead(403).end(); return; }
    const data = await readFile(file);
    if (extname(file) === '.html') res.setHeader('Referrer-Policy', policy);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(data);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Clone Dash: http://127.0.0.1:${port}`));
