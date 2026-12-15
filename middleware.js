// Keeps the Prestige Day page and the family planner apart.
// Any web address with "prestige" in it (e.g. prestige-day.vercel.app) only ever
// shows the Prestige Day page: the planner, its data and its files are unreachable there.
import { rewrite, next } from '@vercel/edge';

const PRESTIGE_OK = new Set(['/api/prestige', '/prestige-icon.svg', '/prestige.html']);

export default function middleware(request) {
  const url = new URL(request.url);
  if (!url.hostname.includes('prestige')) return next();
  if (PRESTIGE_OK.has(url.pathname)) return next();
  if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
  return rewrite(new URL('/prestige.html', request.url));
}
