// Leite: vínculo do fornecedor, litros entregues e antecipação do que ainda não foi pago.
// Regra do dia 25: o mês inteiro é pago no dia 25 do mês seguinte. Do dia 25 em diante, só dá para antecipar o mês corrente.
import { randomUUID } from "node:crypto";
import * as store from "./store.mjs";
import { audit } from "./charges.mjs";
import { fail, text } from "./security.mjs";

export const FEE = 350; // 3,5% fixos sobre o valor antecipado
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const add = (ym, n) => { const [y, m] = ym.split("-").map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };

// Mês que pode ser antecipado na data informada e o dia em que ele será pago.
export function period(date = today()) {
  const ym = date.slice(0, 7), month = +date.slice(8) >= 25 ? ym : add(ym, -1);
  return { month, due: add(month, 1) + "-25" };
}
const codeOf = (v) => text(String(v ?? ""), "Código do fornecedor", 1, 20).toUpperCase().replace(/^0+(?=.)/, "").replace(/[^A-Z0-9-]/g, "") || fail(400, "Código do fornecedor inválido.");
const useKey = (mid, month) => `milkuse/${mid}/${month}`;

export async function status(m, date = today()) {
  const p = period(date), base = { ...p, fee: FEE, link: m.milk ? { status: m.milk.status, code: m.milk.code, name: m.milk.name } : null };
  if (m.milk?.status !== "active") return base;
  const [doc, use] = await Promise.all([store.get(`milk/${m.milk.code}/${p.month}`), store.get(useKey(m.id, p.month))]);
  // Só entra o leite entregue até hoje.
  const days = Object.fromEntries(Object.entries(doc?.days || {}).filter(([d]) => `${p.month}-${d}` <= date));
  const total = Object.values(days).reduce((a, b) => a + b, 0), used = Object.values(use?.items || {}).reduce((a, b) => a + b, 0);
  return { ...base, days, total, used, free: Math.max(0, total - used), updated: doc?.at || null };
}

export async function askLink(m, who, b) {
  if (["pending", "active"].includes(m.milk?.status)) fail(409, "Seu vínculo já foi pedido.");
  const milk = { status: "pending", name: text(b.name, "Nome no laticínio", 2, 80), farm: text(b.farm ?? "", "Propriedade", 0, 80), code: "", at: Date.now() };
  await store.update(`merchants/${m.id}`, (d) => ({ ...d, milk }));
  await audit(who, "leite.vinculo_pedido", milk.name, m.id);
}
export async function setLink(mid, ok, rawCode) {
  const m = (await store.get(`merchants/${mid}`)) || fail(404, "Conta não encontrada.");
  if (!m.milk) fail(400, "Essa conta não pediu vínculo.");
  if (ok) {
    if (m.milk.status !== "pending") fail(409, "Esse vínculo já foi analisado.");
    const code = codeOf(rawCode);
    // Cada fornecedor fica em uma conta só.
    if (!(await store.create(`milkidx/${code}`, { mid }))) {
      const cur = await store.get(`milkidx/${code}`);
      if (cur?.mid !== mid) fail(409, "Esse código já está ligado a outra conta.");
    }
    await store.update(`merchants/${mid}`, (d) => ({ ...d, milk: { ...d.milk, status: "active", code } }));
    await audit("admin", "leite.vinculo_aprovado", `${m.name}: ${code}`, mid);
  } else {
    if (m.milk.code) await store.del(`milkidx/${m.milk.code}`);
    await store.update(`merchants/${mid}`, (d) => ({ ...d, milk: { ...d.milk, status: "refused", code: "" } }));
    await audit("admin", "leite.vinculo_recusado", m.name, mid);
  }
}

// Linhas no formato "código; data; litros". Repetir a importação de um dia substitui o valor, não soma de novo.
export async function load(raw) {
  const got = new Map(), bad = [];
  const lines = String(raw ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) fail(400, "Cole ao menos uma linha.");
  if (lines.length > 5000) fail(400, "Importe até 5.000 linhas por vez.");
  lines.forEach((l, i) => {
    const c = l.split(l.includes("\t") ? "\t" : ";").map((x) => x.trim());
    if (i === 0 && /[a-zç]/i.test(c[2] || "")) return; // cabeçalho
    const dm = c[1]?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/), date = dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : c[1];
    const n = (c[2] || "").replace(/\s|L$/gi, ""), lit = Math.round(+(n.includes(",") ? n.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(n) ? n.replace(/\./g, "") : n));
    const real = /^\d{4}-\d{2}-\d{2}$/.test(date || "") && !Number.isNaN(Date.parse(date)) && new Date(date + "T00:00Z").toISOString().slice(0, 10) === date;
    if (!c[0] || c.length !== 3 || !real || date > today() || !n || !Number.isFinite(lit) || lit < 0 || lit > 200000) return bad.push(i + 1);
    const key = `milk/${codeOf(c[0])}/${date.slice(0, 7)}`, day = date.slice(8), d = got.get(key) || {};
    d[day] = (d[day] || 0) + lit;
    got.set(key, d);
  });
  if (bad.length) fail(400, `Nada foi gravado. Confira ${bad.length === 1 ? "a linha" : "as linhas"} ${bad.slice(0, 8).join(", ")}${bad.length > 8 ? " e outras" : ""}: use código; data; litros.`);
  for (const [key, days] of got) if (!(await store.create(key, { days, at: Date.now() }))) await store.update(key, (d) => ({ days: { ...d.days, ...days }, at: Date.now() }));
  await audit("admin", "leite.importado", `${lines.length} linhas, ${new Set([...got.keys()].map((k) => k.split("/")[1])).size} fornecedores`);
  return { lines: lines.length, suppliers: new Set([...got.keys()].map((k) => k.split("/")[1])).size };
}

// Reserva os litros antes de criar o pedido: dois pedidos ao mesmo tempo não usam o mesmo leite.
export async function reserve(m, liters) {
  if (m.milk?.status !== "active") fail(400, "Vincule seu fornecimento de leite primeiro.");
  if (!Number.isInteger(liters) || liters < 1) fail(400, "Informe os litros em número inteiro.");
  const s = await status(m), id = randomUUID(), key = useKey(m.id, s.month);
  await store.create(key, { items: {} });
  const ok = await store.update(key, (d) => (Object.values(d.items).reduce((a, b) => a + b, 0) + liters > s.total ? null : { items: { ...d.items, [id]: liters } }));
  if (!ok) fail(400, "Você não tem esses litros disponíveis para antecipar.");
  return { id, month: s.month, due: s.due };
}
export const free = (mid, month, id) => store.update(useKey(mid, month), (d) => { const { [id]: _, ...items } = d.items; return { items }; });

// Preço em décimos de milésimo de real por litro (2,3500 = 23500).
export function price(liters, unit) {
  if (!Number.isInteger(unit) || unit < 1000 || unit > 200000) fail(400, "Preço por litro inválido: use de R$ 0,10 a R$ 20,00.");
  const value = Math.round((liters * unit) / 100), off = Math.round((value * FEE) / 10000);
  return { unit, value, bps: FEE, off, net: value - off };
}
