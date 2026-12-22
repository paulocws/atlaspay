// Servidor do Atlas Play. A chave da Woovi fica só aqui, nunca no navegador.
// Travado no ambiente de testes: trocar para produção exige revisão de segurança.
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

const WOOVI = "https://api.woovi-sandbox.com/api/v1";
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });
const hash = (s) => createHash("sha256").update(String(s)).digest();

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function woovi(method, path, body) {
  let res;
  try {
    res = await fetch(WOOVI + path, {
      method,
      headers: {
        Authorization: process.env.WOOVI_APP_ID,
        "Content-Type": "application/json",
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new ApiError("A Woovi não respondeu. Tente de novo.", 502);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.error || data.errors?.[0]?.message || "sem detalhes";
    throw new ApiError(`A Woovi recusou (${res.status}): ${typeof detail === "string" ? detail : JSON.stringify(detail)}`, 502);
  }
  return data;
}

// Devolve ao navegador só os campos que a tela usa.
const clean = (c, brCode) => ({
  correlationID: c.correlationID,
  value: c.value,
  status: c.status,
  comment: c.comment,
  createdAt: c.createdAt,
  brCode: c.brCode || brCode,
  paymentLinkUrl: c.paymentLinkUrl,
  customer: c.customer?.name ? { name: c.customer.name } : undefined,
});

export default async (req) => {
  const { WOOVI_APP_ID, ATLAS_CODE } = process.env;
  if (!WOOVI_APP_ID || !ATLAS_CODE || ATLAS_CODE.length < 12)
    return json({ error: "Configure WOOVI_APP_ID e ATLAS_CODE (mínimo de 12 caracteres) no Netlify." }, 503);
  if (!timingSafeEqual(hash(req.headers.get("x-atlas-code") || ""), hash(ATLAS_CODE)))
    return json({ error: "Código de acesso incorreto." }, 401);

  const path = new URL(req.url).pathname.replace(/^\/api\//, "").replace(/\/$/, "");
  try {
    if (req.method === "GET" && path === "balance") {
      const { accounts = [] } = await woovi("GET", "/account/");
      const acc = accounts.find((a) => a.isDefault) || accounts[0];
      if (!acc) throw new ApiError("Nenhuma conta encontrada.", 404);
      let bal = acc.balance;
      // Nem sempre a lista traz o saldo: nesse caso, consulta a conta pelo ID.
      if (typeof (bal?.available ?? bal?.total) !== "number" && acc.accountId)
        bal = (await woovi("GET", "/account/" + encodeURIComponent(acc.accountId))).account?.balance;
      const value = bal?.available ?? bal?.total;
      if (typeof value !== "number")
        throw new ApiError(`Saldo não veio na resposta. Campos da conta: ${Object.keys(acc).join(", ")}.`, 502);
      return json({ balance: value });
    }

    if (req.method === "GET" && path === "charges") {
      const { charges = [] } = await woovi("GET", "/charge?limit=20");
      return json({ charges: charges.map((c) => clean(c)) });
    }

    if (req.method === "POST" && path === "charges") {
      const b = await req.json().catch(() => null);
      if (!b || !Number.isInteger(b.value) || b.value < 1 || b.value > 1_000_000)
        return json({ error: "Valor inválido." }, 400);
      // O nome entra na descrição: a Woovi pede CPF ou contato para cadastrar um cliente.
      const text = [b.name, b.comment].filter((x) => typeof x === "string" && x).join(" - ").slice(0, 140);
      const d = await woovi("POST", "/charge", {
        correlationID: randomUUID(),
        value: b.value,
        comment: text || "Teste Atlas Play",
      });
      return json({ charge: clean(d.charge, d.brCode) }, 201);
    }

    const one = path.match(/^charges\/([\w-]{1,100})$/);
    if (req.method === "GET" && one) {
      const d = await woovi("GET", "/charge/" + one[1]);
      return json({ charge: clean(d.charge, d.brCode) });
    }
    return json({ error: "Rota não encontrada." }, 404);
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Erro interno." }, 500);
  }
};

export const config = { path: "/api/*" };
