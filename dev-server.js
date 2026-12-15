// Local preview only: `npm install && npm run dev`, then open http://localhost:3000
// Vercel does not use this file.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import handler from './api/items.js';
import prestige from './api/prestige.js';

const port = process.env.PORT || 3000;

http.createServer(async (req, res) => {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
  let path = req.url.split('?')[0];
  // Mimic middleware.js: a "prestige" address only ever shows the Prestige Day page
  if ((req.headers.host || '').includes('prestige') && !['/api/prestige', '/prestige-icon.svg', '/prestige.html'].includes(path)) {
    if (path.startsWith('/api/')) { res.statusCode = 404; return res.end('Not found'); }
    path = '/prestige.html';
  }
  if (path === '/api/prestige') return prestige(req, res);
  if (req.url.startsWith('/api/items')) return handler(req, res);
  const types = { '.png': 'image/png', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml' };
  const ext = Object.keys(types).find((e) => path.endsWith(e));
  try {
    if (ext && !path.includes('..')) {
      res.setHeader('Content-Type', types[ext]);
      return res.end(await readFile(new URL('.' + path, import.meta.url)));
    }
  } catch { res.statusCode = 404; return res.end('Not found'); }
  const html = await readFile(new URL('./index.html', import.meta.url));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(html);
}).listen(port, () => console.log(`Christmas planner running at http://localhost:${port}`));
