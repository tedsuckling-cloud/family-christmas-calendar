// Prestidge Day food list. Completely separate from the family planner's data:
// it only reads and writes the "prestige:" keys, never the planner's.
import { hashStore } from '../lib/db.js';
import { put, del } from '@vercel/blob';

const items = hashStore('prestige:items');
const info = hashStore('prestige:info');
const photos = hashStore('prestige:photos');
const hasBlob = !!process.env.BLOB_READ_WRITE_TOKEN;

const SECTIONS = ['requests', 'snacks', 'mains', 'sweets', 'plates', 'others', 'games'];
const INFO_FIELDS = { when: 80, time: 60, venue: 120, address: 160, details: 600, date: 10, wplace: 80, lat: 12, lon: 12 };
const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
// Requests can be split between several people ("claims"); the number needed is the
// leading number in the request's qty, e.g. "4" or "4 chairs". No number = one claim covers it.
const needOf = (i) => { const n = parseInt(String(i.qty || ''), 10); return n > 0 ? n : null; };
const claimsOf = (i) => (Array.isArray(i.claims) ? i.claims : i.claimedBy ? [{ id: 'c0', name: i.claimedBy, n: 0 }] : []);

function sanitise(input, base) {
  const out = { ...base };
  if ('section' in input) out.section = SECTIONS.includes(input.section) ? input.section : 'snacks';
  if ('what' in input) out.what = clean(input.what, 120);
  if ('who' in input) out.who = clean(input.who, 40);
  if ('who' in input && !out.who) throw new Error('Please add your name');
  if ('notes' in input) out.notes = clean(input.notes, 300);
  if ('qty' in input) out.qty = clean(input.qty, 20);
  if (!out.what) throw new Error(out.section === 'requests' ? 'Please say what you need' : 'Please say what you are bringing');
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
      const [all, inf, ph] = await Promise.all([items.all(), info.all(), photos.all()]);
      return res.status(200).json({
        items: Object.values(all).map(parse),
        info: inf,
        photos: Object.values(ph).map(parse).sort((a, b) => a.created - b.created),
        storage: items.live ? 'database' : 'memory',
      });
    }

    if (req.method === 'POST') {
      const body = await readBody(req);

      if (body.action === 'add') {
        const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        const item = sanitise({ section: 'snacks', who: '', notes: '', qty: '', ...body.item }, { id, created: Date.now() });
        await items.set(id, JSON.stringify(item));
        return res.status(200).json({ item });
      }
      if (body.action === 'update') {
        const cur = await items.get(body.id);
        if (!cur) return res.status(404).json({ error: 'That entry no longer exists' });
        const item = sanitise(body.fields || {}, { ...parse(cur), updated: Date.now() });
        await items.set(item.id, JSON.stringify(item));
        return res.status(200).json({ item });
      }
      if (body.action === 'claim' || body.action === 'unclaim') {
        const cur = await items.get(body.id);
        if (!cur) return res.status(404).json({ error: 'That request no longer exists' });
        const item = parse(cur);
        let claims = claimsOf(item);
        if (body.action === 'unclaim') {
          claims = claims.filter((c) => c.id !== body.claimId);
        } else {
          const name = clean(body.name, 40);
          if (!name) throw new Error('Please add your name');
          const need = needOf(item);
          let n = 0;
          if (need) {
            const left = need - claims.reduce((t, c) => t + (Number(c.n) || 0), 0);
            n = parseInt(body.n, 10);
            if (left <= 0) throw new Error('That one is already sorted');
            if (!(n >= 1 && n <= left)) throw new Error(`Pick between 1 and ${left}`);
          } else if (claims.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new Error("You're already down for this one");
          claims.push({ id: newId(), name, n });
        }
        item.claims = claims;
        delete item.claimedBy;
        item.updated = Date.now();
        await items.set(item.id, JSON.stringify(item));
        return res.status(200).json({ item });
      }
      // Photos: the page shrinks them to ~1600px JPEG first, so they arrive well under the upload limit
      if (body.action === 'photo-add') {
        if (!clean(body.by, 40)) throw new Error('Please add your name');
        const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
        if (!m) throw new Error("That file isn't a photo");
        const buf = Buffer.from(m[2], 'base64');
        if (buf.length > 3.5e6) throw new Error('That photo is too big');
        const id = newId();
        let url = body.data; // local testing only (no Blob store)
        if (hasBlob) url = (await put(`prestidge/${id}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`, buf, { access: 'public', contentType: `image/${m[1]}`, addRandomSuffix: true })).url;
        if (!clean(body.by, 40)) throw new Error('Please add your name');
        const photo = { id, url, by: clean(body.by, 40), w: Number(body.w) || 0, h: Number(body.h) || 0, created: Date.now() };
        await photos.set(id, JSON.stringify(photo));
        return res.status(200).json({ photo });
      }
      if (body.action === 'photo-del') {
        const cur = await photos.get(String(body.id || ''));
        if (cur) {
          const ph = parse(cur);
          if (hasBlob && /^https:/.test(ph.url)) await del(ph.url).catch(() => {});
          await photos.del(ph.id);
        }
        return res.status(200).json({ ok: true });
      }
      if (body.action === 'delete') {
        await items.del(String(body.id || ''));
        return res.status(200).json({ ok: true });
      }
      if (body.action === 'info') {
        const out = {};
        for (const [k, max] of Object.entries(INFO_FIELDS)) {
          if (!(k in (body.fields || {}))) continue;
          let v = clean(body.fields[k], max);
          if (k === 'date' && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Bad date');
          if ((k === 'lat' || k === 'lon') && v) { const n = Number(v); if (!Number.isFinite(n)) throw new Error('Bad location'); v = String(Math.round(n * 1000) / 1000); }
          out[k] = v; await info.set(k, v);
        }
        return res.status(200).json({ info: out });
      }
      return res.status(400).json({ error: 'Unknown action' });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Something went wrong' });
  }
}
