// Senhas, sessões, limites de tentativa e validações.
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { promisify } from "node:util";
import * as store from "./store.mjs";

const derive = promisify(scrypt);
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => {
  throw new HttpError(status, message);
};

export const sha = (s) => createHash("sha256").update(String(s)).digest("hex");
export const token = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const same = (a, b) =>
  timingSafeEqual(createHash("sha256").update(String(a)).digest(), createHash("sha256").update(String(b)).digest());

export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await derive(password.normalize("NFC"), salt, 64, COST)).toString("hex");
}
const DUMMY = "00".repeat(16) + ":" + "00".repeat(64);
export async function checkPassword(password, saved) {
  // Sem usuário, faz a mesma conta: o tempo de resposta não revela quais e-mails existem.
  const [salt, hash] = (saved || DUMMY).split(":");
  const got = await derive(String(password).slice(0, 400).normalize("NFC"), salt, 64, COST);
  return timingSafeEqual(got, Buffer.from(hash, "hex")) && !!saved;
}

// Limite de tentativas por janela de tempo.
export async function limit(name, id, max, seconds) {
  const key = `rl/${name}/${sha(id)}`;
  const now = Date.now();
  if (await store.create(key, { n: 1, reset: now + seconds * 1000 })) return;
  const r = await store.update(key, (d) =>
    d.reset < now ? { n: 1, reset: now + seconds * 1000 } : { ...d, n: d.n + 1 });
  if (r && r.n > max) fail(429, "Muitas tentativas. Aguarde alguns minutos e tente de novo.");
}

export const text = (v, name, min, max) => {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim() : "";
  if (s.length < min || s.length > max)
    fail(400, min ? `${name}: use de ${min} a ${max} caracteres.` : `${name}: use até ${max} caracteres.`);
  return s;
};
export const email = (v) => {
  const s = text(v, "E-mail", 5, 160).toLowerCase();
  if (!/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(s)) fail(400, "E-mail inválido.");
  return s;
};
export const password = (v) => {
  if (typeof v !== "string" || v.length < 12 || v.length > 200) fail(400, "Use uma senha de 12 caracteres ou mais.");
  if (new Set(v).size < 6) fail(400, "Essa senha é fácil de adivinhar. Misture mais caracteres.");
  return v;
};
export const cents = (v) => {
  if (!Number.isInteger(v) || v < 1 || v > 1_000_000) fail(400, "O valor deve ser em centavos, de 1 a 1000000 (R$ 10.000,00).");
  return v;
};
// Aceita o CNPJ numérico e o alfanumérico.
export const cnpj = (v) => {
  const s = String(v ?? "").toUpperCase().replace(/[.\-/\s]/g, "");
  const digit = (n) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += (s.charCodeAt(i) - 48) * (((n - 1 - i) % 8) + 2);
    return sum % 11 < 2 ? 0 : 11 - (sum % 11);
  };
  if (!/^[0-9A-Z]{12}\d{2}$/.test(s) || /^(.)\1+$/.test(s) || digit(12) !== +s[12] || digit(13) !== +s[13])
    fail(400, "CNPJ inválido.");
  return s;
};

export const cpf = (v) => {
  const s = String(v ?? "").replace(/\D/g, "");
  const d = (n) => { let t = 0; for (let i = 0; i < n; i++) t += +s[i] * (n + 1 - i); return ((t * 10) % 11) % 10; };
  if (!/^\d{11}$/.test(s) || /^(\d)\1+$/.test(s) || d(9) !== +s[9] || d(10) !== +s[10]) fail(400, "CPF inválido.");
  return s;
};
export const taxId = (v) => (String(v ?? "").replace(/[^0-9A-Za-z]/g, "").length === 11 ? cpf(v) : cnpj(v));

// Endereço de aviso do lojista: só HTTPS público, para ninguém usar o servidor contra redes internas.
export function hookUrl(v) {
  let u;
  try { u = new URL(String(v)); } catch { fail(400, "Endereço de webhook inválido."); }
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password || isIP(u.hostname.replace(/[[\]]/g, "")) || !u.hostname.includes("."))
    fail(400, "O webhook precisa ser um endereço https:// público, com domínio.");
  return u.href.slice(0, 500);
}
const priv = new BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]])
  priv.addSubnet(ip, bits);
export const isPrivate = (ip) => isIP(ip) !== 4 || priv.check(ip);

export const sign = (secret, body, t = Math.floor(Date.now() / 1000)) =>
  `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

// Envia o aviso preso ao IP já conferido e sem seguir redirecionamento.
export async function postHook(url, secret, payload) {
  const body = JSON.stringify(payload);
  const u = new URL(hookUrl(url));
  const found = await lookup(u.hostname, { family: 4 }).catch(() => null);
  if (!found || isPrivate(found.address)) return { ok: false, status: 0, error: "Domínio não encontrado ou não permitido." };
  return new Promise((done) => {
    const req = request(u, {
      method: "POST",
      timeout: 5000,
      lookup: (_h, o, cb) => (o.all ? cb(null, [found]) : cb(null, found.address, 4)),
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "user-agent": "AtlasPay/1.0", "x-atlas-signature": sign(secret, body) },
    }, (res) => {
      res.resume();
      done({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode });
    });
    const stop = setTimeout(() => req.destroy(new Error("tempo esgotado")), 6000);
    req.on("timeout", () => req.destroy(new Error("tempo esgotado")));
    req.on("error", (e) => done({ ok: false, status: 0, error: e.message.slice(0, 120) }));
    req.on("close", () => clearTimeout(stop));
    req.end(body);
  });
}
