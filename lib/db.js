// Shared database connection for the Prestidge Day page (same database as the
// planner, but it only ever touches its own "prestige:" keys).
import { Redis } from '@upstash/redis';
import { createClient } from 'redis';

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
  const client = createClient({ url: tcpUrl });
  client.on('error', () => {});
  let ready;
  const c = () => (ready ||= client.connect().then(() => client));
  redis = {
    hgetall: async (k) => (await c()).hGetAll(k),
    hget: async (k, f) => (await c()).hGet(k, f),
    hset: async (k, obj) => (await c()).hSet(k, Object.fromEntries(Object.entries(obj).map(([a, b]) => [a, String(b)]))),
    hdel: async (k, f) => (await c()).hDel(k, f),
  };
}

// Simple hash store with an in-memory fallback for local testing
export function hashStore(key) {
  const mem = (globalThis.__prestigeMem ||= {});
  mem[key] ||= {};
  return {
    live: !!redis,
    async all() { return redis ? (await redis.hgetall(key)) || {} : { ...mem[key] }; },
    async get(f) { return redis ? redis.hget(key, f) : mem[key][f] ?? null; },
    async set(f, v) { if (!redis) { mem[key][f] = v; return; } await redis.hset(key, { [f]: v }); },
    async del(f) { if (!redis) { delete mem[key][f]; return; } await redis.hdel(key, f); },
  };
}
