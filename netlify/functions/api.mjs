// Porta de entrada do Atlas Pay: confere quem está chamando e encaminha.
import { randomUUID } from "node:crypto";
import * as store from "../../lib/store.mjs";
import * as sec from "../../lib/security.mjs";
import { audit, createCharge, deliver, find, sync, totals, view } from "../../lib/charges.mjs";
import * as advances from "../../lib/advances.mjs";
import * as am from "../../lib/atlasmilk.mjs";
import * as milk from "../../lib/milk.mjs";
import * as account from "../../lib/account.mjs";
import { balance, woovi } from "../../lib/woovi.mjs";

const { fail, sha } = sec;
// Um cookie para cada papel: entrar como administrador não derruba o painel, e vice-versa.
const COOKIE = { user: "__Host-atlas", admin: "__Host-atlas-admin" };
const HOURS = { user: 8, admin: 2 };
// Serviços ainda não lançados: guardam só o interesse do lojista.
const SOON = ["cartao-credito", "cartao-virtual", "boleto", "contas", "pix-automatico", "emprestimo", "investimentos", "maquininha", "seguros", "cashback", "folha", "cambio"];
const EVENT = "OPENPIX:CHARGE_COMPLETED";

const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } });
const cookie = (role, value, age) => ({ "set-cookie": `${COOKIE[role]}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}` });

async function openSession(data) {
  const t = sec.token();
  const age = HOURS[data.role] * 3600;
  await store.set(`sess/${sha(t)}`, { ...data, exp: Date.now() + age * 1000 });
  return cookie(data.role, t, age);
}
const sessionKey = (req, role) => {
  for (const part of (req.headers.get("cookie") || "").split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === COOKIE[role] && /^[\w-]{43}$/.test(value)) return `sess/${sha(value)}`;
  }
  return null;
};
async function readSession(req, role) {
  const key = sessionKey(req, role);
  const s = key && (await store.get(key));
  if (!s) return null;
  if (s.exp < Date.now()) { await store.del(key); return null; }
  return s;
}
async function asAdmin(req) {
  const s = await readSession(req, "admin");
  // Trocar o ATLAS_CODE no Netlify derruba todas as sessões de administrador.
  if (s?.role !== "admin" || !process.env.ATLAS_CODE || !sec.same(s.code, sha(process.env.ATLAS_CODE))) fail(401, "Entre como administrador.");
  return { who: "admin" };
}
async function asUser(req) {
  const s = await readSession(req, "user");
  const u = s?.role === "user" && (await store.get(`users/${s.uid}`));
  if (!u || u.v !== s.v) fail(401, "Entre na sua conta.");
  const m = await store.get(`merchants/${u.mid}`);
  if (!m || m.status === "blocked") fail(403, "Conta bloqueada. Fale com o suporte.");
  return { who: u.email, u, uid: s.uid, m };
}
const active = (m) => m.status === "active" || fail(403, "Sua conta ainda está em análise.");

async function asKey(req) {
  const t = (req.headers.get("authorization") || "").match(/^Bearer (atl_test_[\w-]{43})$/)?.[1];
  const k = t && (await store.get(`keys/${sha(t)}`));
  if (!k) fail(401, "Chave de API inválida.");
  const m = await store.get(`merchants/${k.mid}`);
  if (m?.status !== "active") fail(403, "Conta inativa.");
  await sec.limit("api", k.id, 120, 60);
  return { who: "api:" + k.name, m };
}

const tx = ({ dest, refused, ...rest }) => rest;
const me = async (u, m) => ({
  account: await account.summary(m.id),
  email: u.email, name: u.name,
  merchant: { name: m.name, cnpj: m.cnpj, status: m.status, fee: m.fee, stats: await totals(m.id), hook: m.hook && { url: m.hook.url }, waitlist: m.waitlist || [], card: m.card || "esmeralda" },
  keys: m.keys.map(({ id, name, prefix, createdAt }) => ({ id, name, prefix, createdAt })),
});

