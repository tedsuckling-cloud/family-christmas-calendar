// Keeps the Prestidge Day page and the family planner apart.
// Any web address with "prestidge" in it (e.g. prestidge-day.vercel.app) only ever
// shows the Prestidge Day page: the planner, its data and its files are unreachable there.
import { rewrite, next } from '@vercel/edge';

const PRESTIGE_OK = new Set(['/api/prestige', '/prestige-icon.svg', '/prestidge.html', '/prestidge.webmanifest', '/prestidge-sw.js']);

export default function middleware(request) {
  const url = new URL(request.url);
  if (!/prestid?ge/.test(url.hostname)) return next();
  if (PRESTIGE_OK.has(url.pathname) || url.pathname.startsWith('/icons/prestidge-')) return next();
  if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
  return rewrite(new URL('/prestidge.html', request.url));
}
