// Regras das cobranças: criar, sincronizar, dar baixa uma única vez e avisar o lojista.
import { randomUUID } from "node:crypto";
import * as store from "./store.mjs";
import { cents, fail, postHook, sha, text } from "./security.mjs";
import { woovi } from "./woovi.mjs";

export const audit = (who, action, detail = "", mid = "") =>
  store.set(`audit/${store.stamp()}-${randomUUID().slice(0, 8)}`, { at: Date.now(), who, action, detail, mid });

export const fee = (m, value) => Math.min(value, Math.round((value * m.fee.bps) / 10000) + m.fee.fixed);

// Mesma chave de idempotência gera o mesmo identificador, então repetir o pedido não duplica a cobrança.
const idFrom = (s) => {
  const h = sha(s);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const at = (v) => (Date.parse(v) || null);
const STATUS = new Set(["ACTIVE", "COMPLETED", "EXPIRED"]);

export async function createCharge(m, input, who, idem) {
  const value = cents(input?.value);
  const description = text(input?.description ?? "", "Descrição", 0, 100);
  const customer = text(input?.customer ?? "", "Cliente", 0, 80);
  const reference = text(input?.reference ?? "", "Referência", 0, 60);
  if (idem !== undefined && !/^[\w-]{8,100}$/.test(idem)) fail(400, "Idempotency-Key: use de 8 a 100 letras, números, - ou _.");
  const id = idem ? idFrom(`${m.id}:${idem}`) : randomUUID();
  const key = `charges/${m.id}/${store.stamp()}-${id}`;

  if (!(await store.create(`cidx/${id}`, { key, mid: m.id }))) {
    const old = await find(id, m.id);
    if (!old) fail(409, "Esse pedido ainda está sendo processado. Tente de novo em instantes.");
    if (old.value !== value) fail(409, "Essa Idempotency-Key já foi usada com outro valor.");
    return old;
  }
  let c;
  try {
    const comment = [m.name, description].filter(Boolean).join(" - ").slice(0, 140);
    try {
      const d = await woovi("POST", "/charge", { correlationID: id, value, comment });
      c = { ...d.charge, brCode: d.charge?.brCode || d.brCode };
    } catch (e) {
      // A resposta pode ter se perdido depois de a cobrança ser criada: confere antes de desistir.
      const d = await woovi("GET", "/charge/" + id).catch(() => null);
      if (!d?.charge) throw e;
      c = { ...d.charge, brCode: d.charge.brCode || d.brCode };
    }
    if (!c.brCode) fail(502, "O provedor Pix não devolveu o QR Code.");
  } catch (e) {
    await store.del(`cidx/${id}`);
    throw e;
  }
  const f = fee(m, value);
  const doc = {
    id, mid: m.id, value, fee: f, net: value - f, description, customer, reference,
    status: "ACTIVE", brCode: c.brCode, createdAt: Date.now(), expiresAt: at(c.expiresDate), paidAt: null, syncedAt: Date.now(),
  };
  await store.set(key, doc);
  await audit(who, "cobranca.criada", id, m.id);
  return doc;
}

export async function find(id, mid) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const idx = await store.get(`cidx/${id}`);
  return idx && (!mid || idx.mid === mid) ? store.get(idx.key) : null;
}

// O status vem sempre de uma consulta à Woovi, nunca do conteúdo de um aviso recebido.
export async function sync(id, minAge = 0) {
  const idx = await store.get(`cidx/${id}`);
  const c = idx && (await store.get(idx.key));
  if (!c || c.status === "COMPLETED" || Date.now() - c.syncedAt < minAge) return c;
  const real = (await woovi("GET", "/charge/" + id)).charge;
  if (!real || !STATUS.has(real.status)) return c;
  if (real.status === "COMPLETED" && (real.correlationID !== id || +real.value !== c.value)) {
    await audit("sistema", "alerta.valor_divergente", id, c.mid);
    return c;
  }
  // Registro único por cobrança, gravado antes da baixa: avisos repetidos ou simultâneos não somam duas vezes.
  if (real.status === "COMPLETED") await store.set(`paid/${c.mid}/${id}_${c.value}_${c.fee}`, { at: Date.now() });
  let paid = false;
  const next = await store.update(idx.key, (d) => {
    paid = real.status === "COMPLETED" && d.status !== "COMPLETED";
    if (d.status === "COMPLETED") return null;
    return { ...d, status: real.status, syncedAt: Date.now(), paidAt: paid ? at(real.paidAt) || Date.now() : null };
  });
  if (!paid) return next || store.get(idx.key);
  const m = await store.get(`merchants/${c.mid}`);
  await audit("sistema", "cobranca.paga", id, c.mid);
  if (m?.hook) await deliver(m, next);
  return next;
}

// Totais por lojista, somados a partir dos registros de pagamento.
export async function totals(mid = "") {
  const all = {};
  for (const key of await store.keys(mid ? `paid/${mid}/` : "paid/")) {
    const [, owner, rest] = key.split("/");
    const [, value, fee] = rest.split("_");
    const t = (all[owner] ??= { count: 0, value: 0, fee: 0 });
    t.count++;
    t.value += +value;
    t.fee += +fee;
  }
  const zero = { count: 0, value: 0, fee: 0 };
  return mid ? all[mid] || zero : (id) => all[id] || zero;
}

export const view = (c, origin) => ({
  id: c.id, value: c.value, fee: c.fee, net: c.net, status: c.status, description: c.description, customer: c.customer,
  reference: c.reference, br_code: c.brCode, checkout_url: `${origin}/pagar/${c.id}`,
  created_at: new Date(c.createdAt).toISOString(), paid_at: c.paidAt && new Date(c.paidAt).toISOString(),
  expires_at: c.expiresAt && new Date(c.expiresAt).toISOString(),
});

export async function deliver(m, c) {
  const id = randomUUID();
  const event = {
    id, type: "charge.paid", created_at: new Date().toISOString(),
    data: { id: c.id, value: c.value, fee: c.fee, net: c.net, status: c.status, reference: c.reference, paid_at: new Date(c.paidAt).toISOString() },
  };
  const r = await postHook(m.hook.url, m.hook.secret, event);
  const log = { id, at: Date.now(), charge: c.id, url: m.hook.url, ...r };
  await store.set(`events/${m.id}/${store.stamp()}-${id}`, log);
  return log;
}