const routes = [
  // ---------- Contas ----------
  ["POST", /^auth\/signup$/, async ({ req, body, ip }) => {
    await sec.limit("signup", ip, 5, 3600);
    const mail = sec.email(body.email);
    const mid = randomUUID();
    const user = { email: mail, name: sec.text(body.name, "Seu nome", 2, 80), mid, v: 1, createdAt: Date.now() };
    const m = {
      id: mid, name: sec.text(body.company, "Empresa", 2, 80), cnpj: sec.taxId(body.cnpj), email: mail, status: "pending",
      fee: { bps: 99, fixed: 0 }, hook: null, keys: [], createdAt: Date.now(),
    };
    user.pass = await sec.hashPassword(sec.password(body.password));
    await store.set(`merchants/${mid}`, m);
    if (!(await store.create(`users/${sha(mail)}`, user))) {
      await store.del(`merchants/${mid}`);
      fail(409, "Não foi possível criar a conta com esse e-mail. Se ela já é sua, entre.");
    }
    await audit(mail, "conta.criada", m.name, mid);
    return json(await me(user, m), 201, await openSession({ role: "user", uid: sha(mail), v: 1 }));
  }],
  ["POST", /^auth\/login$/, async ({ body, ip }) => {
    const mail = sec.email(body.email);
    await sec.limit("login-ip", ip, 30, 900);
    await sec.limit("login", mail + ip, 8, 900);
    const uid = sha(mail);
    const u = await store.get(`users/${uid}`);
    if (!(await sec.checkPassword(body.password ?? "", u?.pass))) {
      // O motivo fica só na auditoria do administrador; quem tenta entrar vê sempre a mesma mensagem.
      await audit(mail, "acesso.recusado", u ? "senha não confere" : "e-mail sem conta", u?.mid);
      fail(401, "E-mail ou senha incorretos.");
    }
    const m = await store.get(`merchants/${u.mid}`);
    if (m?.status === "blocked") fail(403, "Conta bloqueada. Fale com o suporte.");
    await audit(mail, "acesso.entrou", "", u.mid);
    return json(await me(u, m), 200, await openSession({ role: "user", uid, v: u.v }));
  }],
  ["POST", /^auth\/admin$/, async ({ body, ip }) => {
    const code = process.env.ATLAS_CODE;
    if (!code || code.length < 12) fail(503, "Configure ATLAS_CODE no Netlify, com 12 caracteres ou mais.");
    await sec.limit("admin", ip, 6, 900);
    if (!sec.same(body.code ?? "", code)) {
      await audit("desconhecido", "admin.recusado");
      fail(401, "Código incorreto.");
    }
    await audit("admin", "admin.entrou");
    return json({ ok: true }, 200, await openSession({ role: "admin", code: sha(code) }));
  }],
  ["POST", /^auth\/logout$/, async ({ req, body }) => {
    const role = body.role === "admin" ? "admin" : "user";
    const key = sessionKey(req, role);
    if (key) await store.del(key);
    return json({ ok: true }, 200, cookie(role, "", 0));
  }],
  ["POST", /^auth\/reset\/check$/, async ({ body, ip }) => {
    await sec.limit("reset", ip, 20, 900);
    const r = await store.get(`reset/${sha(body.token ?? "")}`);
    if (!r || r.exp < Date.now()) fail(400, "Link inválido ou vencido. Peça outro.");
    return json({ email: (await store.get(`users/${r.uid}`)).email });
  }],
  ["POST", /^auth\/reset$/, async ({ body, ip }) => {
    await sec.limit("reset", ip, 20, 900);
    const key = `reset/${sha(body.token ?? "")}`;
    const r = await store.get(key);
    if (!r || r.exp < Date.now()) fail(400, "Link inválido ou vencido. Peça outro.");
    const pass = await sec.hashPassword(sec.password(body.password));
    await store.del(key);
    const u = await store.update(`users/${r.uid}`, (d) => ({ ...d, pass, v: d.v + 1 }));
    await audit(u.email, "senha.redefinida", "", u.mid);
    const m = await store.get(`merchants/${u.mid}`);
    if (m?.status === "blocked") fail(403, "Senha trocada, mas a conta está bloqueada. Fale com o suporte.");
    return json(await me(u, m), 200, await openSession({ role: "user", uid: r.uid, v: u.v }));
  }],

  // ---------- Painel do lojista ----------
  ["GET", /^me$/, async ({ req }) => { const { u, m } = await asUser(req); return json(await me(u, m)); }],
  ["POST", /^me\/password$/, async ({ req, body }) => {
    const { u, uid, who, m } = await asUser(req);
    await sec.limit("pass", uid, 6, 900);
    if (!(await sec.checkPassword(body.current ?? "", u.pass))) fail(400, "A senha atual está incorreta.");
    const pass = await sec.hashPassword(sec.password(body.password));
    const n = await store.update(`users/${uid}`, (d) => ({ ...d, pass, v: d.v + 1 }));
    await store.del(sessionKey(req, "user"));
    await audit(who, "senha.trocada", "", m.id);
    return json({ ok: true }, 200, await openSession({ role: "user", uid, v: n.v }));
  }],
  ["POST", /^account\/pin$/, async ({ req, body }) => {
    const { u, uid, who, m } = await asUser(req);
    active(m);
    await sec.limit("pass", uid, 6, 900);
    if (!(await sec.checkPassword(body.password ?? "", u.pass))) fail(400, "A senha da conta está incorreta.");
    await account.setPin(m, who, body.pin);
    return json({ ok: true });
  }],
  ["POST", /^account\/preview$/, async ({ req, body }) => {
    const { m } = await asUser(req);
    active(m);
    await sec.limit("preview", m.id, 20, 60);
    const { key, name, inside } = await account.preview(m, body.type, body.key);
    return json({ key, name, inside });
  }],
  ["POST", /^account\/send$/, async ({ req, body }) => {
    const { m, who } = await asUser(req);
    active(m);
    await sec.limit("send", m.id, 20, 60);
    return json(tx(await account.send(m, who, body)), 201);
  }],
  ["GET", /^account\/history$/, async ({ req }) => { const { m } = await asUser(req); return json({ items: (await account.history(m.id)).map(tx) }); }],
  ["POST", /^account\/history\/([0-9a-f-]{36})\/sync$/, async ({ req, args }) => { const { m } = await asUser(req); return json(tx(await account.settle(m, args[0]))); }],
  ["GET", /^milk$/, async ({ req }) => { const { m } = await asUser(req); return json(await milk.status(m)); }],
  ["POST", /^milk\/link$/, async ({ req, body }) => {
    const { m, who } = await asUser(req);
    active(m);
    await sec.limit("link", m.id, 5, 3600);
    await milk.askLink(m, who, body);
    return json({ ok: true }, 201);
  }],
  ["POST", /^milk\/advance$/, async ({ req, body }) => {
    const { m, who } = await asUser(req);
    active(m);
    await sec.limit("adv", m.id, 20, 3600);
    return json(await advances.requestMilk(m, who, body.liters), 201);
  }],
  ["POST", /^waitlist$/, async ({ req, body }) => {
    const { m, who } = await asUser(req);
    await sec.limit("wait", m.id, 40, 3600);
    if (!SOON.includes(body.service)) fail(400, "Serviço desconhecido.");
    const card = ["esmeralda", "grafite", "limao"].includes(body.card) ? body.card : undefined;
    const isNew = !(m.waitlist || []).includes(body.service);
    const n = await store.update(`merchants/${m.id}`, (d) => ({ ...d, card: card || d.card, waitlist: [...new Set([...(d.waitlist || []), body.service])] }));
    if (isNew) await audit(who, "servico.interesse", body.service, m.id);
    return json({ waitlist: n.waitlist, card: n.card || "esmeralda" });
  }],
  ["GET", /^advances$/, async ({ req }) => { const { m } = await asUser(req); return json({ items: (await advances.mine(m.id)).map(({ fund, ...a }) => a) }); }],
  ["POST", /^advances$/, async ({ req, body }) => {
    const { m, who } = await asUser(req);
    active(m);
    await sec.limit("adv", m.id, 20, 3600);
    return json(await advances.request(m, who, body), 201);
  }],
  ["POST", /^advances\/([0-9a-f-]{36})\/(accept|cancel)$/, async ({ req, args, body }) => {
    const { m, who } = await asUser(req);
    active(m);
    if (args[1] === "accept") await advances.accept(m, who, args[0], body.pin);
    else await advances.cancel(m, who, args[0]);
    return json({ ok: true });
  }],
  ["GET", /^charges$/, async ({ req, origin }) => {
    const { m } = await asUser(req);
    return json({ charges: (await store.list(`charges/${m.id}/`, 200)).map((c) => view(c, origin)) });
  }],
  ["POST", /^charges$/, async ({ req, body, origin }) => {
    const { m, who } = await asUser(req);
    active(m);
    await sec.limit("charge", m.id, 60, 60);
    return json(view(await createCharge(m, body, who), origin), 201);
  }],
  ["POST", /^charges\/([0-9a-f-]{36})\/sync$/, async ({ req, args, origin }) => {
    const { m } = await asUser(req);
    if (!(await find(args[0], m.id))) fail(404, "Cobrança não encontrada.");
    return json(view(await sync(args[0], 2000), origin));
  }],
  ["POST", /^keys$/, async ({ req, body }) => {
    const { m, who } = await asUser(req);
    active(m);
    if (m.keys.length >= 5) fail(400, "Limite de 5 chaves. Revogue uma para criar outra.");
    const name = sec.text(body.name, "Nome da chave", 2, 40);
    const secret = "atl_test_" + sec.token();
    const k = { id: randomUUID(), name, prefix: secret.slice(0, 14), hash: sha(secret), createdAt: Date.now() };
    await store.set(`keys/${k.hash}`, { id: k.id, mid: m.id, name });
    await store.update(`merchants/${m.id}`, (d) => ({ ...d, keys: [...d.keys, k] }));
    await audit(who, "chave.criada", name, m.id);
    return json({ secret }, 201);
  }],
  ["DELETE", /^keys\/([0-9a-f-]{36})$/, async ({ req, args }) => {
    const { m, who } = await asUser(req);
    const k = m.keys.find((x) => x.id === args[0]) || fail(404, "Chave não encontrada.");
    await store.del(`keys/${k.hash}`);
    await store.update(`merchants/${m.id}`, (d) => ({ ...d, keys: d.keys.filter((x) => x.id !== k.id) }));
    await audit(who, "chave.revogada", k.name, m.id);
    return json({ ok: true });
  }],
  ["PUT", /^hook$/, async ({ req, body }) => {
    const { m, who } = await asUser(req);
    active(m);
    const hook = body.url ? { url: sec.hookUrl(body.url), secret: "whsec_" + sec.token() } : null;
    await store.update(`merchants/${m.id}`, (d) => ({ ...d, hook }));
    await audit(who, hook ? "webhook.configurado" : "webhook.removido", hook?.url, m.id);
    return json({ secret: hook?.secret ?? null });
  }],
  ["GET", /^hook\/events$/, async ({ req }) => {
    const { m } = await asUser(req);
    return json({ events: await store.list(`events/${m.id}/`, 30) });
  }],
  ["POST", /^hook\/resend\/([0-9a-f-]{36})$/, async ({ req, args }) => {
    const { m } = await asUser(req);
    await sec.limit("resend", m.id, 10, 60);
    const c = await find(args[0], m.id);
    if (c?.status !== "COMPLETED" || !m.hook) fail(400, "Só dá para reenviar cobranças pagas, com webhook configurado.");
    return json(await deliver(m, c));
  }],

  // ---------- Página de pagamento (pública) ----------
  ["GET", /^checkout\/([0-9a-f-]{36})$/, async ({ args, ip }) => {
    await sec.limit("checkout", ip, 90, 60);
    let c = (await find(args[0])) || fail(404, "Cobrança não encontrada.");
    c = await sync(c.id, 4000).catch(() => c);
    const m = await store.get(`merchants/${c.mid}`);
    return json({ merchant: m.name, value: c.value, description: c.description, status: c.status, br_code: c.status === "ACTIVE" ? c.brCode : null });
  }],

  // ---------- Aviso da Woovi ----------
  // O corpo serve só para saber qual cobrança olhar. A baixa depende da consulta feita em sync().
  ["POST", /^hooks\/woovi$/, async ({ body, ip }) => {
    await sec.limit("woovi", ip, 300, 60);
    const id = body?.charge?.correlationID;
    if (typeof id === "string" && (await find(id))) await sync(id);
    return json({ ok: true });
  }, "open"],

  // ---------- API pública ----------
  ["POST", /^v1\/charges$/, async ({ req, body, origin }) => {
    const { m, who } = await asKey(req);
    return json(view(await createCharge(m, body, who, req.headers.get("idempotency-key") ?? undefined), origin), 201);
  }, "open"],
  ["GET", /^v1\/charges$/, async ({ req, origin }) => {
    const { m } = await asKey(req);
    return json({ data: (await store.list(`charges/${m.id}/`, 50)).map((c) => view(c, origin)) });
  }],
  ["GET", /^v1\/charges\/([0-9a-f-]{36})$/, async ({ req, args, origin }) => {
    const { m } = await asKey(req);
    if (!(await find(args[0], m.id))) fail(404, "Cobrança não encontrada.");
    return json(view(await sync(args[0], 4000), origin));
  }],

  // ---------- Administração ----------
  ["GET", /^admin\/overview$/, async ({ req }) => {
    await asAdmin(req);
    const [sum, merchants, log, bal] = await Promise.all([totals(), store.list("merchants/", 500), store.list("audit/", 60), balance().catch(() => null)]);
    return json({
      balance: bal, audit: log,
      merchants: merchants.sort((a, b) => b.createdAt - a.createdAt)
        .map(({ id, name, cnpj, email, status, fee, createdAt, waitlist = [] }) => ({ id, name, cnpj, email, status, fee, stats: sum(id), createdAt, waitlist })),
    });
  }],
  ["GET", /^admin\/advances$/, async ({ req }) => { await asAdmin(req); return json({ items: await advances.all(), fund: await advances.funder() }); }],
  ["POST", /^admin\/milk\/link\/([0-9a-f-]{36})$/, async ({ req, args, body }) => { await asAdmin(req); await milk.setLink(args[0], body.ok === true, body.code); return json({ ok: true }); }],
  ["GET", /^admin\/milk\/find\/([0-9a-f-]{36})$/, async ({ req, args }) => {
    await asAdmin(req);
    const m = (await store.get("merchants/" + args[0])) || sec.fail(404, "Conta não encontrada.");
    return json({ items: await am.lookup(m, sec.text(new URL(req.url).searchParams.get("code") || "", "Código", 0, 20)) });
  }],
  ["GET", /^admin\/milk\/price\/([0-9a-f-]{36})\/(\d{4}-\d{2})$/, async ({ req, args }) => {
    await asAdmin(req);
    const m = await store.get("merchants/" + args[0]);
    return json({ unit: m?.milk?.fid ? await am.priceOf(m.milk.fid, args[1]) : 0 });
  }],
  ["PUT", /^admin\/milk\/source$/, async ({ req, body }) => { await asAdmin(req); await am.setSource(body.url); return json({ ok: true }); }],
  ["POST", /^admin\/milk\/import$/, async ({ req, body }) => { await asAdmin(req); return json(await milk.load(body.text)); }],
  ["POST", /^admin\/milk\/settle$/, async ({ req, body }) => { await asAdmin(req); return json({ settled: await advances.settleMonth(body.month) }); }],
  ["GET", /^admin\/milk$/, async ({ req }) => {
    await asAdmin(req);
    const list = (await store.list("merchants/", 500)).filter((m) => m.milk && m.milk.status !== "refused");
    return json({ ...milk.period(), source: await am.source(), items: await Promise.all(list.map(async (m) => ({ id: m.id, name: m.name, cnpj: m.cnpj, farm: m.milk.farm, asked: m.milk.name, ...(await milk.status(m)) }))) });
  }],
  ["PUT", /^admin\/fund$/, async ({ req, body }) => { await asAdmin(req); await advances.setFunder(body.id); return json({ ok: true }); }],
  ["POST", /^admin\/advances\/([0-9a-f-]{36})\/(offer|refuse|release|settle)$/, async ({ req, args, body }) => {
    await asAdmin(req);
    const [id, act] = args;
    if (act === "offer") await advances.offer(id, body);
    if (act === "refuse") await advances.refuse(id, body.reason);
    if (act === "release") await advances.release(id);
    if (act === "settle") await advances.settle(id);
    return json({ ok: true });
  }],
  ["PATCH", /^admin\/merchants\/([0-9a-f-]{36})$/, async ({ req, args, body }) => {
    await asAdmin(req);
    const ch = {};
    if (body.status !== undefined) ch.status = ["pending", "active", "blocked"].includes(body.status) ? body.status : fail(400, "Situação inválida.");
    if (body.fee !== undefined) {
      const { bps, fixed } = body.fee || {};
      if (!Number.isInteger(bps) || bps < 0 || bps > 2000 || !Number.isInteger(fixed) || fixed < 0 || fixed > 10000) fail(400, "Taxa inválida: até 20% e até R$ 100,00 fixos.");
      ch.fee = { bps, fixed };
    }
    const m = await store.update(`merchants/${args[0]}`, (d) => ({ ...d, ...ch }));
    if (!m) fail(404, "Lojista não encontrado.");
    await audit("admin", "lojista.alterado", `${m.name}: ${JSON.stringify(ch)}`, m.id);
    return json({ ok: true });
  }],
  ["POST", /^admin\/merchants\/([0-9a-f-]{36})\/credit$/, async ({ req, args, body }) => { await asAdmin(req); await account.testCredit(args[0], body.value); return json({ ok: true }, 201); }],
  ["POST", /^admin\/merchants\/([0-9a-f-]{36})\/reset$/, async ({ req, args, origin }) => {
    await asAdmin(req);
    const m = (await store.get(`merchants/${args[0]}`)) || fail(404, "Lojista não encontrado.");
    const t = sec.token();
    await store.set(`reset/${sha(t)}`, { uid: sha(m.email), exp: Date.now() + 3600_000 });
    await audit("admin", "senha.link_criado", m.name, m.id);
    return json({ url: `${origin}/painel#reset-${t}` });
  }],
  ["POST", /^admin\/webhook$/, async ({ req, origin }) => {
    await asAdmin(req);
    const url = origin + "/api/hooks/woovi";
    const { webhooks = [] } = await woovi("GET", "/webhook");
    if (webhooks.some((w) => w.url === url && w.event === EVENT && w.isActive !== false)) return json({ created: false });
    await woovi("POST", "/webhook", { webhook: { name: "Atlas Pay", event: EVENT, url, isActive: true } });
    await audit("admin", "woovi.webhook_criado", url);
    return json({ created: true });
  }],
];

export default async (req, context) => {
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api\//, "").replace(/\/$/, "");
    for (const [method, re, run, open] of routes) {
      const args = req.method === method && path.match(re)?.slice(1);
      if (!args) continue;
      if (method !== "GET" && !open) {
        // Contra pedidos forjados por outros sites: cabeçalho próprio e mesma origem.
        const site = req.headers.get("sec-fetch-site");
        if (req.headers.get("x-atlas") !== "1" || (site && site !== "same-origin")) fail(403, "Origem não permitida.");
      }
      let body = {};
      if (method !== "GET") {
        const raw = await req.text();
        if (raw.length > (path === "admin/milk/import" ? 400000 : 20000)) fail(413, "Pedido grande demais.");
        if (raw) try { body = JSON.parse(raw); } catch { fail(400, "JSON inválido."); }
        if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Envie um objeto JSON.");
      }
      return await run({ req, args, body, origin: url.origin, ip: context?.ip || "local" });
    }
    return json({ error: "Rota não encontrada." }, 404);
  } catch (e) {
    if (e instanceof sec.HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Erro interno. Tente de novo." }, 500);
  }
};

export const config = { path: "/api/*" };
