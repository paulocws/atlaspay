// Antecipação de recebíveis, analisada e liberada à mão pelo administrador.
// Caminho: requested -> offered -> accepted -> paid -> settled. Saídas: refused e canceled.
import { randomUUID } from "node:crypto";
import * as store from "./store.mjs";
import { audit } from "./charges.mjs";
import { confirmPin, fund, funded, summary } from "./account.mjs";
import * as milk from "./milk.mjs";
import { fail, text } from "./security.mjs";

const DAY = 86400_000;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const daysTo = (d) => Math.round((Date.parse(d) - Date.parse(today())) / DAY);
const VALID = 3;

export const mine = (mid) => store.list(`adv/${mid}/`, 100);
export const all = async () => (await store.list("adv/", 1000)).sort((a, b) => b.at - a.at);
const load = async (id, mid) => {
  const i = await store.get(`advidx/${id}`);
  if (!i || (mid && i.mid !== mid)) fail(404, "Antecipação não encontrada.");
  return i.key;
};
// Só muda se a situação atual for uma das esperadas: dois cliques não aplicam duas vezes.
async function move(key, from, change) {
  const next = await store.update(key, (d) => (from.includes(d.status) ? { ...d, ...change(d) } : null));
  return next || fail(409, "A situação dessa antecipação já mudou. Atualize a página.");
}
// Conta do administrador de onde sai o dinheiro das antecipações.
export async function funder() {
  const s = await store.get("settings/advance");
  const m = s?.fund && (await store.get(`merchants/${s.fund}`));
  return m?.status === "active" ? { id: m.id, name: m.name, balance: (await summary(m.id)).balance } : null;
}
export async function setFunder(mid) {
  const m = /^[0-9a-f-]{36}$/.test(mid ?? "") && (await store.get(`merchants/${mid}`));
  if (m?.status !== "active") fail(400, "Escolha uma conta ativa.");
  await store.set("settings/advance", { fund: mid });
  await audit("admin", "antecipacao.conta_definida", m.name, mid);
}
// Juros simples: valor x taxa ao mês x dias / 30.
export const discount = (value, bps, days) => Math.round((value * bps * days) / 300000);

// Antecipação do leite: o lojista escolhe os litros; o preço é definido na análise.
export async function requestMilk(m, who, liters) {
  const r = await milk.reserve(m, liters), key = `adv/${m.id}/${store.stamp()}-${r.id}`;
  const a = { id: r.id, mid: m.id, merchant: m.name, kind: "milk", liters, month: r.month, code: m.milk.code, value: 0, payer: "Laticínio Três Irmãos", doc: `Leite ${r.month.slice(5)}/${r.month.slice(0, 4)}`, note: "", due: r.due, status: "requested", at: Date.now() };
  await store.create(`advidx/${r.id}`, { key, mid: m.id });
  await store.set(key, a);
  await audit(who, "antecipacao.leite_pedida", `${liters} L, ${r.month}`, m.id);
  return a;
}
const giveBack = (a) => a.kind === "milk" && milk.free(a.code, a.month, a.id);

