// Ligação com o Atlas Milk: SOMENTE LEITURA. Este arquivo só faz GET; nunca grava nada lá.
// O endereço fica nas configurações do admin, fora do código.
import * as store from "./store.mjs";
import { audit } from "./charges.mjs";
import { fail } from "./security.mjs";

const HOST = /^https:\/\/[a-z0-9-]+(\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/;
const digits = (v) => String(v ?? "").replace(/\D/g, "");
export const norm = (v) => String(v ?? "").trim().toUpperCase().replace(/^0+(?=.)/, "");
const spDay = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? "" : d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); };

export const source = async () => (await store.get("settings/milk"))?.url || "";
export async function setSource(raw) {
  const url = String(raw ?? "").trim().replace(/\/+$/, "");
  if (url && !HOST.test(url)) fail(400, "Endereço inválido. Use o endereço do banco do Atlas Milk, que termina em firebaseio.com.");
  await store.set("settings/milk", { url });
  dir = null;
  await audit("admin", url ? "leite.sincronia_ligada" : "leite.sincronia_desligada");
}

async function read(path) {
  const url = await source();
  if (!url) fail(400, "A ligação com o Atlas Milk ainda não foi configurada.");
  try {
    const r = await fetch(url + path, { signal: AbortSignal.timeout(20000), redirect: "error" });
    if (!r.ok) throw Error("status " + r.status);
    return (await r.json()) || {};
  } catch (e) {
    console.error("atlasmilk", path.split(".json")[0], e.message);
    fail(503, "Não consegui falar com o Atlas Milk agora. Tente de novo em instantes.");
  }
}

// Cadastro de fornecedores, só com o necessário e só na memória (não guarda CPF aqui).
let dir = null;
async function directory() {
  if (dir && Date.now() - dir.at < 300_000) return dir.items;
  const all = await read("/fazendas.json");
  const items = Object.entries(all).filter(([, f]) => f && typeof f === "object").map(([k, f]) => ({ id: String(f.id || k).trim(), code: norm(f.qrCode), name: String(f.nome || ""), farm: String(f.nomeFazenda || ""), cpf: digits(f.cpf), active: f.ativo !== false, prices: f.priceHistory || {}, price: Number(f.precoLeite) || 0 }));
  dir = { at: Date.now(), items };
  return items;
}
const show = (f, doc) => ({ code: f.code, name: f.name, farm: f.farm, active: f.active, sameDoc: !!f.cpf && f.cpf === digits(doc) });

export async function byCode(code) {
  const hit = (await directory()).filter((f) => f.code && f.code === norm(code));
  if (!hit.length) fail(404, "Não achei esse código no cadastro de fornecedores.");
  if (hit.length > 1) fail(409, "Há mais de um fornecedor com esse código no Atlas Milk. Corrija o cadastro antes.");
  return hit[0];
}
// Sem código, procura pelo CPF ou CNPJ da conta. Com código, traz aquele cadastro.
export async function lookup(m, code) {
  if (code) return [show(await byCode(code), m.cnpj)];
  return (await directory()).filter((f) => f.cpf && f.cpf === digits(m.cnpj) && f.code).slice(0, 5).map((f) => show(f, m.cnpj));
}
// Preço cadastrado para o mês, em décimos de milésimo de real. Serve de sugestão na análise.
export async function priceOf(fid, month) {
  const f = (await directory()).find((x) => x.id === fid);
  return Math.round((Number(f?.prices[month]) || f?.price || 0) * 10000);
}

// Litros do mês por fornecedor e dia, contados como na aba Pagamentos: ocorrência não entra e o desconto de água já vem aplicado.
export async function month(ym, maxAge) {
  const key = `milksync/${ym}`, old = await store.get(key);
  if (old && Date.now() - old.at < maxAge) return old;
  const [y, m] = ym.split("-").map(Number), q = (t) => encodeURIComponent(JSON.stringify(new Date(t).toISOString()));
  let all;
  try {
    all = await read(`/coletas.json?orderBy=%22data%22&startAt=${q(Date.UTC(y, m - 1, 0))}&endAt=${q(Date.UTC(y, m, 2))}`);
  } catch (e) {
    if (old && maxAge > 60_000) return { ...old, stale: true }; // para mostrar na tela serve; para pedir dinheiro, não
    throw e;
  }
  const by = {};
  for (const c of Object.values(all)) {
    const lit = Number(c?.litros), day = spDay(c?.data);
    if (!c?.fazendaId || c.ocorrencia || !(lit > 0) || day.slice(0, 7) !== ym) continue;
    const f = (by[String(c.fazendaId).trim()] ||= {}), d = day.slice(8);
    f[d] = Math.round(((f[d] || 0) + lit) * 100) / 100;
  }
  const doc = { at: Date.now(), by };
  await store.set(key, doc);
  return doc;
}
