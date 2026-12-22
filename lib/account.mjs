// Conta digital: saldo, PIN e envio de Pix.
// Saldo = entradas (registros únicos, que não duplicam) menos o total debitado (gravação condicional, que impede gasto em dobro).
import { randomUUID } from "node:crypto";
import * as store from "./store.mjs";
import { audit, totals } from "./charges.mjs";
import { cents, checkPassword, cpf, email, fail, hashPassword, limit, sha, text } from "./security.mjs";
import { SANDBOX, woovi } from "./woovi.mjs";

export const DAILY = 500_000;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const acctKey = (mid) => `acct/${mid}`;

async function credits(mid) {
  const t = await totals(mid);
  let sum = t.value - t.fee;
  for (const k of await store.keys(`in/${mid}/`)) sum += +k.split("_").pop();
  return sum;
}
export async function summary(mid) {
  const [a, c] = await Promise.all([store.get(acctKey(mid)), credits(mid)]);
  return { balance: c - (a?.debit || 0), pin: !!a?.pin, limit: DAILY, used: a?.day === today() ? a.used : 0 };
}

export async function setPin(m, who, pin) {
  if (!/^\d{6}$/.test(pin ?? "")) fail(400, "O PIN deve ter 6 números.");
  if (/^(\d)\1+$/.test(pin) || "01234567890123456789".includes(pin) || "98765432109876543210".includes(pin)) fail(400, "Esse PIN é fácil demais. Escolha outro.");
  const hash = await hashPassword(pin);
  if (!(await store.create(acctKey(m.id), { debit: 0, open: {}, day: "", used: 0, pin: hash })))
    await store.update(acctKey(m.id), (d) => ({ ...d, pin: hash }));
  await audit(who, "pin.definido", "", m.id);
}

export function pixKey(type, raw) {
  const v = text(raw, "Chave Pix", 5, 160), digits = v.replace(/\D/g, "");
  if (type === "EMAIL") return email(v);
  if (type === "CPF") return cpf(digits);
  if (type === "CNPJ") return /^\d{14}$/.test(digits) ? digits : fail(400, "CNPJ inválido.");
  if (type === "PHONE") {
    const p = digits.length > 11 && digits.startsWith("55") ? digits.slice(2) : digits;
    return /^\d{10,11}$/.test(p) ? "+55" + p : fail(400, "Telefone inválido. Use DDD e número.");
  }
  if (type === "RANDOM") return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : fail(400, "Chave aleatória inválida.");
  fail(400, "Escolha o tipo da chave.");
}
// Conta do próprio Atlas Pay, quando a chave é o e-mail dela.
async function inside(type, key) {
  const u = type === "EMAIL" && (await store.get(`users/${sha(key)}`));
  const m = u && (await store.get(`merchants/${u.mid}`));
  return m?.status === "active" ? m : null;
}
export async function preview(m, type, raw) {
  const key = pixKey(type, raw), dest = await inside(type, key);
  if (dest?.id === m.id) fail(400, "Essa é a sua própria conta.");
  return { key, name: dest?.name || null, inside: !!dest, dest: dest?.id };
}

const txKey = async (id, mid) => {
  const i = /^[0-9a-f-]{36}$/.test(id) && (await store.get(`txidx/${id}`));
  return i && i.mid === mid ? i.key : null;
};
export const history = (mid) => store.list(`tx/${mid}/`, 100);

// Tira da conta financiadora o valor de uma antecipação. O registro por identificador fica para sempre: nunca debita duas vezes.
export async function fund(mid, id, value) {
  const have = await credits(mid);
  await store.create(acctKey(mid), { debit: 0, open: {}, day: "", used: 0, pin: null });
  let short = false;
  await store.update(acctKey(mid), (d) => {
    if (d.funded?.[id]) return null;
    short = d.debit + value > have;
    return short ? null : { ...d, debit: d.debit + value, funded: { ...d.funded, [id]: value } };
  });
  if (short) fail(400, "A sua conta não tem saldo para liberar esse valor.");
}
export const funded = async (mid, id) => !!(await store.get(acctKey(mid)))?.funded?.[id];

export async function confirmPin(m, who, pin) {
  const a = await store.get(acctKey(m.id));
  if (!a?.pin) fail(400, "Crie seu PIN em Pix e extrato antes de continuar.");
  await limit("pin", m.id, 6, 900);
  if (!(await checkPassword(String(pin ?? ""), a.pin))) {
    await audit(who, "pin.recusado", "", m.id);
    fail(400, "PIN incorreto.");
  }
  await store.del(`rl/pin/${sha(m.id)}`);
}

