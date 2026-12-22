// Funções usadas por todas as telas.
const $ = (id) => document.getElementById(id);
const brl = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (d) => (d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
const STATUS = { ACTIVE: "Aguardando", COMPLETED: "Paga", EXPIRED: "Expirada", pending: "Em análise", active: "Ativa", blocked: "Bloqueada", requested: "Em análise", offered: "Proposta recebida", accepted: "Aguardando liberação", paid: "Liberada", settled: "Quitada", refused: "Recusada", canceled: "Cancelada" };
const tag = (s) => `<span class="tag ${esc(s)}">${esc(STATUS[s] || s)}</span>`;
const CHECK = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="20" fill="#0b7a4f"/><path d="M11 21l6 6 12-13" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

async function api(method, path, body) {
  let res, data;
  try {
    res = await fetch("/api/" + path, {
      method, credentials: "same-origin",
      headers: { "content-type": "application/json", "x-atlas": "1" },
      body: body && JSON.stringify(body),
    });
    data = await res.json();
  } catch {
    throw Object.assign(Error("Sem conexão com o servidor. Tente de novo."), { status: 0 });
  }
  if (!res.ok) throw Object.assign(Error(data.error || "Algo deu errado."), { status: res.status });
  return data;
}
function qr(el, text) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  el.innerHTML = q.createSvgTag({ scalable: true, margin: 0 });
}
async function copy(text, btn) {
  const old = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = "Copiado"; } catch { btn.textContent = "Selecione e copie"; }
  setTimeout(() => (btn.textContent = old), 1800);
}
// Envia um formulário: trava o botão, mostra o erro e destrava.
function onSubmit(form, run) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("[type=submit]"), err = form.querySelector(".err");
    err.textContent = "";
    btn.disabled = true;
    try { await run(Object.fromEntries(new FormData(form))); } catch (x) { err.textContent = x.message; }
    btn.disabled = false;
  });
}
const toCents = (v) => {
  const s = String(v).trim().replace(/^R\$\s*/, "");
  const n = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  if (!/^\d+(\.\d{1,2})?$/.test(n)) throw Error("Digite um valor como 25,90.");
  return Math.round(n * 100);
};

// Botão "Mostrar" em todo campo de senha, inclusive nos que aparecem depois.
function eyes(root) {
  for (const i of root.querySelectorAll("input[type=password]:not([data-eye])")) {
    i.dataset.eye = "1";
    const b = Object.assign(document.createElement("button"), { type: "button", className: "link eye", textContent: "Mostrar" });
    b.setAttribute("aria-label", "Mostrar senha");
    b.onclick = (e) => {
      e.preventDefault();
      const on = i.type === "password";
      i.type = on ? "text" : "password";
      b.textContent = on ? "Ocultar" : "Mostrar";
      b.setAttribute("aria-label", on ? "Ocultar senha" : "Mostrar senha");
    };
    i.closest("label").after(b);
  }
}
document.addEventListener("DOMContentLoaded", () => {
  eyes(document);
  new MutationObserver(() => eyes(document)).observe(document.body, { childList: true, subtree: true });
});

// Brilho que segue o ponteiro nos cartões.
addEventListener("pointermove", (e) => {
  const c = e.target.closest?.(".card");
  if (!c) return;
  c.classList.add("lit");
  const r = c.getBoundingClientRect();
  c.style.setProperty("--x", e.clientX - r.left + "px");
  c.style.setProperty("--y", e.clientY - r.top + "px");
}, { passive: true });

const ICON = {
  inicio: "M3 11l9-8 9 8v10h-6v-6H9v6H3z", pix: "M12 3l9 9-9 9-9-9zM8 12h8M13 9l3 3-3 3", cobrancas: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6", integracao: "M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16",
  conta: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6", lojistas: "M4 9l2-5h12l2 5M4 9v11h16V9M4 9h16M9 20v-6h6v6", auditoria: "M9 3h11v18H4V8zM8 12h8M8 16h8", config: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
  antecipar: "M13 2L4 14h7l-1 8 9-12h-7z", antecipacoes: "M13 2L4 14h7l-1 8 9-12h-7z",
  cartoes: "M3 6h18v13H3zM3 10h18M7 15h4", servicos: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM16.5 14v5M14 16.5h5", boleto: "M4 5v14M7 5v14M11 5v14M14 5v14M17 5v14M20 5v14", contas: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6", auto: "M20 12a8 8 0 11-3-6.200M20 3v5h-5", grana: "M3 7h18v11H3zM12 15a2.5 2.5 0 100-5 2.5 2.5 0 000 5z", sobe: "M3 17l6-6 4 4 8-9M15 6h6v6", maq: "M7 3h10v18H7zM10 6h4v4h-4zM10 14h1M13 14h1M10 17h1M13 17h1", escudo: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", volta: "M4 9h11a5 5 0 010 10H8M8 5L4 9l4 4", gente: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2 20c0-4 3-6 7-6s7 2 7 6M16 4a3.5 3.5 0 010 7M18 14c2.5.5 4 2.5 4 6", mundo: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18",
  leite: "M9 3h6v3l2 4v11H7V10l2-4zM7 13h10",
  entra: "M12 4v15M5 12l7 7 7-7", sai: "M12 20V5M5 12l7-7 7 7",
};
const icon = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;
for (const b of document.querySelectorAll("#menu [data-v]")) b.insertAdjacentHTML("afterbegin", icon(b.dataset.v));

// Números que contam até o valor. O texto final já está na tela para quem reduz movimento.
const shown = {};
function countUp(root) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  root.querySelectorAll("[data-n]").forEach((el, i) => {
    const to = +el.dataset.n, key = el.dataset.k || i, from = shown[key] ?? 0, money = el.dataset.money !== undefined, t0 = performance.now();
    shown[key] = to;
    if (from === to) return;
    (function tick(now) {
      const p = Math.min(1, Math.max(0, (now - t0) / 900)), v = Math.round(from + (to - from) * (1 - (1 - p) ** 4));
      el.textContent = money ? brl(v) : v;
      if (p < 1 && el.isConnected) requestAnimationFrame(tick);
    })(t0);
  });
}

const day = (d) => (d ? d.split("-").reverse().join("/") : "");
const pct = (bps) => (bps / 100).toLocaleString("pt-BR") + "%";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const monthName = (ym) => MONTHS[+ym.slice(5) - 1];
const liters = (n) => (n || 0).toLocaleString("pt-BR") + " L";
const perLiter = (u) => "R$ " + (u / 10000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
