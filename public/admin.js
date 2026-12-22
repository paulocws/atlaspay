let data, advs = [], fund, judging, view = "lojistas", editing;
const TITLES = { lojistas: "Lojistas", antecipacoes: "Antecipações", auditoria: "Auditoria", config: "Configuração" };
const gate = () => { $("app").hidden = true; $("gate").hidden = false; };
async function load() {
  [data, { items: advs, fund }] = await Promise.all([api("GET", "admin/overview"), api("GET", "admin/advances")]);
  $("gate").hidden = true;
  $("app").hidden = false;
  show(view);
}
async function run(fn) {
  $("appErr").textContent = "";
  try { await fn(); } catch (e) { if (e.status === 401) return gate(); $("appErr").textContent = e.message; }
}
const VIEWS = {
  lojistas() {
    const m = data.merchants, sum = (k) => m.reduce((a, x) => a + x.stats[k], 0);
    return `<div class="kpi"><div class="card"><p>Volume pago</p><p class="num" data-n="${sum("value")}" data-k="v" data-money>${brl(sum("value"))}</p></div><div class="card"><p>Suas taxas calculadas</p><p class="num">${brl(sum("fee"))}</p></div><div class="card"><p>Saldo no sandbox da Woovi</p><p class="num">${data.balance == null ? "Indisponível" : brl(data.balance)}</p></div></div>
    <div class="card"><h2>${m.length} ${m.length === 1 ? "lojista" : "lojistas"}, ${m.filter((x) => x.status === "pending").length} em análise</h2>${m.length ? `<div class="scroll"><table class="st"><thead><tr><th>Empresa</th><th>Situação</th><th>Taxa</th><th class="r">Volume pago</th><th></th></tr></thead><tbody>${m.map((x) => `<tr><td><strong>${esc(x.name)}</strong><br><span class="hint">${esc(x.cnpj)}, ${esc(x.email)}</span></td><td>${tag(x.status)}</td><td>${(x.fee.bps / 100).toLocaleString("pt-BR")}%${x.fee.fixed ? " + " + brl(x.fee.fixed) : ""}</td><td class="r">${brl(x.stats.value)}</td><td class="r"><span class="acts">${x.status === "pending" ? `<button class="small main" data-ok="${esc(x.id)}">Aprovar</button>` : ""}<button class="small" data-edit="${esc(x.id)}">Editar</button></span></td></tr>`).join("")}</tbody></table></div>` : '<p class="empty">Nenhum lojista cadastrado. Crie uma conta em <a href="/painel#criar">/painel</a> e aprove aqui.</p>'}</div>`;
  },
  antecipacoes() {
    const sum = (l, k) => l.reduce((s, a) => s + a[k], 0), out = advs.filter((a) => a.status === "paid"), now = new Date().toLocaleDateString("en-CA");
    return `${fund ? "" : `<p class="warn">Escolha em Configuração a conta de onde sai o dinheiro das antecipações.</p>`}<div class="kpi"><div class="card"><p>Disponível para antecipar${fund ? ", conta " + esc(fund.name) : ""}</p><p class="num">${brl(fund?.balance)}</p></div><div class="card"><p>A receber dos pagadores</p><p class="num">${brl(sum(out, "value"))}</p></div><div class="card"><p>Seus juros</p><p class="num">${brl(sum(advs.filter((a) => ["paid", "settled"].includes(a.status)), "off"))}</p></div></div>
    <div class="card"><h2>Pedidos</h2>${advs.map((a) => `<div class="adv"><div class="stack2"><strong>${esc(a.merchant)}</strong><span class="hint">${esc(a.payer)}, ${esc(a.doc)}</span>${a.note ? `<span class="hint">${esc(a.note)}</span>` : ""}</div><div class="stack2"><strong>${brl(a.value)}</strong><span class="hint">Vence em ${day(a.due)}</span>${a.status === "paid" && a.due < now ? '<span class="err">Vencida</span>' : ""}</div>${a.net ? `<div class="stack2"><span class="hint">Lojista recebe</span><strong class="plus">${brl(a.net)}</strong><span class="hint">${pct(a.bps)} ao mês, seus juros: ${brl(a.off)}</span></div>` : "<div></div>"}<div class="stack2 end">${tag(a.status)}<span class="acts">${["requested", "offered"].includes(a.status) ? `<button class="small ${a.status === "requested" ? "main" : ""}" data-judge="${esc(a.id)}">${a.status === "requested" ? "Analisar" : "Mudar proposta"}</button>` : ""}${a.status === "accepted" ? `<button class="small main" data-do="release" data-id="${esc(a.id)}">Liberar ${brl(a.net)}</button><button class="small danger" data-do="refuse" data-id="${esc(a.id)}">Recusar</button>` : ""}${a.status === "paid" ? `<button class="small" data-do="settle" data-id="${esc(a.id)}">Marcar como quitada</button>` : ""}</span></div></div>`).join("") || '<p class="empty">Nenhum pedido de antecipação ainda.</p>'}</div>`;
  },
  auditoria: () => `<div class="card"><h2>Últimos 60 registros</h2>${data.audit.map((a) => `<div class="row"><span class="stack2"><strong>${esc(a.action)}</strong><span class="hint">${esc(a.detail)}</span></span><span class="hint">${esc(a.who)}, ${when(a.at)}</span></div>`).join("") || '<p class="empty">Sem registros.</p>'}</div>`,
  config: () => `<div class="card"><h2>Conta que paga as antecipações</h2><p>O valor liberado sai do saldo desta conta e entra na do lojista. Use a sua própria conta. Os juros são a diferença entre o que você libera e o que o pagador te paga no vencimento.</p><br><label>Conta<select id="fund"><option value="">Escolha</option>${data.merchants.filter((m) => m.status === "active").map((m) => `<option value="${esc(m.id)}" ${m.id === fund?.id ? "selected" : ""}>${esc(m.name)}, ${esc(m.email)}</option>`).join("")}</select></label><button class="main" id="fundGo">Salvar conta</button><p class="ok" id="fundOk" role="status"></p></div><div class="card"><h2>Aviso automático de pagamento</h2><p>Cadastra este site na Woovi para receber o aviso assim que um Pix cair. Sem isso, a baixa acontece quando alguém abre a cobrança ou a página de pagamento.</p><br><button class="main" id="hook">Ativar aviso da Woovi</button><p class="ok" id="hookOk" role="status"></p></div>
  <div class="card"><h2>Antes de usar dinheiro real</h2><p>Neste teste, todas as cobranças caem na sua conta do sandbox, e a taxa é só calculada. Em produção, cada lojista precisa ter conta própria na Woovi (BaaS), com a taxa separada pelo Split Partner. O sistema está travado no sandbox até essa etapa.</p></div>`,
};
function show(v) {
  view = v;
  $("title").textContent = TITLES[v];
  document.querySelectorAll("#menu button").forEach((b) => (b.dataset.v === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  $("view").innerHTML = VIEWS[v]();
  countUp($("view"));
  if ($("fundGo")) $("fundGo").onclick = () => run(async () => { await api("PUT", "admin/fund", { id: $("fund").value }); await load(); $("fundOk").textContent = "Conta salva."; });
  if ($("hook")) $("hook").onclick = (e) => run(async () => {
    e.target.disabled = true;
    try { const r = await api("POST", "admin/webhook"); $("hookOk").textContent = r.created ? "Aviso ativado na Woovi." : "O aviso já estava ativo."; } finally { e.target.disabled = false; }
  });
}
onSubmit($("login"), async (d) => { await api("POST", "auth/admin", d); $("login").reset(); await load(); });
$("menu").onclick = (e) => { if (e.target.dataset.v) show(e.target.dataset.v); };
$("reload").onclick = () => run(load);
$("out").onclick = () => run(async () => { await api("POST", "auth/logout", { role: "admin" }); location.reload(); });
document.querySelector("[data-close]").onclick = () => $("dEdit").close();
$("view").onclick = (e) => {
  const d = e.target.dataset, f = $("fEdit").elements;
  if (d.do) {
    if (!d.sure) { d.sure = "1"; e.target.textContent = "Confirmar"; return; }
    run(async () => { e.target.disabled = true; await api("POST", `admin/advances/${d.id}/${d.do}`, {}); await load(); });
  }
  if (d.judge) {
    judging = advs.find((a) => a.id === d.judge);
    $("fOffer").reset();
    $("fOffer").querySelector(".err").textContent = "";
    $("oInfo").innerHTML = [["Lojista", judging.merchant], ["Recebível", brl(judging.value)], ["Pagador", judging.payer], ["Documento", judging.doc], ["Vencimento", day(judging.due)], ["Observação", judging.note]].filter((r) => r[1]).map((r) => `<div class="row"><span>${r[0]}</span><strong class="wrap">${esc(r[1])}</strong></div>`).join("") + "<br>";
    if (judging.bps) $("fOffer").elements.pct.value = (judging.bps / 100).toFixed(2).replace(".", ",");
    calc();
    $("dOffer").showModal();
  }
  if (d.ok) run(async () => { e.target.disabled = true; await api("PATCH", "admin/merchants/" + d.ok, { status: "active" }); await load(); });
  if (d.edit) {
    editing = data.merchants.find((m) => m.id === d.edit);
    $("eName").textContent = editing.name;
    $("eReset").textContent = "";
    f.status.value = editing.status;
    f.pct.value = (editing.fee.bps / 100).toFixed(2).replace(".", ",");
    f.fixed.value = (editing.fee.fixed / 100).toFixed(2).replace(".", ",");
    $("dEdit").showModal();
  }
};
// Mesma conta feita no servidor, só para mostrar antes de enviar.
function calc() {
  let html = '<p class="hint">Digite a taxa para ver quanto o lojista recebe.</p><br>';
  try {
    const bps = toCents($("fOffer").elements.pct.value), days = Math.round((Date.parse(judging.due) - Date.parse(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }))) / 86400000), off = Math.round((judging.value * bps * days) / 300000);
    html = `<div class="secret">${days} dias<br>Seus juros: ${brl(off)}<br>Lojista recebe: ${brl(judging.value - off)}</div>`;
  } catch {}
  $("oCalc").innerHTML = html;
}
$("fOffer").elements.pct.oninput = calc;
document.querySelector("[data-shut]").onclick = () => $("dOffer").close();
onSubmit($("fOffer"), async (d) => { await api("POST", `admin/advances/${judging.id}/offer`, { bps: toCents(d.pct) }); $("dOffer").close(); await load(); });
$("oNo").onclick = async () => {
  try { await api("POST", `admin/advances/${judging.id}/refuse`, { reason: $("fOffer").elements.reason.value }); $("dOffer").close(); await load(); }
  catch (e) { $("fOffer").querySelector(".err").textContent = e.message; }
};
onSubmit($("fEdit"), async (d) => {
  await api("PATCH", "admin/merchants/" + editing.id, { status: d.status, fee: { bps: toCents(d.pct), fixed: toCents(d.fixed) } });
  $("dEdit").close();
  await load();
});
$("eLink").onclick = async () => {
  try {
    const { url } = await api("POST", `admin/merchants/${editing.id}/reset`);
    $("eReset").innerHTML = `<p class="ok">Vale por 1 hora e um uso. Envie só ao dono da conta.</p><div class="secret">${esc(url)}</div>`;
  } catch (e) { $("fEdit").querySelector(".err").textContent = e.message; }
};
load().catch(gate);
