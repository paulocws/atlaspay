let data, view = "lojistas", editing;
const TITLES = { lojistas: "Lojistas", auditoria: "Auditoria", config: "Configuração" };
const gate = () => { $("app").hidden = true; $("gate").hidden = false; };
async function load() {
  data = await api("GET", "admin/overview");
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
  auditoria: () => `<div class="card"><h2>Últimos 60 registros</h2>${data.audit.map((a) => `<div class="row"><span class="stack2"><strong>${esc(a.action)}</strong><span class="hint">${esc(a.detail)}</span></span><span class="hint">${esc(a.who)}, ${when(a.at)}</span></div>`).join("") || '<p class="empty">Sem registros.</p>'}</div>`,
  config: () => `<div class="card"><h2>Aviso automático de pagamento</h2><p>Cadastra este site na Woovi para receber o aviso assim que um Pix cair. Sem isso, a baixa acontece quando alguém abre a cobrança ou a página de pagamento.</p><br><button class="main" id="hook">Ativar aviso da Woovi</button><p class="ok" id="hookOk" role="status"></p></div>
  <div class="card"><h2>Antes de usar dinheiro real</h2><p>Neste teste, todas as cobranças caem na sua conta do sandbox, e a taxa é só calculada. Em produção, cada lojista precisa ter conta própria na Woovi (BaaS), com a taxa separada pelo Split Partner. O sistema está travado no sandbox até essa etapa.</p></div>`,
};
function show(v) {
  view = v;
  $("title").textContent = TITLES[v];
  document.querySelectorAll("#menu button").forEach((b) => (b.dataset.v === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  $("view").innerHTML = VIEWS[v]();
  countUp($("view"));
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
