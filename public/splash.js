// Abertura: milhares de partículas saem da órbita e formam o nome. Um toque ou tecla pula.
{
  const el = document.getElementById("splash"), cv = el?.querySelector("canvas"), pc = el?.querySelector("output"), bar = el?.querySelector(".fill");
  let seen = false;
  try { seen = !!sessionStorage.getItem("atlas-splash"); sessionStorage.setItem("atlas-splash", "1"); } catch {}
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, fast = seen || el?.dataset.fast !== undefined;
  const FORM = fast ? 750 : 1700, HOLD = fast ? 250 : 650, OUT = fast ? 350 : 750, INTRO = fast ? 0 : 1250;
  const ready = () => document.documentElement.classList.add("ready");
  if (el && calm) { el.remove(); ready(); }
  else if (el) {
    const g = cv.getContext("2d"), dpr = Math.min(devicePixelRatio || 1, 2);
    let W, H, P = [], t0 = 0, out = 0, gone = false;
    const leave = () => { if (!out) { out = performance.now(); el.classList.add("bye"); ready(); setTimeout(() => { gone = true; el.remove(); }, OUT); } };
    function build() {
      W = cv.width = innerWidth * dpr; H = cv.height = innerHeight * dpr;
      const small = innerWidth < 640, lines = small ? ["ATLAS", "PAY"] : ["ATLAS PAY"], off = document.createElement("canvas"), o = off.getContext("2d", { willReadFrequently: true });
      off.width = W; off.height = H;
      let size = 200 * dpr;
      o.font = `500 ${size}px Unbounded, sans-serif`;
      size *= Math.min(1, (W * (small ? .82 : .74)) / Math.max(...lines.map((l) => o.measureText(l).width)));
      o.font = `500 ${size}px Unbounded, sans-serif`;
      o.textAlign = "center"; o.textBaseline = "middle"; o.fillStyle = "#fff";
      lines.forEach((l, i) => o.fillText(l, W / 2, H * .53 + (i - (lines.length - 1) / 2) * size * 1.08));
      const d = o.getImageData(0, 0, W, H).data, hits = [], step = Math.max(2, Math.round(size / 58));
      for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) if (d[(y * W + x) * 4 + 3] > 128) hits.push([x, y]);
      const split = small ? null : W / 2 + o.measureText("ATLAS PAY").width / 2 - o.measureText("PAY").width, R = Math.min(W, H) * .44;
      P = hits.map(([x, y]) => {
        const a = Math.random() * 6.283, z = Math.random() * 2 - 1, r = Math.sqrt(1 - z * z);
        return { x, y, a, z, r: r * R * (1 + Math.random() * .5), h: z * R, d: Math.random() * .42 + (x / W) * .12, s: step * (.66 + Math.random() * .4), pay: small ? y > H * .53 : x > split, k: Math.random() };
      });
    }
    function draw(now) {
      if (gone) return;
      requestAnimationFrame(draw);
      const all = now - t0, t = Math.max(0, all - INTRO), p = Math.min(1, t / FORM), born = Math.min(1, t / 260), q = out ? Math.min(1, (now - out) / OUT) : 0;
      g.globalCompositeOperation = "source-over";
      g.clearRect(0, 0, W, H);
      g.globalCompositeOperation = "lighter";
      const spin = t * .0021, cx = W / 2, cy = H * .53;
      for (const o of P) {
        let e = Math.max(0, Math.min(1, (p - o.d) / (1 - .54)));
        e = e < .5 ? 4 * e * e * e : 1 - (-2 * e + 2) ** 3 / 2;
        const ox = cx + Math.cos(o.a + spin) * o.r, oy = cy + o.h * .8 + Math.sin(o.a + spin) * o.r * .26;
        let x = ox + (o.x - ox) * e, y = oy + (o.y - oy) * e;
        if (q) { const f = q * q * (1.2 + o.k * 2.4); x += (x - cx) * f; y += (y - cy) * f * 1.5; }
        const glint = Math.max(0, 1 - Math.abs((o.x / W) - ((t - FORM * .9) / 700)) * 9) * (e > .98 ? 1 : 0);
        const s = o.s * (1 + glint * .9 + q);
        g.globalAlpha = (.28 + .72 * e) * (1 - q) * (INTRO ? born : 1);
        g.fillStyle = glint > .15 ? "#d3ff4d" : o.pay ? "#3dffa4" : e > .9 ? "#d9ffec" : "#5effb1";
        g.fillRect(x - s / 2, y - s / 2, s, s);
      }
      const n = Math.round(Math.min(1, all / (INTRO + FORM)) * 100);
      pc.textContent = n + "%";
      bar.style.transform = `scaleX(${n / 100})`;
      if (t > FORM + HOLD) leave();
    }
    const go = () => { if (t0) return; build(); t0 = performance.now(); el.classList.add(fast ? "quick" : "go"); requestAnimationFrame(draw); };
    const font = document.fonts?.load ? document.fonts.load("500 100px Unbounded", "ATLAS PAY").catch(() => {}) : Promise.resolve();
    Promise.race([font, new Promise((r) => setTimeout(r, 900))]).then(go);
    el.addEventListener("pointerdown", leave);
    addEventListener("keydown", leave, { once: true });
  }
}
