let me, advs = [], accepting, history_ = [], sending, charges = [], events = [], view = "inicio", q = "", st = "", resetToken = "";
const TITLES = { inicio: "Início", pix: "Pix e extrato", antecipar: "Antecipar recebíveis", cobrancas: "Cobranças", integracao: "Integração", conta: "Conta" };

function gate(which) {
  $("app").hidden = true;
  $("gate").hidden = false;
  for (const f of ["login", "signup", "reset"]) $(f).hidden = f !== which;
}
document.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => gate(b.dataset.go)));
document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));

async function refresh() {
  const [c, h, a] = await Promise.all([api("GET", "charges"), api("GET", "account/history"), api("GET", "advances")]);
  advs = a.items;
  charges = c.charges;
  history_ = h.items;
}
async function open(data) {
  me = data;
  await refresh();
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

// Curva suave dos últimos dias, com os pontos por cima.
function chart(days, sums, max) {
  const X = (i) => ((i + .5) / 7) * 700, Y = (v) => 190 - (v / max) * 140, pts = sums.map((v, i) => [X(i), Y(v)]);
  let d = `M0 ${pts[0][1]}L${pts[0]}`;
  for (let i = 1; i < 7; i++) { const m = (pts[i - 1][0] + pts[i][0]) / 2; d += `C${m} ${pts[i - 1][1]} ${m} ${pts[i][1]} ${pts[i]}`; }
  d += `L700 ${pts[6][1]}`;
  setTimeout(() => document.querySelectorAll(".dots [data-y]").forEach((e) => (e.style.top = e.dataset.y + "%")));
  return `<div class="chart"><svg viewBox="0 0 700 200" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#5effb1" stop-opacity=".42"/><stop offset="1" stop-color="#5effb1" stop-opacity="0"/></linearGradient></defs>${[50, 97, 143, 190].map((y) => `<path class="gd" d="M0 ${y}H700"/>`).join("")}<path d="${d}V200H0z" fill="url(#cg)"/><path class="ln" pathLength="1" d="${d}"/></svg><div class="dots">${sums.map((v) => `<span>${v ? `<b data-y="${Y(v) / 2}"></b><em data-y="${Y(v) / 2}">${brl(v)}</em>` : ""}</span>`).join("")}</div><div class="days">${days.map((x) => `<span>${x.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</span>`).join("")}</div></div>`;
}
const VIEWS = {
  inicio() {
    const s = me.merchant.stats, wait = charges.filter((c) => c.status === "ACTIVE");
    const day = (d) => new Date(d).toLocaleDateString("pt-BR");
    const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
    const sums = days.map((d) => charges.filter((c) => c.paid_at && day(c.paid_at) === day(d)).reduce((a, c) => a + c.value, 0));
    const max = Math.max(...sums, 1);
    return `<div class="kpi"><div class="card"><p>Saldo disponível</p><p class="num" data-n="${me.account.balance}" data-k="bal" data-money>${brl(me.account.balance)}</p><br><div class="acts"><button class="bright small" data-act="send">Enviar Pix</button><button class="ghost small" data-act="new">Receber</button></div></div><div class="card"><p>Cobranças pagas</p><p class="num" data-n="${s.count}" data-k="cnt">${s.count}</p></div><div class="card"><p>Aguardando pagamento</p><p class="num">${brl(wait.reduce((a, c) => a + c.value, 0))}</p></div></div>
    <div class="card"><h2>Pagamentos nos últimos 7 dias</h2>${chart(days, sums, max)}</div>
    <div class="card"><h2>Cobranças recentes</h2>${rows(charges.slice(0, 5))}</div>`;
  },
  pix() {
    const a = me.account, ins = charges.filter((c) => c.status === "COMPLETED").map((c) => ({ charge: c.id, dir: "in", value: c.net, name: c.customer || "Cobrança recebida", note: c.description, status: "COMPLETED", at: Date.parse(c.paid_at) }));
    const all = [...ins, ...history_].sort((x, y) => y.at - x.at);
    return `<div class="kpi two"><div class="card"><p>Saldo disponível</p><p class="num" data-n="${a.balance}" data-k="bal" data-money>${brl(a.balance)}</p><br><div class="acts"><button class="bright small" data-act="send">Enviar Pix</button><button class="ghost small" data-act="new">Receber</button></div></div><div class="card"><p>Limite de envio disponível hoje</p><p class="num" data-n="${a.limit - a.used}" data-k="lim" data-money>${brl(a.limit - a.used)}</p><br><button class="small" data-act="pin">${a.pin ? "Trocar PIN" : "Criar PIN"}</button></div></div>
    <div class="card"><h2>Extrato</h2>${all.map((t) => `<button class="line" data-${t.charge ? `see="${esc(t.charge)}"` : `tx="${esc(t.id)}"`}><span class="way">${icon(t.dir === "in" ? "entra" : "sai")}<span class="stack2"><strong>${esc(t.dir === "in" ? "Recebido de " + t.name : "Enviado para " + (t.name || t.key))}</strong><span class="hint">${when(t.at)}${t.note ? ", " + esc(t.note) : ""}</span></span></span><span class="amt ${t.status === "FAILED" ? "void" : t.dir === "in" ? "plus" : ""}">${t.dir === "in" ? "+" : "-"} ${brl(t.value)}${t.status === "COMPLETED" ? "" : `<br><span class="tag">${t.status === "FAILED" ? "Devolvido" : "Processando"}</span>`}</span></button>`).join("") || '<p class="empty">Nenhuma movimentação ainda. Gere uma cobrança para receber.</p>'}</div>`;
  },
  antecipar() {
    const open = advs.filter((a) => ["requested", "offered", "accepted"].includes(a.status)), done = advs.filter((a) => ["paid", "settled"].includes(a.status));
    return `<div class="kpi"><div class="card"><p>Já antecipado</p><p class="num" data-n="${done.reduce((s, a) => s + a.net, 0)}" data-k="adv" data-money>${brl(done.reduce((s, a) => s + a.net, 0))}</p><br><div class="acts"><button class="bright small" data-act="adv">Pedir antecipação</button></div></div><div class="card"><p>Pedidos em andamento</p><p class="num">${open.length}</p></div><div class="card"><p>Propostas para responder</p><p class="num">${advs.filter((a) => a.status === "offered").length}</p></div></div>
    <div class="card"><h2>Seus pedidos</h2>${advs.map((a) => `<div class="adv"><div class="stack2"><strong>${esc(a.payer)}</strong><span class="hint">${esc(a.doc)}, vence em ${day(a.due)}</span></div><div class="stack2"><span class="hint">Valor a receber</span><strong>${brl(a.value)}</strong></div>${a.net ? `<div class="stack2"><span class="hint">Você recebe agora</span><strong class="plus">${brl(a.net)}</strong><span class="hint">Juros de ${brl(a.off)}: ${pct(a.bps)} ao mês por ${a.days} ${a.days === 1 ? "dia" : "dias"}</span></div>` : "<div></div>"}<div class="stack2 end">${tag(a.status)}${a.status === "offered" ? `<span class="hint">Válida até ${when(a.until)}</span>` : ""}${a.reason ? `<span class="hint">${esc(a.reason)}</span>` : ""}<span class="acts">${a.status === "offered" ? `<button class="small main" data-yes="${esc(a.id)}">Aceitar</button>` : ""}${["requested", "offered"].includes(a.status) ? `<button class="small" data-no="${esc(a.id)}">${a.status === "offered" ? "Não aceitar" : "Cancelar"}</button>` : ""}</span></div></div>`).join("") || '<p class="empty">Nenhum pedido ainda. Informe uma venda a prazo para receber uma proposta.</p>'}</div>
    <p class="hint"><br>Cada pedido passa por análise. O valor entra no saldo depois que você aceita a proposta e o administrador libera.</p>`;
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
  document.querySelectorAll("#new,[data-act]").forEach((b) => (b.disabled = me.merchant.status !== "active"));
  document.querySelectorAll("#menu button").forEach((b) => (b.dataset.v === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  $("view").innerHTML = VIEWS[v]();
  countUp($("view"));
  document.querySelectorAll("[data-act]").forEach((b) => (b.disabled = me.merchant.status !== "active"));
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

$("menu").onclick = (e) => { if (e.target.dataset.v) run(async () => { show(e.target.dataset.v); me = await api("GET", "me"); await refresh(); if (view !== "integracao" && view !== "conta") show(view); }); };
$("view").onclick = (e) => {
  const d = (e.target.closest("[data-see],[data-tx]") || e.target).dataset;
  if (d.act === "new") $("new").click();
  if (d.act === "adv") { $("fAdv").reset(); const t = new Date(); t.setDate(t.getDate() + 1); $("fAdv").elements.due.min = t.toLocaleDateString("en-CA"); $("dAdv").showModal(); }
  if (d.yes) {
    if (!me.account.pin) return pinBox();
    accepting = advs.find((a) => a.id === d.yes);
    $("fAcc").reset();
    $("accInfo").innerHTML = `<p class="num big">${brl(accepting.net)}</p>${[["Recebível", brl(accepting.value)], ["Juros", brl(accepting.off)], ["Taxa", pct(accepting.bps) + " ao mês"], ["Prazo", accepting.days + " dias"], ["Pagador", accepting.payer]].map((r) => `<div class="row"><span>${r[0]}</span><strong class="wrap">${esc(r[1])}</strong></div>`).join("")}<br>`;
    $("dAcc").showModal();
  }
  if (d.no) {
    if (!d.sure) { d.sure = "1"; e.target.textContent = "Confirmar"; return; }
    run(async () => { await api("POST", `advances/${d.no}/cancel`, {}); await refresh(); show("antecipar"); });
  }
  if (d.act === "pin") pinBox();
  if (d.act === "send") sendBox();
  if (d.tx) receipt(history_.find((t) => t.id === d.tx));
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
function pinBox() {
  $("fPin").reset();
  $("fPin").elements.email.value = me.email;
  $("dPin").showModal();
}
onSubmit($("fPin"), async (d) => { await api("POST", "account/pin", { pin: d.pin, password: d.password }); $("dPin").close(); me = await api("GET", "me"); show(view); });
function sendBox() {
  if (!me.account.pin) return pinBox();
  $("fSend").reset();
  sending = null;
  $("sOne").hidden = false;
  $("sTwo").hidden = true;
  $("sGo").textContent = "Continuar";
  $("fSend").querySelector(".err").textContent = "";
  $("dSend").showModal();
}
onSubmit($("fSend"), async (d) => {
  if (!sending) {
    const value = toCents(d.value);
    if (value > me.account.balance) throw Error("Saldo insuficiente.");
    const p = await api("POST", "account/preview", { type: d.type, key: d.key });
    // O mesmo identificador vale para novas tentativas, para não enviar duas vezes.
    sending = { id: crypto.randomUUID(), type: d.type, key: p.key, value, note: d.note };
    $("sInfo").innerHTML = `<p class="num big">${brl(value)}</p><div class="row"><span>Para</span><strong>${esc(p.name || "Conta de outra instituição")}</strong></div><div class="row"><span>Chave</span><strong>${esc(p.key)}</strong></div>${p.inside ? "" : '<p class="warn">Confira a chave: o nome do dono não é mostrado neste ambiente de testes.</p>'}<br>`;
    $("sOne").hidden = true;
    $("sTwo").hidden = false;
    $("sGo").textContent = "Enviar Pix";
    $("fSend").elements.pin.focus();
    return;
  }
  const t = await api("POST", "account/send", { ...sending, pin: d.pin });
  $("dSend").close();
  $("fSend").reset();
  me = await api("GET", "me");
  await refresh();
  show(view);
  receipt(t);
});
onSubmit($("fAdv"), async (d) => { await api("POST", "advances", { ...d, value: toCents(d.value) }); $("dAdv").close(); await refresh(); show("antecipar"); });
onSubmit($("fAcc"), async (d) => { await api("POST", `advances/${accepting.id}/accept`, { pin: d.pin }); $("dAcc").close(); await refresh(); show("antecipar"); });
function receipt(t) {
  const head = { COMPLETED: t.dir === "in" ? "Pix recebido" : "Pix enviado", PROCESSING: "Pix em processamento", FAILED: "Pix não concluído" }[t.status];
  $("see").innerHTML = `${t.status === "COMPLETED" ? `<div class="ico">${CHECK}</div>` : ""}<h2>${head}</h2><p class="num big">${brl(t.value)}</p>${t.reason ? `<p class="warn">${esc(t.reason)} O valor voltou para o seu saldo.</p>` : ""}
  ${[[t.dir === "in" ? "De" : "Para", t.name || "Conta de outra instituição"], ["Chave", t.key], ["Data", when(t.at)], ["Mensagem", t.note], ["Identificador", t.id]].filter((r) => r[1]).map((r) => `<div class="row"><span>${r[0]}</span><strong class="wrap">${esc(r[1])}</strong></div>`).join("")}
  <p class="hint"><br>Comprovante de teste, sem valor financeiro.</p><p class="err" role="alert"></p><div class="acts end">${t.status === "PROCESSING" ? '<button class="main" id="tSync">Atualizar</button>' : ""}<button id="cX">Fechar</button></div>`;
  $("cX").onclick = () => $("dSee").close();
  $("dSee").dataset.id = "";
  if ($("tSync")) $("tSync").onclick = async () => {
    try { const n = await api("POST", `account/history/${t.id}/sync`); me = await api("GET", "me"); await refresh(); show(view); receipt(n); } catch (e) { $("see").querySelector(".err").textContent = e.message; }
  };
  if (!$("dSee").open) $("dSee").showModal();
}
$("out").onclick = () => run(async () => { await api("POST", "auth/logout"); location.href = "/painel"; });

// Busca de ações: Ctrl K ou Cmd K.
const CMDS = [["Enviar Pix", () => sendBox(), "pix"], ["Receber com nova cobrança", () => $("new").click(), "cobrancas"], ["Ver extrato", () => show("pix"), "pix"], ["Antecipar recebíveis", () => show("antecipar"), "antecipar"], ["Ver cobranças", () => show("cobrancas"), "cobrancas"], ["Chaves e webhook", () => show("integracao"), "integracao"], ["Trocar PIN", () => pinBox(), "conta"], ["Dados e senha", () => show("conta"), "conta"], ["Abrir documentação", () => (location.href = "/docs"), "integracao"]];
let pick = 0;
const found = () => CMDS.filter((c) => c[0].toLowerCase().includes($("cmdQ").value.toLowerCase()) && (me.merchant.status === "active" || !/Pix|PIN|Receber/.test(c[0])));
const drawCmd = () => { const l = found(); pick = Math.max(0, Math.min(pick, l.length - 1)); $("cmdL").innerHTML = l.map((c, i) => `<button type="button" data-c="${CMDS.indexOf(c)}" class="${i === pick ? "on" : ""}">${c[0]}</button>`).join("") || '<p class="empty">Nada encontrado.</p>'; };
const openCmd = () => { if ($("app").hidden || document.querySelector("dialog[open]")) return; $("cmdQ").value = ""; pick = 0; drawCmd(); $("dCmd").showModal(); };
const go = (c) => { $("dCmd").close(); c?.[1](); };
$("cmd").onclick = openCmd;
$("cmdQ").oninput = () => { pick = 0; drawCmd(); };
$("cmdL").onclick = (e) => { if (e.target.dataset.c) go(CMDS[e.target.dataset.c]); };
$("cmdQ").onkeydown = (e) => {
  if (e.key === "Enter") { e.preventDefault(); go(found()[pick]); }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); pick += e.key === "ArrowDown" ? 1 : -1; drawCmd(); }
};
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openCmd(); } });

(async () => {
  const h = location.hash;
  if (h.startsWith("#reset-")) { resetToken = h.slice(7); history.replaceState(null, "", "/painel"); gate("reset");
    try { $("reset").elements.email.value = (await api("POST", "auth/reset/check", { token: resetToken })).email; }
    catch (e) { gate("login"); $("login").querySelector(".err").textContent = e.message; }
    return;
  }
  try { await open(await api("GET", "me")); } catch { gate(h === "#criar" ? "signup" : "login"); }
})();
