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

// ---------- História na rolagem ----------
qr($("stepQr"), "EXEMPLO-NAO-PAGAVEL-ATLAS-PAY");
if (!calm) {
  // Títulos: cada palavra sai do desfoque.
  const eyesOn = new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("on"); eyesOn.unobserve(e.target); } }), { threshold: .35 });
  for (const h of document.querySelectorAll("[data-w]")) {
    let n = 0;
    const wrap = (node) => { for (const c of [...node.childNodes]) { if (c.nodeType !== 3) { wrap(c); continue; } const f = document.createDocumentFragment(); for (const part of c.textContent.split(/(\s+)/)) { if (!part.trim()) { f.append(part); continue; } const s = document.createElement("span"); s.className = "w"; s.textContent = part; s.style.transitionDelay = n++ * 85 + "ms"; f.append(s); } c.replaceWith(f); } };
    wrap(h);
    h.classList.add("words");
    if (h.tagName !== "H1") eyesOn.observe(h);
  }
  setTimeout(() => document.documentElement.classList.add("ready"), 6000);

  const road = document.querySelector(".road"), rail = $("rail"), wire = $("wire"), [w0, w1] = wire.children, stops = [...document.querySelectorAll(".stop")], wide = matchMedia("(min-width: 941px)"), clamp = (v) => Math.max(0, Math.min(1, v));
  let len = 0, span = 0, busy = false;
  function lay() {
    road.classList.toggle("live", wide.matches);
    if (!wide.matches) { rail.style.transform = ""; road.style.height = ""; return tick(); }
    span = rail.scrollWidth - innerWidth;
    road.style.height = innerHeight + span * 1.15 + "px";
    const W = rail.scrollWidth, y = 40;
    wire.setAttribute("width", W); wire.setAttribute("height", 80);
    let d = `M0 ${y}`;
    stops.forEach((s, i) => { const x = s.offsetLeft + s.offsetWidth / 2, px = i ? stops[i - 1].offsetLeft + s.offsetWidth / 2 : 0, m = (px + x) / 2; d += `C${m} ${y + (i % 2 ? 46 : -46)} ${m} ${y + (i % 2 ? 46 : -46)} ${x} ${y}`; });
    d += `L${W} ${y}`;
    w0.setAttribute("d", d); w1.setAttribute("d", d);
    len = w0.getTotalLength();
    tick();
  }
  function tick() {
    busy = false;
    if (wide.matches) {
      const r = road.getBoundingClientRect(), p = clamp(-r.top / (r.height - innerHeight)), head = clamp(.07 + p * .9);
      rail.style.transform = `translate3d(${-p * span}px,0,0)`;
      w1.style.strokeDashoffset = 1 - head;
      const pt = w0.getPointAtLength(len * head);
      $("pulse").style.transform = `translate(${pt.x}px,${pt.y}px)`;
      $("prog").style.transform = `scaleX(${p})`;
      stops.forEach((s) => s.classList.toggle("lit2", pt.x > s.offsetLeft + s.offsetWidth * .3));
    }
    const mg = $("mega").parentNode.getBoundingClientRect();
    if (mg.bottom > -200 && mg.top < innerHeight + 200) $("mega").style.transform = `translate3d(${(mg.top - innerHeight) * .75 - 40}px,0,0)`;
    const ps = $("persp").getBoundingClientRect(), k = 1 - clamp((innerHeight - ps.top) / (innerHeight * .85));
    if (wide.matches) $("persp").firstElementChild.style.transform = `rotateX(${k * 42}deg) rotateY(${-k * 14}deg) scale(${1 - k * .12})`;
  }
  const ask = () => { if (!busy) { busy = true; requestAnimationFrame(tick); } };
  addEventListener("scroll", ask, { passive: true });
  addEventListener("resize", lay);
  document.fonts?.ready.then(lay);
  lay();
}
