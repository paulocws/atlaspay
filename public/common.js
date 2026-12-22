// Funções usadas por todas as telas.
const $ = (id) => document.getElementById(id);
const brl = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (d) => (d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
const STATUS = { ACTIVE: "Aguardando", COMPLETED: "Paga", EXPIRED: "Expirada", pending: "Em análise", active: "Ativa", blocked: "Bloqueada" };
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
