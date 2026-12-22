import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start } from "./helper.mjs";
import { cnpj, hookUrl, isPrivate } from "../lib/security.mjs";

let env, ip = 0;
before(async () => { env = await start(); });
after(() => env.stop());

async function call(method, path, body, { cookie, headers = {}, from = "10.1.1." + ++ip } = {}) {
  const r = await env.handler(new Request("https://atlas.test/api/" + path, {
    method, headers: { "x-atlas": "1", ...(cookie && { cookie }), ...headers }, body: body && JSON.stringify(body),
  }), { ip: from });
  return { status: r.status, data: await r.json(), cookie: r.headers.get("set-cookie")?.split(";")[0], raw: r.headers.get("set-cookie") };
}
const acc = (n) => ({ name: "Pessoa " + n, company: "Loja " + n, cnpj: "11.222.333/0001-81", email: `loja${n}@exemplo.com`, password: "senha-forte-123" });
let a, b, admin, ida, key;

test("cadastro valida dados e começa em análise", async () => {
  assert.equal((await call("POST", "auth/signup", { ...acc(1), cnpj: "11.222.333/0001-80" })).status, 400);
  assert.equal((await call("POST", "auth/signup", { ...acc(1), password: "curta" })).status, 400);
  const r = await call("POST", "auth/signup", acc(1));
  assert.equal(r.status, 201);
  assert.match(r.raw, /^__Host-atlas=.*HttpOnly; Secure; SameSite=Strict/);
  assert.ok(!JSON.stringify(r.data).includes("pass"));
  a = r.cookie;
  b = (await call("POST", "auth/signup", acc(2))).cookie;
  assert.equal((await call("POST", "auth/signup", acc(1))).status, 409);
  assert.equal((await call("POST", "charges", { value: 100 }, { cookie: a })).status, 403);
});
test("administração exige o código e recusa lojista", async () => {
  assert.equal((await call("GET", "admin/overview")).status, 401);
  assert.equal((await call("GET", "admin/overview", null, { cookie: a })).status, 401);
  assert.equal((await call("POST", "auth/admin", { code: "errado" })).status, 401);
  admin = (await call("POST", "auth/admin", { code: "codigo-admin-de-teste" })).cookie;
  const o = await call("GET", "admin/overview", null, { cookie: admin });
  assert.equal(o.data.balance, 1000199);
  for (const m of o.data.merchants) assert.equal((await call("PATCH", "admin/merchants/" + m.id, { status: "active" }, { cookie: admin })).status, 200);
  assert.equal((await call("GET", "me", null, { cookie: admin })).status, 401);
});
test("cobrança calcula a taxa e um lojista não vê a do outro", async () => {
  for (const value of [0, -1, 1.5, "100", 1000001]) assert.equal((await call("POST", "charges", { value }, { cookie: a })).status, 400);
  const r = await call("POST", "charges", { value: 4590, description: "Pedido" }, { cookie: a });
  assert.deepEqual([r.status, r.data.fee, r.data.net], [201, 45, 4545]);
  ida = r.data.id;
  assert.equal((await call("GET", "charges", null, { cookie: b })).data.charges.length, 0);
  assert.equal((await call("POST", `charges/${ida}/sync`, {}, { cookie: b })).status, 404);
});
test("aviso falso não dá baixa; aviso verdadeiro dá uma vez só", async () => {
  const fake = { event: "OPENPIX:CHARGE_COMPLETED", charge: { correlationID: ida, status: "COMPLETED", value: 4590 } };
  await call("POST", "hooks/woovi", fake, { headers: { "x-atlas": "" } });
  assert.equal((await call("GET", "charges", null, { cookie: a })).data.charges[0].status, "ACTIVE");
  env.pay(ida);
  await Promise.all([1, 2, 3, 4, 5].map(() => call("POST", "hooks/woovi", fake, { headers: { "x-atlas": "" } })));
  const { data } = await call("GET", "me", null, { cookie: a });
  assert.deepEqual(data.merchant.stats, { count: 1, value: 4590, fee: 45 });
});
test("valor diferente na Woovi não dá baixa", async () => {
  const { data } = await call("POST", "charges", { value: 500 }, { cookie: a });
  env.charges.get(data.id).value = 1;
  env.pay(data.id);
  await call("POST", "hooks/woovi", { charge: { correlationID: data.id } });
  assert.equal((await call("GET", "me", null, { cookie: a })).data.merchant.stats.count, 1);
});
test("chave de API: idempotência, isolamento e revogação", async () => {
  key = (await call("POST", "keys", { name: "loja" }, { cookie: a })).data.secret;
  const h = { authorization: "Bearer " + key, "x-atlas": "" }, before = env.posts();
  const send = (value) => call("POST", "v1/charges", { value }, { headers: { ...h, "idempotency-key": "pedido-1042" } });
  const one = await send(700), two = await send(700);
  assert.equal(one.status, 201);
  assert.equal(one.data.id, two.data.id);
  assert.equal(env.posts() - before, 1);
  assert.equal((await send(800)).status, 409);
  const other = (await call("POST", "charges", { value: 300 }, { cookie: b })).data.id;
  assert.equal((await call("GET", "v1/charges/" + other, null, { headers: h })).status, 404);
  const me = (await call("GET", "me", null, { cookie: a })).data;
  assert.ok(!JSON.stringify(me).includes(key));
  assert.ok(!("hash" in me.keys[0]));
  assert.equal((await call("DELETE", "keys/" + me.keys[0].id, null, { cookie: b })).status, 404);
  assert.equal((await call("DELETE", "keys/" + me.keys[0].id, null, { cookie: a })).status, 200);
  assert.equal((await call("GET", "v1/charges", null, { headers: h })).status, 401);
});
test("pedido de outro site é recusado", async () => {
  assert.equal((await call("POST", "charges", { value: 100 }, { cookie: a, headers: { "x-atlas": "" } })).status, 403);
  assert.equal((await call("POST", "charges", { value: 100 }, { cookie: a, headers: { "sec-fetch-site": "cross-site" } })).status, 403);
});
test("muitas senhas erradas bloqueiam por um tempo", async () => {
  let last;
  for (let i = 0; i < 9; i++) last = await call("POST", "auth/login", { email: acc(2).email, password: "errada" }, { from: "9.9.9.9" });
  assert.equal(last.status, 429);
});
test("trocar ou redefinir a senha derruba as sessões antigas", async () => {
  const r = await call("POST", "me/password", { current: acc(1).password, password: "outra-senha-456" }, { cookie: a });
  assert.equal((await call("GET", "me", null, { cookie: a })).status, 401);
  a = r.cookie;
  assert.equal((await call("GET", "me", null, { cookie: a })).status, 200);
  const m = (await call("GET", "admin/overview", null, { cookie: admin })).data.merchants.find((x) => x.email === acc(1).email);
  const { url } = (await call("POST", `admin/merchants/${m.id}/reset`, {}, { cookie: admin })).data;
  const token = url.split("#reset-")[1];
  assert.equal((await call("POST", "auth/reset/check", { token })).data.email, acc(1).email);
  const back = await call("POST", "auth/reset", { token, password: "senha-nova-789x" });
  assert.equal((await call("GET", "me", null, { cookie: back.cookie })).status, 200);
  assert.equal((await call("POST", "auth/reset", { token, password: "senha-nova-789x" })).status, 400);
  assert.equal((await call("GET", "me", null, { cookie: a })).status, 401);
  assert.equal((await call("POST", "auth/login", { email: acc(1).email, password: "senha-nova-789x" })).status, 200);
});
test("conta digital: PIN, saldo, gasto em dobro e devolução", async () => {
  const x = (await call("POST", "auth/signup", acc(7))).cookie, y = (await call("POST", "auth/signup", acc(8))).cookie;
  for (const m of (await call("GET", "admin/overview", null, { cookie: admin })).data.merchants) if (m.status === "pending") await call("PATCH", "admin/merchants/" + m.id, { status: "active", fee: { bps: 0, fixed: 0 } }, { cookie: admin });
  const c = (await call("POST", "charges", { value: 10000 }, { cookie: x })).data.id;
  env.pay(c);
  await call("POST", "hooks/woovi", { charge: { correlationID: c } });
  const bal = async (k) => (await call("GET", "me", null, { cookie: k })).data.account.balance;
  assert.equal(await bal(x), 10000);
  const go = (value, o = {}) => call("POST", "account/send", { id: crypto.randomUUID(), type: "EMAIL", key: acc(8).email, value, pin: "482913", ...o }, { cookie: x });
  assert.equal((await go(100)).status, 400);
  assert.equal((await call("POST", "account/pin", { pin: "123456", password: acc(7).password }, { cookie: x })).status, 400);
  assert.equal((await call("POST", "account/pin", { pin: "482913", password: "errada" }, { cookie: x })).status, 400);
  assert.equal((await call("POST", "account/pin", { pin: "482913", password: acc(7).password }, { cookie: x })).status, 200);
  assert.equal((await go(100, { pin: "000000" })).status, 400);
  assert.equal((await go(100, { key: acc(7).email })).status, 400);
  assert.equal((await go(10001)).status, 400);
  const many = await Promise.all([1, 2, 3, 4, 5].map(() => go(4000)));
  assert.equal(many.filter((r) => r.status === 201).length, 2);
  assert.deepEqual([await bal(x), await bal(y)], [2000, 8000]);
  const id = crypto.randomUUID();
  await Promise.all([go(500, { id }), go(500, { id })]);
  await go(500, { id });
  assert.deepEqual([await bal(x), await bal(y)], [1500, 8500]);
  const out = { type: "CPF", key: "529.982.247-25" };
  assert.equal((await go(300, out)).data.status, "COMPLETED");
  assert.equal(await bal(x), 1200);
  env.mode.pay = "refuse";
  assert.equal((await go(300, out)).data.status, "FAILED");
  assert.equal(await bal(x), 1200);
  env.mode.pay = "down";
  const p = (await go(200, out)).data;
  assert.equal(p.status, "PROCESSING");
  assert.equal(await bal(x), 1000);
  env.mode.pay = "ok";
  await Promise.all([1, 2, 3].map(() => call("POST", `account/history/${p.id}/sync`, {}, { cookie: x })));
  assert.equal(await bal(x), 1200);
  assert.equal((await call("POST", `account/history/${p.id}/sync`, {}, { cookie: y })).status, 404);
});
test("antecipação: proposta, PIN, liberação única e isolamento", async () => {
  const x = (await call("POST", "auth/login", { email: acc(7).email, password: acc(7).password })).cookie, y = (await call("POST", "auth/login", { email: acc(8).email, password: acc(8).password })).cookie;
  const due = new Date(Date.now() + 30 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const ask = (o) => call("POST", "advances", { value: 100000, payer: "Mercado Sul", doc: "NF 10", due, ...o }, { cookie: x });
  assert.equal((await ask({ due: "2020-01-01" })).status, 400);
  const { id } = (await ask()).data;
  assert.equal((await ask()).status, 409);
  const adm = (act, b = {}) => call("POST", `admin/advances/${id}/${act}`, b, { cookie: admin }), user = (act, b, k = x) => call("POST", `advances/${id}/${act}`, b, { cookie: k });
  const bal = async () => (await call("GET", "me", null, { cookie: x })).data.account.balance, start = await bal();
  assert.equal((await call("POST", `admin/advances/${id}/offer`, { bps: 1 }, { cookie: x })).status, 401);
  assert.equal((await adm("release")).status, 409);
  assert.equal((await adm("offer", { bps: 250 })).status, 200);
  const a = (await call("GET", "advances", null, { cookie: x })).data.items[0];
  assert.deepEqual([a.days, a.off, a.net], [30, 2500, 97500]);
  assert.equal((await call("GET", "advances", null, { cookie: y })).data.items.length, 0);
  assert.equal((await user("accept", { pin: "482913" }, y)).status, 404);
  assert.equal((await user("accept", { pin: "111222" })).status, 400);
  assert.equal((await adm("release")).status, 409);
  assert.equal((await user("accept", { pin: "482913" })).status, 200);
  assert.equal((await adm("offer", { bps: 900 })).status, 409);
  assert.equal(await bal(), start);
  assert.equal((await adm("release")).status, 400);
  const list = (await call("GET", "admin/overview", null, { cookie: admin })).data.merchants, of = (n) => list.find((m) => m.email === acc(n).email).id;
  assert.equal((await call("PUT", "admin/fund", { id: of(8) }, { cookie: y })).status, 401);
  await call("PUT", "admin/fund", { id: of(7) }, { cookie: admin });
  assert.equal((await adm("release")).status, 400);
  await call("PUT", "admin/fund", { id: of(8) }, { cookie: admin });
  assert.equal((await adm("release")).status, 400);
  assert.equal(await bal(), start);
  const c = (await call("POST", "charges", { value: 200000 }, { cookie: y })).data.id;
  env.pay(c);
  await call("POST", "hooks/woovi", { charge: { correlationID: c } });
  const mineBal = async () => (await call("GET", "me", null, { cookie: y })).data.account.balance, before = await mineBal();
  await Promise.all([adm("release"), adm("release"), adm("release")]);
  assert.equal(await mineBal(), before - 97500);
  assert.equal(await bal(), start + 97500);
  assert.equal((await adm("refuse")).status, 409);
  assert.equal((await adm("settle")).status, 200);
  assert.equal((await adm("release")).status, 409);
  assert.equal(await bal(), start + 97500);
});
test("administrador e lojista ficam conectados ao mesmo tempo no mesmo navegador", async () => {
  const s = await call("POST", "auth/login", { email: acc(2).email, password: acc(2).password });
  const both = s.cookie + "; " + admin;
  assert.equal((await call("GET", "me", null, { cookie: both })).status, 200);
  assert.equal((await call("GET", "admin/overview", null, { cookie: both })).status, 200);
  await call("POST", "auth/logout", { role: "admin" }, { cookie: s.cookie });
  assert.equal((await call("GET", "me", null, { cookie: both })).status, 200);
});
test("bloquear corta o acesso; sair encerra a sessão", async () => {
  const s = (await call("POST", "auth/login", { email: acc(2).email, password: acc(2).password })).cookie;
  await call("POST", "auth/logout", {}, { cookie: s });
  assert.equal((await call("GET", "me", null, { cookie: s })).status, 401);
  const m = (await call("GET", "admin/overview", null, { cookie: admin })).data.merchants.find((x) => x.email === acc(2).email);
  await call("PATCH", "admin/merchants/" + m.id, { status: "blocked" }, { cookie: admin });
  assert.equal((await call("GET", "me", null, { cookie: b })).status, 403);
});
test("webhook só aceita endereço público e CNPJ alfanumérico é aceito", () => {
  for (const u of ["http://x.com", "https://127.0.0.1", "https://[::1]/", "https://localhost", "https://a:b@x.com", "https://x.com:8080", "https://2130706433/"]) assert.throws(() => hookUrl(u), u);
  assert.equal(hookUrl("https://loja.com/aviso"), "https://loja.com/aviso");
  for (const i of ["10.0.0.1", "169.254.169.254", "192.168.1.1", "172.20.0.1", "::1"]) assert.ok(isPrivate(i), i);
  assert.ok(!isPrivate("8.8.8.8"));
  assert.equal(cnpj("12.ABC.345/01DE-35"), "12ABC34501DE35");
});
