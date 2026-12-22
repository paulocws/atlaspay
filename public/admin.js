let data, milk = { items: [] }, advs = [], fund, judging, view = "lojistas", editing;
const TITLES = { lojistas: "Lojistas", antecipacoes: "Antecipações", leite: "Fornecedores de leite", auditoria: "Auditoria", config: "Configuração" };
const gate = () => { $("app").hidden = true; $("gate").hidden = false; };
async function load() {
  [data, { items: advs, fund }, milk] = await Promise.all([api("GET", "admin/overview"), api("GET", "admin/advances"), api("GET", "admin/milk")]);
  $("gate").hidden = true;
  $("app").hidden = false;
  show(view);
}
async function run(fn) {
  $("appErr").textContent = $("appOk").textContent = "";
  try { await fn(); } catch (e) { if (e.status === 401) return gate(); $("appErr").textContent = e.message; }
}
const VIEWS = {
  lojistas() {
    const m = data.merchants, sum = (k) => m.reduce((a, x) => a + x.stats[k], 0);
    return `<div class="kpi"><div class="card"><p>Volume pago</p><p class="num" data-n="${sum("value")}" data-k="v" data-money>${brl(sum("value"))}</p></div><div class="card"><p>Suas taxas calculadas</p><p class="num">${brl(sum("fee"))}</p></div><div class="card"><p>Saldo no sandbox da Woovi</p><p class="num">${data.balance == null ? "Indisponível" : brl(data.balance)}</p></div></div>
    <div class="card"><h2>${m.length} ${m.length === 1 ? "lojista" : "lojistas"}, ${m.filter((x) => x.status === "pending").length} em análise</h2>${m.length ? `<div class="scroll"><table class="st"><thead><tr><th>Empresa</th><th>Situação</th><th>Taxa</th><th class="r">Volume pago</th><th></th></tr></thead><tbody>${m.map((x) => `<tr><td><strong>${esc(x.name)}</strong><br><span class="hint">${esc(x.cnpj)}, ${esc(x.email)}</span></td><td>${tag(x.status)}</td><td>${(x.fee.bps / 100).toLocaleString("pt-BR")}%${x.fee.fixed ? " + " + brl(x.fee.fixed) : ""}</td><td class="r">${brl(x.stats.value)}</td><td class="r"><span class="acts">${x.status === "pending" ? `<button class="small main" data-ok="${esc(x.id)}">Aprovar</button>` : ""}<button class="small" data-bal="${esc(x.id)}">Adicionar saldo</button><button class="small" data-edit="${esc(x.id)}">Editar</button></span></td></tr>`).join("")}</tbody></table></div>` : '<p class="empty">Nenhum lojista cadastrado. Crie uma conta em <a href="/painel#criar">/painel</a> e aprove aqui.</p>'}</div>`;
  },
  antecipacoes() {
    const sum = (l, k) => l.reduce((s, a) => s + a[k], 0), out = advs.filter((a) => a.status === "paid"), now = new Date().toLocaleDateString("en-CA");
    return `${fund ? "" : `<p class="warn">Escolha em Configuração a conta de onde sai o dinheiro das antecipações.</p>`}<div class="kpi"><div class="card"><p>Disponível para antecipar${fund ? ", conta " + esc(fund.name) : ""}</p><p class="num">${brl(fund?.balance)}</p></div><div class="card"><p>A receber dos pagadores</p><p class="num">${brl(sum(out, "value"))}</p></div><div class="card"><p>Seus juros</p><p class="num">${brl(sum(advs.filter((a) => ["paid", "settled"].includes(a.status)), "off"))}</p></div></div>
    <div class="card"><h2>Pedidos</h2>${advs.map((a) => `<div class="adv"><div class="stack2"><strong>${esc(a.merchant)}</strong><span class="hint">${esc(a.payer)}, ${esc(a.doc)}</span>${a.note ? `<span class="hint">${esc(a.note)}</span>` : ""}</div><div class="stack2"><strong>${a.kind === "milk" ? liters(a.liters) : brl(a.value)}</strong>${a.kind === "milk" && a.unit ? `<span class="hint">${brl(a.value)}, a ${perLiter(a.unit)}</span>` : ""}<span class="hint">Vence em ${day(a.due)}</span>${a.status === "paid" && a.due < now ? '<span class="err">Vencida</span>' : ""}</div>${a.net ? `<div class="stack2"><span class="hint">Lojista recebe</span><strong class="plus">${brl(a.net)}</strong><span class="hint">${pct(a.bps)}${a.kind === "milk" ? " fixos, sua taxa" : " ao mês, seus juros"}: ${brl(a.off)}</span></div>` : "<div></div>"}<div class="stack2 end">${tag(a.status)}<span class="acts">${["requested", "offered"].includes(a.status) ? `<button class="small ${a.status === "requested" ? "main" : ""}" data-judge="${esc(a.id)}">${a.status === "requested" ? "Analisar" : "Mudar proposta"}</button>` : ""}${a.status === "accepted" ? `<button class="small main" data-do="release" data-id="${esc(a.id)}">Liberar ${brl(a.net)}</button><button class="small danger" data-do="refuse" data-id="${esc(a.id)}">Recusar</button>` : ""}${a.status === "paid" ? `<button class="small" data-do="settle" data-id="${esc(a.id)}">Marcar como quitada</button>` : ""}</span></div></div>`).join("") || '<p class="empty">Nenhum pedido de antecipação ainda.</p>'}</div>`;
  },
  leite() {
    const wait = milk.items.filter((m) => m.link.status === "pending"), on = milk.items.filter((m) => m.link.status === "active"), paid = advs.filter((a) => a.kind === "milk" && a.status === "paid"), months = [...new Set(paid.map((a) => a.month))].sort();
    return `${wait.length ? `<div class="card"><h2>Pedidos de vínculo</h2>${wait.map((m) => `<div class="row"><span class="stack2"><strong>${esc(m.asked)}</strong><span class="hint">${esc(m.name)}, ${esc(m.cnpj)}${m.farm ? ", " + esc(m.farm) : ""}</span><span class="found" data-found="${esc(m.id)}"></span></span><span class="acts"><input class="code" data-code="${esc(m.id)}" placeholder="Código no laticínio" aria-label="Código do fornecedor"><button class="small main" data-link="${esc(m.id)}">${milk.source ? "Conferir" : "Aprovar"}</button><button class="small danger" data-unlink="${esc(m.id)}">Recusar</button></span></div>`).join("")}</div>` : ""}
    ${months.map((mo) => { const l = paid.filter((a) => a.month === mo), sum = l.reduce((s, a) => s + a.value, 0); return `<div class="card"><h2>Descontar em ${day(l[0].due)}: ${brl(sum)}</h2><p class="hint">Leite de ${monthName(mo)} que já foi antecipado. O laticínio desconta estes valores do pagamento e repassa para você.</p>${l.map((a) => `<div class="row"><span>${esc(a.code)}, ${esc(a.merchant)}, ${liters(a.liters)}</span><strong>${brl(a.value)}</strong></div>`).join("")}<br><button data-settle="${mo}">Quitar o mês inteiro</button></div>`; }).join("")}
    <div class="card"><h2>Leite de ${monthName(milk.month)}</h2>${on.map((m) => `<div class="row"><span class="stack2"><strong>${esc(m.name)}</strong><span class="hint">Código ${esc(m.link.code)}${m.sync ? `, ${m.stale ? "sem resposta do Atlas Milk agora" : "atualizado em " + when(m.updated)}` : ", litros lançados à mão"}</span>${m.over ? `<span class="err">Já antecipou ${liters(m.over)} a mais do que está lançado. Confira as coletas.</span>` : ""}</span><span class="r">${liters(m.total)}<br><span class="hint">Livre: ${liters(m.free)}</span></span><button class="small danger" data-unlink="${esc(m.id)}">Desvincular</button></div>`).join("") || '<p class="empty">Nenhum fornecedor vinculado ainda.</p>'}</div>
    <div class="card"><h2>Lançar litros à mão</h2><p class="hint">${milk.source ? "Os fornecedores sincronizados não precisam disto. " : ""}Cole uma linha por entrega: código; data; litros. Colar de novo o mesmo dia substitui o valor anterior.</p><form id="fMilk"><br><textarea name="text" rows="7" placeholder="1024; 01/12/2026; 350" aria-label="Entregas de leite"></textarea><p class="err" role="alert"></p><p class="ok" id="milkOk" role="status"></p><button type="submit" class="main">Importar</button></form></div>`;
  },
  auditoria: () => `<div class="card"><h2>Últimos 60 registros</h2>${data.audit.map((a) => `<div class="row"><span class="stack2"><strong>${esc(a.action)}</strong><span class="hint">${esc(a.detail)}</span></span><span class="hint">${esc(a.who)}, ${when(a.at)}</span></div>`).join("") || '<p class="empty">Sem registros.</p>'}</div>`,
  config: () => `${data.merchants.some((m) => m.waitlist.length) ? `<div class="card"><h2>O que seus lojistas estão pedindo</h2>${Object.entries(data.merchants.flatMap((m) => m.waitlist).reduce((a, k) => ({ ...a, [k]: (a[k] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<div class="row"><span>${esc(k.replace("-", " "))}</span><strong>${n}</strong></div>`).join("")}</div>` : ""}<div class="card"><h2>Conta que paga as antecipações</h2><p>O valor liberado sai do saldo desta conta e entra na do lojista. Use a sua própria conta. Os juros são a diferença entre o que você libera e o que o pagador te paga no vencimento.</p><br><label>Conta<select id="fund"><option value="">Escolha</option>${data.merchants.filter((m) => m.status === "active").map((m) => `<option value="${esc(m.id)}" ${m.id === fund?.id ? "selected" : ""}>${esc(m.name)}, ${esc(m.email)}</option>`).join("")}</select></label><button class="main" id="fundGo">Salvar conta</button><p class="ok" id="fundOk" role="status"></p></div><div class="card"><h2>Ligação com o Atlas Milk</h2><p>Busca o fornecedor pelo código e traz os litros das coletas sozinho. Só leitura: nada é alterado no Atlas Milk.</p><br><label>Endereço do banco do Atlas Milk<input id="src" type="url" autocomplete="off" placeholder="https://" value="${esc(milk.source || "")}"></label><button class="main" id="srcGo">Salvar ligação</button><p class="ok" id="srcOk" role="status"></p></div><div class="card"><h2>Aviso automático de pagamento</h2><p>Cadastra este site na Woovi para receber o aviso assim que um Pix cair. Sem isso, a baixa acontece quando alguém abre a cobrança ou a página de pagamento.</p><br><button class="main" id="hook">Ativar aviso da Woovi</button><p class="ok" id="hookOk" role="status"></p></div>
  <div class="card"><h2>Antes de usar dinheiro real</h2><p>Neste teste, todas as cobranças caem na sua conta do sandbox, e a taxa é só calculada. Em produção, cada lojista precisa ter conta própria na Woovi (BaaS), com a taxa separada pelo Split Partner. O sistema está travado no sandbox até essa etapa.</p></div>`,
};
// Mostra o cadastro encontrado antes de aprovar. Sem código digitado, procura pelo CPF da conta.
async function find(id, code = "") {
  const box = document.querySelector(`[data-found="${id}"]`), input = document.querySelector(`[data-code="${id}"]`), btn = document.querySelector(`[data-link="${id}"]`);
  if (!box) return;
  box.textContent = "Procurando no Atlas Milk…";
  try {
    const { items } = await api("GET", `admin/milk/find/${id}?code=${encodeURIComponent(code)}`);
    if (!box.isConnected || (!code && input.value)) return;
    if (items.length !== 1) { box.textContent = items.length ? `Este CPF tem ${items.length} cadastros: ${items.map((f) => f.code + ", " + f.name).join("; ")}. Digite o código certo.` : "Nenhum cadastro com o CPF desta conta. Digite o código."; return; }
    const f = items[0];
    input.value = f.code;
    box.innerHTML = `Atlas Milk: <strong>${esc(f.code)}, ${esc(f.name)}</strong>${f.farm ? ", " + esc(f.farm) : ""}. ${!f.active ? '<span class="err">Cadastro inativo.</span>' : f.sameDoc ? '<span class="ok">CPF confere.</span>' : '<span class="err">O CPF da conta é diferente do cadastro. Confirme com ele antes de aprovar.</span>'}`;
    btn.dataset.found = f.code;
    btn.textContent = "Aprovar";
  } catch (e) { box.textContent = e.message; }
}
document.addEventListener("input", (e) => {
  const id = e.target.dataset?.code, btn = id && document.querySelector(`[data-link="${id}"]`);
  if (btn && milk.source) { delete btn.dataset.found; btn.textContent = "Conferir"; document.querySelector(`[data-found="${id}"]`).textContent = ""; }
});
function show(v) {
  view = v;
  $("title").textContent = TITLES[v];
  document.querySelectorAll("#menu button").forEach((b) => (b.dataset.v === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  $("view").innerHTML = VIEWS[v]();
  countUp($("view"));
  if (v === "leite") onSubmit($("fMilk"), async (d) => { $("milkOk").textContent = ""; const r = await api("POST", "admin/milk/import", d); await load(); $("milkOk").textContent = `${r.lines} linhas gravadas, de ${r.suppliers} ${r.suppliers === 1 ? "fornecedor" : "fornecedores"}.`; });
  if ($("srcGo")) $("srcGo").onclick = () => run(async () => { const url = $("src").value.trim(); await api("PUT", "admin/milk/source", { url }); await load(); $("srcOk").textContent = url ? "Ligação salva." : "Ligação desligada."; });
  if (v === "leite" && milk.source) milk.items.filter((m) => m.link.status === "pending").forEach((m) => find(m.id));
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
  if (d.link) {
    const code = document.querySelector(`[data-code="${d.link}"]`).value.trim();
    if (milk.source && !d.found) return void (code ? find(d.link, code) : run(async () => { throw Error("Digite o código do fornecedor."); }));
    run(async () => { await api("POST", "admin/milk/link/" + d.link, { ok: true, code: d.found || code }); await load(); });
  }
  if (d.unlink || d.settle) {
    if (!d.sure) { d.sure = "1"; e.target.textContent = "Confirmar"; return; }
    run(async () => { await (d.unlink ? api("POST", "admin/milk/link/" + d.unlink, { ok: false }) : api("POST", "admin/milk/settle", { month: d.settle })); await load(); });
  }
  if (d.do) {
    if (!d.sure) { d.sure = "1"; e.target.textContent = "Confirmar"; return; }
    run(async () => { e.target.disabled = true; await api("POST", `admin/advances/${d.id}/${d.do}`, {}); await load(); });
  }
  if (d.judge) {
    judging = advs.find((a) => a.id === d.judge);
    $("fOffer").reset();
    $("fOffer").querySelector(".err").textContent = "";
    $("oInfo").innerHTML = [["Lojista", judging.merchant], judging.kind === "milk" ? ["Leite", `${liters(judging.liters)} de ${monthName(judging.month)}, código ${judging.code}`] : ["Recebível", brl(judging.value)], ["Pagador", judging.payer], ["Documento", judging.doc], ["Vencimento", day(judging.due)], ["Observação", judging.note]].filter((r) => r[1]).map((r) => `<div class="row"><span>${r[0]}</span><strong class="wrap">${esc(r[1])}</strong></div>`).join("") + "<br>";
    const isMilk = judging.kind === "milk", f2 = $("fOffer").elements.pct;
    $("oLabel").textContent = isMilk ? "Preço por litro, em reais" : "Taxa ao mês, em porcentagem";
    f2.placeholder = isMilk ? "Ex.: 2,35" : "2,50";
    if (isMilk && judging.unit) f2.value = (judging.unit / 10000).toFixed(4).replace(".", ",");
    if (!isMilk && judging.bps) f2.value = (judging.bps / 100).toFixed(2).replace(".", ",");
    calc();
    $("dOffer").showModal();
    if (isMilk && !judging.unit) { const id = judging.id; api("GET", `admin/milk/price/${judging.mid}/${judging.month}`).then((r) => { if (r.unit && judging.id === id && !f2.value) { f2.value = (r.unit / 10000).toFixed(4).replace(/0{1,2}$/, "").replace(".", ","); calc(); } }, () => {}); }
  }
  if (d.ok) run(async () => { e.target.disabled = true; await api("PATCH", "admin/merchants/" + d.ok, { status: "active" }); await load(); });
  if (d.bal) {
    editing = data.merchants.find((m) => m.id === d.bal);
    $("fBal").reset();
    $("fBal").querySelector(".err").textContent = "";
    $("bName").textContent = editing.name;
    $("dBal").showModal();
  }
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
const unit = () => { const s = $("fOffer").elements.pct.value.trim().replace(",", "."); return /^\d{1,2}(\.\d{1,4})?$/.test(s) ? Math.round(+s * 10000) : 0; };
function calc() {
  let html = '<p class="hint">Digite a taxa para ver quanto o lojista recebe.</p><br>';
  if (judging.kind === "milk") {
    const u = unit();
    if (u) { const v = Math.round((judging.liters * u) / 100), off = Math.round((v * 350) / 10000); html = `<div class="secret">${liters(judging.liters)}<br>Valor do leite: ${brl(v)}<br>Sua taxa fixa de 3,5%: ${brl(off)}<br>Fornecedor recebe: ${brl(v - off)}</div>`; }
    else html = '<p class="hint">Digite o preço por litro. A taxa de 3,5% já entra na conta.</p><br>';
  } else try {
    const bps = toCents($("fOffer").elements.pct.value), days = Math.round((Date.parse(judging.due) - Date.parse(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }))) / 86400000), off = Math.round((judging.value * bps * days) / 300000);
    html = `<div class="secret">${days} dias<br>Seus juros: ${brl(off)}<br>Lojista recebe: ${brl(judging.value - off)}</div>`;
  } catch {}
  $("oCalc").innerHTML = html;
}
$("fOffer").elements.pct.oninput = calc;
document.querySelector("[data-shut]").onclick = () => $("dOffer").close();
onSubmit($("fBal"), async (d) => { await api("POST", `admin/merchants/${editing.id}/credit`, { value: toCents(d.value) }); $("dBal").close(); await load(); $("appOk").textContent = `${brl(toCents(d.value))} de teste adicionados em ${editing.name}.`; });
onSubmit($("fOffer"), async (d) => { await api("POST", `admin/advances/${judging.id}/offer`, judging.kind === "milk" ? { unit: unit() } : { bps: toCents(d.pct) }); $("dOffer").close(); await load(); });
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