export async function request(m, who, b) {
  const value = Number.isInteger(b.value) && b.value > 0 && b.value <= 100_000_000 ? b.value : fail(400, "Valor inválido: use até R$ 1.000.000,00."), payer = text(b.payer, "Quem vai pagar", 2, 80), doc = text(b.doc, "Número da nota ou documento", 1, 60), note = text(b.note ?? "", "Observação", 0, 200);
  const due = String(b.due ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due))) fail(400, "Data de vencimento inválida.");
  const days = daysTo(due);
  if (days < 1 || days > 360) fail(400, "O vencimento deve ficar entre amanhã e 360 dias.");
  const same = (await mine(m.id)).find((a) => a.doc.toLowerCase() === doc.toLowerCase() && a.payer.toLowerCase() === payer.toLowerCase() && !["refused", "canceled"].includes(a.status));
  if (same) fail(409, "Esse documento já tem um pedido de antecipação.");
  const id = randomUUID(), key = `adv/${m.id}/${store.stamp()}-${id}`;
  const a = { id, mid: m.id, merchant: m.name, value, payer, doc, note, due, status: "requested", at: Date.now() };
  await store.create(`advidx/${id}`, { key, mid: m.id });
  await store.set(key, a);
  await audit(who, "antecipacao.pedida", doc, m.id);
  return a;
}
export async function offer(id, { bps, unit }) {
  const cur = await store.get(await load(id));
  if (cur.kind === "milk") {
    await milk.recheck(cur);
    const a = await move(await load(id), ["requested", "offered"], (d) => {
      const days = daysTo(d.due);
      if (days < 1) fail(400, "O dia do pagamento desse leite já chegou.");
      return { status: "offered", days, ...milk.price(d.liters, unit), until: Math.min(Date.now() + VALID * DAY, Date.parse(d.due + "T00:00:00-03:00")) };
    });
    return audit("admin", "antecipacao.proposta", `${a.doc}: ${a.liters} L a R$ ${(unit / 10000).toFixed(4)}`, a.mid);
  }
  if (!Number.isInteger(bps) || bps < 0 || bps > 2000) fail(400, "Taxa inválida: use de 0% a 20% ao mês.");
  const a = await move(await load(id), ["requested", "offered"], (d) => {
    const days = daysTo(d.due);
    if (days < 1) fail(400, "Esse recebível já venceu.");
    const off = discount(d.value, bps, days);
    if (off >= d.value) fail(400, "Os juros passam do valor do recebível.");
    return { status: "offered", bps, days, off, net: d.value - off, until: Date.now() + VALID * DAY };
  });
  await audit("admin", "antecipacao.proposta", `${a.doc}: ${bps / 100}% ao mês`, a.mid);
}
export async function accept(m, who, id, pin) {
  const key = await load(id, m.id);
  await confirmPin(m, who, pin);
  await move(key, ["offered"], (d) => (d.until < Date.now() ? fail(400, "A proposta venceu. Aguarde uma nova.") : { status: "accepted", acceptedAt: Date.now(), acceptedBy: who }));
  await audit(who, "antecipacao.aceita", id, m.id);
}
export async function cancel(m, who, id) {
  await giveBack(await move(await load(id, m.id), ["requested", "offered"], () => ({ status: "canceled" })));
  await audit(who, "antecipacao.cancelada", id, m.id);
}
export async function refuse(id, reason) {
  const why = text(reason ?? "", "Motivo", 0, 200), now = await store.get(await load(id));
  if (now.fund && (await funded(now.fund, id))) fail(409, "O valor já saiu da sua conta. Conclua a liberação.");
  const a = await move(await load(id), ["requested", "offered", "accepted"], () => ({ status: "refused", reason: why }));
  await giveBack(a);
  await audit("admin", "antecipacao.recusada", a.doc, a.mid);
}
export async function release(id) {
  const key = await load(id);
  let a = await store.get(key);
  if (!["accepted", "paid"].includes(a.status)) fail(409, "A situação dessa antecipação já mudou. Atualize a página.");
  if (!a.fund) {
    if (a.kind === "milk") await milk.recheck(a);
    const f = (await funder()) || fail(400, "Escolha em Configuração a conta de onde sai o dinheiro.");
    if (f.id === a.mid) fail(400, "A conta que paga a antecipação não pode ser a mesma que recebe.");
    a = await store.update(key, (d) => (d.fund ? { ...d } : { ...d, fund: f.id }));
  }
  await fund(a.fund, id, a.net);
  a = await store.update(key, (d) => (d.status === "accepted" ? { ...d, status: "paid", paidAt: Date.now() } : { ...d }));
  if (a.status !== "paid") fail(409, "A situação dessa antecipação já mudou. Atualize a página.");
  // Registro único: repetir a liberação não credita de novo.
  await store.set(`in/${a.mid}/adv-${id}_${a.net}`, { advance: true });
  await store.set(`tx/${a.mid}/${store.stamp(a.paidAt)}-${id}`, { id, dir: "in", local: true, value: a.net, name: "Antecipação", note: `${a.payer}, ${a.doc}`, status: "COMPLETED", at: a.paidAt });
  await store.set(`tx/${a.fund}/${store.stamp(a.paidAt)}-${id}`, { id, dir: "out", local: true, value: a.net, name: a.merchant, note: `Antecipação ${a.doc}`, status: "COMPLETED", at: a.paidAt });
  await audit("admin", "antecipacao.liberada", a.doc, a.mid);
}
export async function settle(id) {
  const a = await move(await load(id), ["paid"], () => ({ status: "settled", settledAt: Date.now() }));
  await audit("admin", "antecipacao.quitada", a.doc, a.mid);
}
// No dia 25 o laticínio desconta do pagamento o que foi antecipado: quita o mês inteiro de uma vez.
export async function settleMonth(month) {
  if (!/^\d{4}-\d{2}$/.test(month ?? "")) fail(400, "Mês inválido.");
  let n = 0;
  for (const a of await all()) if (a.kind === "milk" && a.month === month && a.status === "paid") {
    if (daysTo(a.due) > 0) fail(400, "Esse mês só pode ser quitado a partir do dia 25.");
    await settle(a.id);
    n++;
  }
  return n;
}
