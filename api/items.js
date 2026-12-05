// Shared storage for the family calendar.
// Uses Upstash Redis (add it free from Vercel > Storage > Upstash for Redis).
// With no database connected it falls back to memory, which is only for local testing.
import { Redis } from '@upstash/redis';
import { createClient } from 'redis';

// Find the database settings whatever prefix Vercel gave them
// (e.g. KV_REST_API_URL, STORAGE_KV_REST_API_URL, UPSTASH_REDIS_REST_URL, REDIS_URL).
const env = process.env;
const findEnv = (re, exclude) => {
  const k = Object.keys(env).find((n) => re.test(n) && !(exclude && exclude.test(n)) && env[n]);
  return k ? env[k] : undefined;
};
const restUrl = findEnv(/(KV_REST_API_URL|REDIS_REST_URL)$/);
const restToken = findEnv(/(KV_REST_API_TOKEN|REDIS_REST_TOKEN)$/, /READ_ONLY/);
const tcpUrl = findEnv(/(REDIS_URL|KV_URL)$/);

let redis = null;
if (restUrl && restToken) {
  redis = new Redis({ url: restUrl, token: restToken });
} else if (tcpUrl && /^rediss?:\/\//.test(tcpUrl)) {
  // Standard Redis connection string (e.g. the "Redis" option in Vercel Storage)
  const client = createClient({ url: tcpUrl });
  client.on('error', () => {});
  let ready;
  const c = () => (ready ||= client.connect().then(() => client));
  redis = {
    hgetall: async (k) => (await c()).hGetAll(k),
    hget: async (k, f) => (await c()).hGet(k, f),
    hset: async (k, obj) => (await c()).hSet(k, Object.fromEntries(Object.entries(obj).map(([a, b]) => [a, String(b)]))),
    hdel: async (k, f) => (await c()).hDel(k, f),
    hincrby: async (k, f, n) => (await c()).hIncrBy(k, f, n),
  };
}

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
  if ('date' in input) { if (input.date && !isDate(input.date)) throw new Error('Bad date'); out.date = input.date || ''; }
  if ('type' in input) out.type = ['plan', 'idea', 'person', 'place', 'shop'].includes(input.type) ? input.type : 'idea';
  if ('part' in input) out.part = input.part === 'evening' ? 'evening' : 'day';
  if ('title' in input) out.title = clean(input.title, 120);
  if ('notes' in input) out.notes = clean(input.notes, 600);
  if ('by' in input) out.by = clean(input.by, 40);
  if ('lat' in input || 'lon' in input) {
    const lat = Number(input.lat), lon = Number(input.lon);
    const ok = Number.isFinite(lat) && Number.isFinite(lon) && lat < -30 && lat > -50 && lon > 165 && lon < 180;
    out.lat = ok ? Math.round(lat * 1000) / 1000 : null;
    out.lon = ok ? Math.round(lon * 1000) / 1000 : null;
  }
  if ('area' in input) out.area = clean(input.area, 60);
  if ('chosen' in input) out.chosen = !!input.chosen;
  if ('checked' in input) out.checked = !!input.checked;
  if ('time' in input) { const t = clean(input.time, 5); if (!isTime(t)) throw new Error('Bad time'); out.time = t; }
  if (!out.title) throw new Error('Please add a title');
  // Calendar entries need a day; people and place suggestions don't
  if ((out.type === 'plan' || out.type === 'idea') && !out.date) throw new Error('Please pick a day');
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
      const out = { items: list, storage: redis ? 'database' : 'memory' };
      // Help with setup: list the names (never the values) of any database-looking settings
      if (!redis) out.envNames = Object.keys(env).filter((n) => /REDIS|KV_|UPSTASH/.test(n));
      return res.status(200).json(out);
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
