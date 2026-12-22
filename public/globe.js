// Globo de pagamentos em WebGL, escrito sem biblioteca. Pontos formam a esfera; os arcos são trajetos de luz.
document.querySelectorAll("canvas[data-globe]").forEach((cv) => {
  const gl = cv.getContext("webgl", { alpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) return cv.remove();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const VS = `attribute vec3 p;attribute vec2 a;uniform float t,asp,px,sc;uniform vec2 m,off;varying vec4 c;
  void main(){float y=t*.13+m.x,x=.42+m.y;vec3 q=vec3(p.x*cos(y)+p.z*sin(y),p.y,p.z*cos(y)-p.x*sin(y));
  q=vec3(q.x,q.y*cos(x)-q.z*sin(x),q.y*sin(x)+q.z*cos(x));float w=3.4-q.z;
  gl_Position=vec4((q.x*sc*3.4/w)/asp+off.x,q.y*sc*3.4/w+off.y,0.,1.);
  float front=smoothstep(-.5,.75,q.z),r=length(q.xy);
  if(a.y<0.){float tw=.62+.38*sin(t*1.7+a.x*40.);float land=step(.5,a.x);
    gl_PointSize=px*(land>.5?2.7:1.45)*(3.4/w);
    vec3 col=mix(vec3(.07,.55,.34),vec3(.37,1.,.69),land);
    col=mix(col,vec3(.75,1.,.86),smoothstep(.86,1.,r)*.7);
    c=vec4(col,(.07+.93*front)*(land>.5?.95*tw:.34)+smoothstep(.93,1.,r)*.25);}
  else{float h=fract(t*(.13+a.x*.09)+a.x*7.3)*1.7,d=h-a.y;float trail=d>0.?exp(-d*7.):0.,head=exp(-abs(d)*70.);
    float hid=(q.z<0.&&r<1.)?.06:1.;gl_PointSize=px*(1.5+head*6.)*(3.4/w);
    c=vec4(mix(vec3(.12,.9,.54),vec3(.9,1.,.45),clamp(head+trail*.4,0.,1.)),(.09+trail*.8+head)*hid);}}`;
  const FS = `precision mediump float;varying vec4 c;void main(){float d=length(gl_PointCoord-.5);float s=smoothstep(.5,.08,d);gl_FragColor=vec4(c.rgb*c.a*s,c.a*s);}`;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return cv.remove();
  gl.useProgram(prog);

  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const data = [], N = innerWidth < 700 ? 6500 : 13000, noise = (x, y, z) => Math.sin(x * 3.1 + 1.3) * Math.cos(y * 3.7) + Math.sin(z * 4.3 + x * 2.1) * .8 + Math.sin(y * 7.1 + z * 5.3) * .4 + Math.sin(x * 9.7 - y * 6.1) * .22;
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963, x = Math.cos(th) * r, z = Math.sin(th) * r, land = noise(x, y, z) > .32;
    if (!land && i % 3) continue;
    data.push(x, y, z, (land ? .5 : 0) + rnd() * .49, -1);
  }
  const dir = () => { const y = rnd() * 1.6 - .8, a = rnd() * 6.283, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; };
  for (let k = 0; k < 34; k++) {
    let a = dir(), b = dir(), dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    while (dot < -.35 || dot > .82) { b = dir(); dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    const om = Math.acos(dot), id = rnd();
    for (let i = 0; i <= 150; i++) {
      const s = i / 150, u = Math.sin((1 - s) * om) / Math.sin(om), v = Math.sin(s * om) / Math.sin(om), h = 1.004 + Math.sin(s * Math.PI) * om * .24;
      data.push((a[0] * u + b[0] * v) * h, (a[1] * u + b[1] * v) * h, (a[2] * u + b[2] * v) * h, id, s);
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  for (const [name, size, at] of [["p", 3, 0], ["a", 2, 12]]) { const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 20, at); }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  const U = (n) => gl.getUniformLocation(prog, n), u = { t: U("t"), asp: U("asp"), px: U("px"), sc: U("sc"), m: U("m"), off: U("off") };
  let w = 0, h = 0, dpr = 1, seen = true, mx = 0, my = 0, tx = 0, ty = 0, last = 0, time = 4;
  function size() {
    dpr = Math.min(devicePixelRatio || 1, 1.75);
    w = cv.clientWidth; h = cv.clientHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    gl.viewport(0, 0, cv.width, cv.height);
    if (still) frame();
  }
  function frame() {
    if (!w || !h) return;
    const wide = w > 940, mode = cv.dataset.globe;
    const sc = mode === "pay" ? Math.min(1, (w / h) * 1.05) * .98 : wide ? .84 : Math.min(.62, (w / h) * .95);
    const off = mode === "pay" ? [0, 0] : mode === "gate" ? (wide ? [-.46, -.12] : [0, .62]) : wide ? [.46, -.03] : [0, -.42];
    gl.uniform1f(u.t, time); gl.uniform1f(u.asp, w / h); gl.uniform1f(u.px, dpr * Math.max(.8, Math.min(1.5, h / 620))); gl.uniform1f(u.sc, sc);
    gl.uniform2f(u.m, mx, my); gl.uniform2f(u.off, off[0], off[1]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, data.length / 5);
  }
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    if (!seen || document.hidden || !cv.offsetParent) return;
    time += dt; mx += (tx - mx) * .05; my += (ty - my) * .05;
    frame();
  }
  new ResizeObserver(size).observe(cv);
  new IntersectionObserver((e) => (seen = e[0].isIntersecting)).observe(cv);
  addEventListener("pointermove", (e) => { tx = (e.clientX / innerWidth - .5) * .7; ty = (e.clientY / innerHeight - .5) * .35; }, { passive: true });
  if (!still) requestAnimationFrame(loop);
});
