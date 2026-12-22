let me, charges = [], events = [], view = "inicio", q = "", st = "", resetToken = "";
const TITLES = { inicio: "Início", cobrancas: "Cobranças", integracao: "Integração", conta: "Conta" };

function gate(which) {
  $("app").hidden = true;
  $("gate").hidden = false;
  for (const f of ["login", "signup", "reset"]) $(f).hidden = f !== which;
}
document.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => gate(b.dataset.go)));
document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));

async function open(data) {
  me = data;
  charges = (await api("GET", "charges")).charges;
  $("gate").hidden = true;
  $("app").hidden = false;
  show(view);
}
onSubmit($("login"), async (d) => { $("loginOk").textContent = ""; await open(await api("POST", "auth/login", d)); $("login").reset(); });
onSubmit($("signup"), async (d) => { await open(await api("POST", "auth/signup", d)); $("signup").reset(); });
onSubmit($("reset"), async (d) => {
  await open(await api("POST", "auth/reset", { token: resetToken, password: d.password }));
  resetToken = "";
  $("reset").reset();
});

async function run(fn) {
  $("appErr").textContent = "";
  try { return await fn(); } catch (e) {
    if (e.status === 401) return gate("login");
    $("appErr").textContent = e.message;
  }
}
const rows = (l) => l.length
  ? `<div class="scroll"><table class="st"><thead><tr><th>Cobrança</th><th>Situação</th><th>Criada em</th><th class="r">Valor</th><th></th></tr></thead><tbody>${l.map((c) => `<tr><td>${esc(c.description || c.customer || "Sem descrição")}<br><span class="hint">${esc([c.customer, c.reference].filter(Boolean).join(", "))}</span></td><td>${tag(c.status)}</td><td class="hint">${when(c.created_at)}</td><td class="r"><strong>${brl(c.value)}</strong></td><td class="r"><button class="small" data-see="${esc(c.id)}">Abrir</button></td></tr>`).join("")}</tbody></table></div>`
  : `<p class="empty">Nenhuma cobrança por aqui ainda.</p>`;

