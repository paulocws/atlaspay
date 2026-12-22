// Armazenamento (Netlify Blobs), com leitura forte e escrita condicional.
import { getStore } from "@netlify/blobs";

const db = () => getStore({ name: "atlaspay", consistency: "strong" });

export const get = (key) => db().get(key, { type: "json" });
export const set = (key, value) => db().setJSON(key, value);
export const del = (key) => db().delete(key);

// Grava só se a chave ainda não existir. Devolve true se gravou.
export const create = (key, value) =>
  line(key, async () => (await db().setJSON(key, value, { onlyIfNew: true })).modified);

// Lê, altera e grava só se ninguém mexeu no meio. fn devolve null para desistir.
// Dentro do mesmo servidor as alterações da mesma chave entram em fila; entre servidores vale a gravação condicional.
const queue = new Map();
export const update = (key, fn) => line(key, () => change(key, fn));
function line(key, job) {
  const run = (queue.get(key) || Promise.resolve()).then(job);
  const tail = run.catch(() => {}).then(() => { if (queue.get(key) === tail) queue.delete(key); });
  queue.set(key, tail);
  return run;
}
async function change(key, fn) {
  for (let i = 0; i < 8; i++) {
    const cur = await db().getWithMetadata(key, { type: "json" });
    if (!cur?.data) return null;
    const next = fn(structuredClone(cur.data));
    if (!next) return null;
    if ((await db().setJSON(key, next, { onlyIfMatch: cur.etag })).modified) return next;
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 60 * i));
  }
  throw new Error("Conflito de gravação em " + key.split("/")[0]);
}

// Lista os itens mais recentes: as chaves usam o tempo invertido (ver stamp).
export async function list(prefix, limit = 100) {
  const { blobs } = await db().list({ prefix });
  const keys = blobs.map((b) => b.key).sort().slice(0, limit);
  const out = [];
  for (let i = 0; i < keys.length; i += 20)
    out.push(...(await Promise.all(keys.slice(i, i + 20).map(get))));
  return out.filter(Boolean);
}

export const keys = async (prefix) => (await db().list({ prefix })).blobs.map((b) => b.key);

export const stamp = (t = Date.now()) => String(9e15 - t).padStart(16, "0");