export async function send(m, who, input) {
  const id = String(input.id ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) fail(400, "Pedido inválido.");
  const value = cents(input.value), note = text(input.note ?? "", "Mensagem", 0, 100);
  const { key, name, inside: local, dest } = await preview(m, input.type, input.key);
  await confirmPin(m, who, input.pin);

  const path = `tx/${m.id}/${store.stamp()}-${id}`;
  if (!(await store.create(`txidx/${id}`, { mid: m.id, key: path }))) {
    const old = await txKey(id, m.id);
    return (old && (await store.get(old))) || fail(409, "Esse envio já está sendo processado.");
  }
  const have = await credits(m.id);
  let why = "";
  const ok = await store.update(acctKey(m.id), (d) => {
    if (id in d.open) { why = "Esse envio já está sendo processado."; return null; }
    const used = d.day === today() ? d.used : 0;
    why = d.debit + value > have ? "Saldo insuficiente." : used + value > DAILY ? "Esse valor passa do seu limite diário." : "";
    return why ? null : { ...d, debit: d.debit + value, day: today(), used: used + value, open: { ...d.open, [id]: value } };
  });
  if (!ok) {
    if (!why.startsWith("Esse envio")) await store.del(`txidx/${id}`);
    fail(400, why || "Não foi possível debitar. Tente de novo.");
  }
  await store.set(path, { id, dir: "out", local, dest, value, type: input.type, key, name, note, status: "PROCESSING", at: Date.now() });
  await audit(who, "pix.enviado", id, m.id);
  if (!local)
    await woovi("POST", "/payment", {
      type: "PIX_KEY", value, destinationAlias: key, destinationAliasType: input.type, correlationID: id, comment: note || "Atlas Pay", autoApprove: true,
    }).catch(async (e) => {
      if (e.upstream >= 400 && e.upstream < 500 && e.upstream !== 408 && e.upstream !== 429) await store.update(path, (d) => ({ ...d, refused: true }));
    }); // O resultado é decidido por settle(), consultando o provedor.
  return settle(m, id);
}

// Conclui um envio. Pode rodar várias vezes: cada efeito acontece uma vez só.
export async function settle(m, id) {
  const path = (await txKey(id, m.id)) || fail(404, "Transferência não encontrada.");
  const tx = await store.get(path);
  if (!tx || tx.status !== "PROCESSING") return tx;
  let status = "PROCESSING", reason = "";
  if (tx.local) {
    // O destino foi conferido no envio e fica gravado: repetir esta etapa leva sempre ao mesmo lugar.
    await store.set(`in/${tx.dest}/${id}_${tx.value}`, { from: m.id });
    await store.set(`tx/${tx.dest}/${store.stamp(tx.at)}-${id}`, { id, dir: "in", local: true, value: tx.value, name: m.name, note: tx.note, status: "COMPLETED", at: tx.at });
    status = "COMPLETED";
  } else {
    try {
      const real = (await woovi("GET", "/payment/" + id)).payment?.status || "";
      if (real === "CONFIRMED") status = "COMPLETED";
      else if (/FAIL|REJECT|DENI|ERROR|CANCEL/.test(real)) { status = "FAILED"; reason = "O provedor Pix não concluiu o envio."; }
    } catch (e) {
      // Só devolve o dinheiro quando o provedor afirma que o pagamento não existe. Na dúvida, continua em processamento.
      if ([400, 404].includes(e.upstream) || (tx.refused && [401, 403].includes(e.upstream))) { status = "FAILED"; reason = "O provedor Pix recusou o envio. O envio de Pix pode não estar liberado na conta."; }
    }
  }
  if (status === "PROCESSING") return tx;
  if (status === "FAILED") await store.set(`in/${m.id}/rev-${id}_${tx.value}`, { reversal: true });
  const next = await store.update(path, (d) => (d.status === "PROCESSING" ? { ...d, status, reason, doneAt: Date.now() } : null));
  await store.update(acctKey(m.id), (d) => {
    if (!(id in d.open)) return null;
    const { [id]: v, ...open } = d.open;
    return { ...d, open, used: status === "FAILED" && d.day === today() ? Math.max(0, d.used - v) : d.used };
  });
  if (next) await audit("sistema", status === "FAILED" ? "pix.devolvido" : "pix.concluido", id, m.id);
  return next || store.get(path);
}

// Saldo de mentira para testes. Só existe com a Woovi no sandbox; em produção a rota recusa.
export async function testCredit(mid, value) {
  if (!SANDBOX) fail(403, "Saldo de teste só existe no ambiente de testes.");
  const m = (await store.get(`merchants/${mid}`)) || fail(404, "Conta não encontrada.");
  const id = randomUUID(), at = Date.now(), v = Number.isInteger(value) && value > 0 && value <= 100_000_000 ? value : fail(400, "Use um valor de R$ 0,01 até R$ 1.000.000,00.");
  await store.set(`in/${mid}/test-${id}_${v}`, { test: true });
  await store.set(`tx/${mid}/${store.stamp(at)}-${id}`, { id, dir: "in", local: true, test: true, value: v, name: "Saldo de teste", note: "Adicionado pelo administrador", status: "COMPLETED", at });
  await audit("admin", "saldo.teste", `${m.name}: ${(v / 100).toFixed(2)}`, mid);
}
