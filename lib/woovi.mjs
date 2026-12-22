// Conversa com a Woovi. Travado no ambiente de testes de propósito.
import { fail, HttpError } from "./security.mjs";

const BASE = "https://api.woovi-sandbox.com/api/v1";
export const SANDBOX = new URL(BASE).host === "api.woovi-sandbox.com";

export async function woovi(method, path, body) {
  const key = process.env.WOOVI_APP_ID;
  if (!key) fail(503, "Configure WOOVI_APP_ID no Netlify.");
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { Authorization: key, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(7000),
    });
  } catch {
    fail(502, "O provedor Pix não respondeu. Tente de novo.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("woovi", method, path.split("/")[1], res.status, JSON.stringify(data).slice(0, 300));
    throw Object.assign(new HttpError(502, `O provedor Pix recusou a operação (${res.status}).`), { upstream: res.status });
  }
  return data;
}

export async function balance() {
  const { accounts = [] } = await woovi("GET", "/account/");
  const acc = accounts.find((a) => a.isDefault) || accounts[0];
  let b = acc?.balance;
  if (typeof (b?.available ?? b?.total) !== "number" && acc?.accountId)
    b = (await woovi("GET", "/account/" + encodeURIComponent(acc.accountId))).account?.balance;
  return b?.available ?? b?.total ?? null;
}