const VIEWS = {
  inicio() {
    const s = me.merchant.stats, wait = charges.filter((c) => c.status === "ACTIVE");
    const day = (d) => new Date(d).toLocaleDateString("pt-BR");
    const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
    const sums = days.map((d) => charges.filter((c) => c.paid_at && day(c.paid_at) === day(d)).reduce((a, c) => a + c.value, 0));
    const max = Math.max(...sums, 1);
    return `<div class="kpi"><div class="card"><p>Recebido, já sem a taxa</p><p class="num">${brl(s.value - s.fee)}</p></div><div class="card"><p>Cobranças pagas</p><p class="num">${s.count}</p></div><div class="card"><p>Aguardando pagamento</p><p class="num">${brl(wait.reduce((a, c) => a + c.value, 0))}</p></div></div>
    <div class="card"><h2>Pagamentos nos últimos 7 dias</h2><div class="bars">${days.map((d, i) => { const h = sums[i] ? Math.max(4, (sums[i] / max) * 100) : 2; return `<div><span>${sums[i] ? brl(sums[i]).replace("R$", "").trim() : ""}</span><svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true"><rect class="${sums[i] ? "" : "zero"}" y="${100 - h}" width="10" height="${h}"/></svg><span>${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</span></div>`; }).join("")}</div></div>
    <div class="card"><h2>Cobranças recentes</h2>${rows(charges.slice(0, 5))}</div>`;
  },
  cobrancas() {
    const l = charges.filter((c) => (!st || c.status === st) && (!q || [c.description, c.customer, c.reference, c.id].join(" ").toLowerCase().includes(q.toLowerCase())));
    return `<div class="card"><div class="filt"><label>Buscar<input id="q" value="${esc(q)}" placeholder="Descrição, cliente ou referência"></label><label>Situação<select id="st"><option value="">Todas</option>${["ACTIVE", "COMPLETED", "EXPIRED"].map((s) => `<option value="${s}" ${s === st ? "selected" : ""}>${STATUS[s]}</option>`).join("")}</select></label></div><div id="rows">${rows(l)}</div><p class="hint">São mostradas as 200 cobranças mais recentes.</p></div>`;
  },
  integracao() {
    const h = me.merchant.hook;
    return `<div class="grid2"><div class="card"><h2>Chaves de API</h2><p class="hint">Use só no seu servidor. <a href="/docs">Ver documentação</a></p><div id="newKey"></div>${me.keys.map((k) => `<div class="row"><span class="stack2"><strong>${esc(k.name)}</strong><code>${esc(k.prefix)}...</code><span class="hint">Criada em ${when(k.createdAt)}</span></span><button class="small danger" data-revoke="${esc(k.id)}">Revogar</button></div>`).join("") || '<p class="empty">Nenhuma chave criada.</p>'}<form id="fKey"><label>Nome da chave<input name="name" minlength="2" maxlength="40" placeholder="Minha loja" required></label><p class="err" role="alert"></p><button type="submit" class="main">Criar chave</button></form></div>
    <div class="card"><h2>Webhook</h2><p class="hint">Avisamos este endereço quando uma cobrança for paga. Salvar de novo gera um segredo novo.</p><div id="newHook"></div><form id="fHook"><br><label>Endereço https<input name="url" type="url" value="${esc(h?.url)}" placeholder="https://sualoja.com.br/avisos" required></label><p class="err" role="alert"></p><div class="acts"><button type="submit" class="main">Salvar endereço</button>${h ? '<button type="button" class="danger" id="offHook">Remover</button>' : ""}</div></form></div></div>
    <div class="card"><h2>Avisos enviados</h2><div id="ev"></div></div>`;
  },
  conta() {
    const m = me.merchant;
    return `<div class="grid2"><div class="card"><h2>Empresa</h2><div class="row"><span>Nome</span><strong>${esc(m.name)}</strong></div><div class="row"><span>CNPJ</span><strong>${esc(m.cnpj)}</strong></div><div class="row"><span>E-mail</span><strong>${esc(me.email)}</strong></div><div class="row"><span>Situação</span>${tag(m.status)}</div><div class="row"><span>Sua taxa por cobrança</span><strong>${(m.fee.bps / 100).toLocaleString("pt-BR")}%${m.fee.fixed ? " + " + brl(m.fee.fixed) : ""}</strong></div></div>
    <div class="card"><h2>Trocar senha</h2><form id="fPass"><label>Senha atual<input name="current" type="password" autocomplete="current-password" required></label><label>Senha nova <span class="hint">(12 caracteres ou mais)</span><input name="password" type="password" autocomplete="new-password" minlength="12" required></label><p class="ok" id="passOk" role="status"></p><p class="err" role="alert"></p><button type="submit" class="main">Trocar senha</button></form></div></div>`;
  },
};
function drawEvents() {
  if ($("ev")) $("ev").innerHTML = events.length ? events.map((e) => `<div class="row"><span class="stack2"><span>${when(e.at)}</span><code>${esc(e.url)}</code></span><span class="acts"><span class="tag ${e.ok}">${e.ok ? "Entregue" : "Falhou"} ${esc(e.status || e.error)}</span><button class="small" data-resend="${esc(e.charge)}">Reenviar</button></span></div>`).join("") : '<p class="empty">Nenhum aviso enviado ainda.</p>';
}
function show(v) {
  view = v;
  $("title").textContent = TITLES[v];
  $("pend").hidden = me.merchant.status === "active";
  $("new").disabled = me.merchant.status !== "active";
  document.querySelectorAll("#menu button").forEach((b) => (b.dataset.v === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  $("view").innerHTML = VIEWS[v]();
  if (v === "cobrancas") {
    const redo = () => { q = $("q").value; st = $("st").value; const t = document.createElement("template"); t.innerHTML = VIEWS.cobrancas(); $("rows").replaceWith(t.content.querySelector("#rows")); };
    $("q").oninput = redo;
    $("st").onchange = redo;
  }
  if (v === "integracao") {
    drawEvents();
    run(async () => { events = (await api("GET", "hook/events")).events; drawEvents(); });
    onSubmit($("fKey"), async (d) => { const r = await api("POST", "keys", d); me = await api("GET", "me"); show(v); secret("newKey", "Copie a chave agora. Ela não aparece de novo.", r.secret); });
    onSubmit($("fHook"), async (d) => { const r = await api("PUT", "hook", d); me = await api("GET", "me"); show(v); secret("newHook", "Segredo para conferir a assinatura. Não aparece de novo.", r.secret); });
    if ($("offHook")) $("offHook").onclick = () => run(async () => { await api("PUT", "hook", {}); me = await api("GET", "me"); show(v); });
  }
  if (v === "conta") onSubmit($("fPass"), async (d) => { $("passOk").textContent = ""; await api("POST", "me/password", d); $("fPass").reset(); $("passOk").textContent = "Senha trocada. Os outros aparelhos foram desconectados."; });
}
function secret(id, label, value) {
  $(id).innerHTML = `<p class="ok">${esc(label)}</p><div class="secret">${esc(value)}</div><button class="small">Copiar</button>`;
  $(id).querySelector("button").onclick = (e) => copy(value, e.target);
}
function see(c) {
  $("see").innerHTML = `<h2>${brl(c.value)} ${tag(c.status)}</h2>${c.status === "ACTIVE" ? '<div class="qr" role="img" aria-label="QR Code Pix"></div><br>' : ""}
  ${[["Descrição", c.description], ["Cliente", c.customer], ["Referência", c.reference], ["Criada em", when(c.created_at)], ["Paga em", when(c.paid_at)], ["Taxa", brl(c.fee)], ["Você recebe", brl(c.net)]].filter((r) => r[1]).map((r) => `<div class="row"><span>${r[0]}</span><strong>${esc(r[1])}</strong></div>`).join("")}
  <p class="err" role="alert"></p><br><div class="acts">${c.status === "ACTIVE" ? '<button class="main" id="cLink">Copiar link de pagamento</button><button id="cPix">Copiar código Pix</button><button id="cSync">Atualizar</button>' : ""}<button id="cX">Fechar</button></div>`;
  if (c.status === "ACTIVE") {
    qr($("see").querySelector(".qr"), c.br_code);
    $("cLink").onclick = (e) => copy(c.checkout_url, e.target);
    $("cPix").onclick = (e) => copy(c.br_code, e.target);
    $("cSync").onclick = () => check(c.id);
  }
  $("cX").onclick = () => $("dSee").close();
  $("dSee").dataset.id = c.id;
  if (!$("dSee").open) $("dSee").showModal();
}
async function check(id, quiet) {
  try {
    const n = await api("POST", `charges/${id}/sync`), i = charges.findIndex((c) => c.id === id), old = charges[i].status;
    charges[i] = n;
    if (n.status !== old) { me = await api("GET", "me"); show(view); }
    if ($("dSee").open && $("dSee").dataset.id === id && (n.status !== old || !quiet)) see(n);
  } catch (e) { if (!quiet) $("see").querySelector(".err").textContent = e.message; }
}
setInterval(() => {
  const id = $("dSee").open && $("dSee").dataset.id;
  if (id && !document.hidden && charges.find((c) => c.id === id)?.status === "ACTIVE") check(id, true);
}, 5000);

$("menu").onclick = (e) => { if (e.target.dataset.v) run(async () => { show(e.target.dataset.v); me = await api("GET", "me"); charges = (await api("GET", "charges")).charges; if (view !== "integracao" && view !== "conta") show(view); }); };
$("view").onclick = (e) => {
  const d = e.target.dataset;
  if (d.see) see(charges.find((c) => c.id === d.see));
  if (d.resend) run(async () => { e.target.disabled = true; await api("POST", "hook/resend/" + d.resend); events = (await api("GET", "hook/events")).events; drawEvents(); });
  if (d.revoke) {
    if (!d.sure) { d.sure = "1"; e.target.textContent = "Confirmar"; return; }
    run(async () => { await api("DELETE", "keys/" + d.revoke); me = await api("GET", "me"); show("integracao"); });
  }
};
$("new").onclick = () => { $("fNew").reset(); $("dNew").showModal(); };
onSubmit($("fNew"), async (d) => {
  const c = await api("POST", "charges", { ...d, value: toCents(d.value) });
  charges.unshift(c);
  $("dNew").close();
  show(view);
  see(c);
});
$("out").onclick = () => run(async () => { await api("POST", "auth/logout"); location.href = "/painel"; });

(async () => {
  const h = location.hash;
  if (h.startsWith("#reset-")) { resetToken = h.slice(7); history.replaceState(null, "", "/painel"); gate("reset");
    try { $("reset").elements.email.value = (await api("POST", "auth/reset/check", { token: resetToken })).email; }
    catch (e) { gate("login"); $("login").querySelector(".err").textContent = e.message; }
    return;
  }
  try { await open(await api("GET", "me")); } catch { gate(h === "#criar" ? "signup" : "login"); }
})();
