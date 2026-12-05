// Local preview only: `npm install && npm run dev`, then open http://localhost:3000
// Vercel does not use this file.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import handler from './api/items.js';

const port = process.env.PORT || 3000;

http.createServer(async (req, res) => {
  if (req.url.startsWith('/api/items')) {
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (obj) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
    return handler(req, res);
  }
  const types = { '.png': 'image/png', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json' };
  const path = req.url.split('?')[0];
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
