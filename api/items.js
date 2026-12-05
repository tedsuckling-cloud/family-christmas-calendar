// Shared storage for the family calendar.
// Uses Upstash Redis (add it free from Vercel > Storage > Upstash for Redis).
// With no database connected it falls back to memory, which is only for local testing.
import { Redis } from '@upstash/redis';

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const redis = url && token ? new Redis({ url, token }) : null;

const ITEMS = 'xmascal:items';
const VOTES = 'xmascal:votes';

// In-memory fallback (local dev only - resets on restart)
const mem = globalThis.__xmascal || (globalThis.__xmascal = { items: {}, votes: {} });

const store = {
  async all() {
    if (!redis) return { items: mem.items, votes: mem.votes };
    const [items, votes] = await Promise.all([redis.hgetall(ITEMS), redis.hgetall(VOTES)]);
    return { items: items || {}, votes: votes || {} };
  },
  async get(id) {
    if (!redis) return mem.items[id] || null;
    return await redis.hget(ITEMS, id);
  },
  async put(item) {
    if (!redis) { mem.items[item.id] = item; return; }
    await redis.hset(ITEMS, { [item.id]: JSON.stringify(item) });
  },
  async del(id) {
    if (!redis) { delete mem.items[id]; delete mem.votes[id]; return; }
    await Promise.all([redis.hdel(ITEMS, id), redis.hdel(VOTES, id)]);
  },
  async vote(id, delta) {
    if (!redis) { mem.votes[id] = Math.max(0, (Number(mem.votes[id]) || 0) + delta); return mem.votes[id]; }
    let n = await redis.hincrby(VOTES, id, delta);
    if (n < 0) { await redis.hset(VOTES, { [id]: 0 }); n = 0; }
    return n;
  },
};

const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const isTime = (t) => t === '' || /^\d{2}:\d{2}$/.test(t);

function sanitise(input, existing = {}) {
  const out = { ...existing };
  if ('date' in input) { if (!isDate(input.date)) throw new Error('Bad date'); out.date = input.date; }
  if ('type' in input) out.type = input.type === 'plan' ? 'plan' : 'idea';
  if ('title' in input) out.title = clean(input.title, 120);
  if ('notes' in input) out.notes = clean(input.notes, 600);
  if ('by' in input) out.by = clean(input.by, 40);
  if ('time' in input) { const t = clean(input.time, 5); if (!isTime(t)) throw new Error('Bad time'); out.time = t; }
  if (!out.title) throw new Error('Please add a title');
  return out;
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const { items, votes } = await store.all();
      const list = Object.values(items)
        .map((i) => (typeof i === 'string' ? JSON.parse(i) : i))
        .map((i) => ({ ...i, votes: Number(votes[i.id]) || 0 }));
      return res.status(200).json({ items: list, storage: redis ? 'database' : 'memory' });
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      const { action } = body;

      if (action === 'add') {
        const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        const item = sanitise({ type: 'idea', time: '', notes: '', by: '', ...body.item }, { id, created: Date.now() });
        await store.put(item);
        return res.status(200).json({ item: { ...item, votes: 0 } });
      }

      if (action === 'update') {
        const existing = await store.get(body.id);
        if (!existing) return res.status(404).json({ error: 'That item no longer exists' });
        const cur = typeof existing === 'string' ? JSON.parse(existing) : existing;
        const item = sanitise(body.fields || {}, { ...cur, updated: Date.now() });
        await store.put(item);
        return res.status(200).json({ item });
      }

      if (action === 'delete') {
        await store.del(body.id);
        return res.status(200).json({ ok: true });
      }

      if (action === 'vote') {
        const delta = body.delta === -1 ? -1 : 1;
        const votes = await store.vote(body.id, delta);
        return res.status(200).json({ votes });
      }

      return res.status(400).json({ error: 'Unknown action' });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Something went wrong' });
  }
}
