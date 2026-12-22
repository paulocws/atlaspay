qr($("heroQr"), "EXEMPLO-NAO-PAGAVEL-ATLAS-PAY");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Movimentações de exemplo no cartão flutuante.
const FEED = [["Pedido 1042", 4590], ["Mensalidade", 12900], ["Pedido 1043", 8750], ["Serviço", 32000], ["Pedido 1044", 2190], ["Assinatura", 5990]];
let turn = 0;
const feed = () => { $("feed").innerHTML = [0, 1, 2].map((i) => FEED[(turn + 2 - i) % FEED.length]).map(([n, v]) => `<div><span>${n}</span><b>+${brl(v)}</b></div>`).join(""); };
feed();

// Terminal que digita um pedido e a resposta.
const TERM = [["$ ", 0], ["curl -X POST /api/v1/charges \\\n    -d '{\"value\": 4590}'\n\n", 1], ["201 criada\n", 0, "b"], ["{\n  \"status\": \"ACTIVE\",\n  \"br_code\": \"000201...\",\n  \"checkout_url\": \"/pagar/6e2f...\"\n}\n\n", 0], ["webhook charge.paid", 0, "b"]];
const term = $("term"), all = TERM.map(([t, , b]) => (b ? `<b>${esc(t)}</b>` : esc(t))).join("");
term.innerHTML = all;
if (!calm) {
  setInterval(() => { if (!document.hidden) { turn++; feed(); } }, 2600);
  let part = 0, ch = 0, wait = 0, on = false;
  new IntersectionObserver((e) => (on = e[0].isIntersecting)).observe(term);
  setInterval(() => {
    if (!on || wait-- > 0) return;
    if (part >= TERM.length) { part = ch = 0; }
    const [t, slow] = TERM[part];
    ch = slow ? ch + 1 : t.length;
    term.innerHTML = TERM.slice(0, part).map(([x, , b]) => (b ? `<b>${esc(x)}</b>` : esc(x))).join("") + (TERM[part][2] ? `<b>${esc(t.slice(0, ch))}</b>` : esc(t.slice(0, ch))) + '<span class="cur"></span>';
    if (ch >= t.length) { part++; ch = 0; wait = part >= TERM.length ? 110 : slow ? 14 : 18; }
  }, 32);
}
