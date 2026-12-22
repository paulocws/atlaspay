const id = location.pathname.split("/").filter(Boolean).pop();
const box = $("box");
let last = "", timer;

function draw(c) {
  if (c.status === last) return;
  last = c.status;
  if (c.status === "COMPLETED") {
    clearInterval(timer);
    box.innerHTML = `<div class="done">${CHECK}<h2>Pagamento confirmado</h2><p class="num">${brl(c.value)}</p><p class="hint">para ${esc(c.merchant)}</p></div>`;
  } else if (c.status === "EXPIRED") {
    clearInterval(timer);
    box.innerHTML = `<h2>Cobrança expirada</h2><p class="hint">Peça um novo link para ${esc(c.merchant)}.</p>`;
  } else {
    box.innerHTML = `<p>Pagar para <strong>${esc(c.merchant)}</strong></p><p class="num">${brl(c.value)}</p><p class="hint">${esc(c.description)}</p><div class="qr" role="img" aria-label="QR Code Pix"></div><button class="main" id="cp">Copiar código Pix</button><p class="hint"><br>Cobrança de teste: não pague pelo app do seu banco. Esta página atualiza sozinha.</p>`;
    qr(box.querySelector(".qr"), c.br_code);
    $("cp").onclick = (e) => copy(c.br_code, e.target);
  }
}
async function load() {
  if (document.hidden && last) return;
  try { draw(await api("GET", "checkout/" + encodeURIComponent(id))); }
  catch (e) {
    if (last) return;
    clearInterval(timer);
    box.innerHTML = `<h2>Não foi possível abrir</h2><p class="hint">${esc(e.message)}</p>`;
  }
}
timer = setInterval(load, 5000);
setTimeout(() => clearInterval(timer), 30 * 60 * 1000);
load();
