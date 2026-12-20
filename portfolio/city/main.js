// Sizes the grid to the window in whole device pixels, builds the street
// into it, runs the world at 60 ticks a second, turns pointers into bombs
// and pen strokes, and draws: the cells, then a soft glow of whatever gives
// off light, laid over them, and a shake when something big goes off.
//
// URL settings, for testing: ?px=2 (cell size in CSS pixels), ?seed=7 (a
// different street), ?glow=0, ?shake=0, ?people=0, ?perf=1 (timings on
// screen).
(function () {
  'use strict';
  const P = window.Powder, K = P.K;
  const q = new URLSearchParams(location.search);

  const stage = document.getElementById('stage');
  const canvas = document.getElementById('field');
  const ctx = canvas.getContext('2d');
  const glowEl = document.getElementById('glow');
  const glowCtx = q.get('glow') === '0' ? null : glowEl.getContext('2d');
  const toolsEl = document.getElementById('tools');
  const noteEl = document.getElementById('note');
  const safeEl = document.getElementById('safe');
  const perfEl = document.getElementById('perf');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shaking = q.get('shake') !== '0' && !calm;

  const tools = P.table.concat(P.eraser).map((e) => ({ name: e.name, note: e.note, color: e.color, type: K[e.is] }));
  const PENS = [0, 2, 4, 8];             // pen radius in cells, matching the four squares in the strip
  const BOMBS = [6, 9, 13, 19];          // and the blast radius when the bomb is picked
  const STEP = 1000 / 60;
  const seed = +q.get('seed') || 20261215;
  const state = { tool: 0, pen: 2, dots: 0 };

  const GS = 3;                          // the glow is worked out at a third of the grid's size each way
  let world, sim, town, lay, sky, img, buf, glowImg, glowBuf, glowTmp, colR, colG, colB, gw, gh, W, H, rows, cell;
  let hue = 0, uiDirty = true, frames = 0, ticks = 0;
  const held = new Map();                // pointer id -> the cell it is over
  const perf = { tick: 0, render: 0, glow: 0, fps: 0, worstTick: 0 };

  // ---- building -----------------------------------------------------------------
  function build() {
    const vw = window.innerWidth, vh = window.innerHeight, dpr = window.devicePixelRatio || 1;
    // A cell is a whole number of device pixels, so every square is the same
    // size: 2 CSS pixels on a computer, and on a phone the smallest whole
    // number of device pixels that is at least 1.3 CSS pixels.
    const want = +q.get('px') || (vw < 700 ? 0 : vw < 1900 ? 2 : 3);
    const dev = Math.max(1, want ? Math.round(want * dpr) : Math.ceil(1.3 * dpr - 0.01));
    cell = dev / dpr;
    W = Math.floor(vw / cell);
    rows = Math.floor(vh / cell);
    const safe = Math.ceil((parseFloat(getComputedStyle(safeEl).paddingBottom) || 0) / cell);
    lay = P.layoutStrip(W, tools, safe);
    H = rows - lay.U;

    canvas.width = W;
    canvas.height = rows;
    stage.style.width = canvas.style.width = W * cell + 'px';
    stage.style.height = canvas.style.height = rows * cell + 'px';
    stage.style.left = Math.floor((vw - W * cell) / 2 * dpr) / dpr + 'px';
    stage.style.setProperty('--cell', cell + 'px');
    img = ctx.createImageData(W, rows);
    buf = new Uint32Array(img.data.buffer);
    buf.fill(P.colors.BLACK);
    if (glowCtx) {                         // a third of the grid each way, blurred here, smoothed by the browser
      gw = Math.ceil(W / GS); gh = Math.ceil(H / GS);
      glowEl.width = gw;
      glowEl.height = gh;
      glowEl.style.width = gw * GS * cell + 'px';
      glowEl.style.height = gh * GS * cell + 'px';
      glowImg = glowCtx.createImageData(gw, gh);
      glowBuf = new Uint32Array(glowImg.data.buffer);
      glowTmp = new Uint32Array(gw * gh);
      colR = new Float32Array(gw); colG = new Float32Array(gw); colB = new Float32Array(gw);
    } else glowEl.hidden = true;
    start();
    placeControls();
  }

  // Puts the street up fresh.
  function start() {
    world = P.World(W, H, seed);
    sim = world.sim;
    held.clear();
    town = P.buildTown(world, { seed });
    if (q.get('people') === '0') world.people.clear();
    sky = P.paintSky(W, H, town.G, seed);
    world.struct.analyze();                // anything that cannot stand comes down now (nothing should)
    town.loose = world.struct.stats.pieces;
    buf.fill(P.colors.BLACK);
    uiDirty = true;
  }

  // ---- the strip's real controls ----------------------------------------------------
  function place(el, x, y, w, h) {
    el.style.left = x * cell + 'px';
    el.style.top = y * cell + 'px';
    el.style.width = w * cell + 'px';
    el.style.height = h * cell + 'px';
  }

  function placeControls() {
    toolsEl.textContent = '';
    for (const h of lay.hits) {
      const b = document.createElement('button');
      b.type = 'button';
      if (h.kind === 'tool') {
        const tl = tools[h.n];
        b.textContent = tl.name;
        b.dataset.tool = h.n;
        b.style.setProperty('--c', tl.color === 'rainbow' ? '#ffd23f' : tl.color);
        b.addEventListener('click', () => select(h.n));
      } else if (h.kind === 'pen') {
        b.textContent = 'size ' + (h.n + 1);
        b.dataset.pen = h.n;
        b.addEventListener('click', () => { state.pen = h.n; sync(); });
      } else {
        b.textContent = 'reset the street';
        b.addEventListener('click', () => { start(); sync(); });
      }
      place(b, h.x, H + h.y, h.w, h.h);
      toolsEl.appendChild(b);
    }
    sync();
  }

  function sync() {
    for (const b of toolsEl.children) {
      if (b.dataset.tool !== undefined) b.setAttribute('aria-pressed', String(+b.dataset.tool === state.tool));
      else if (b.dataset.pen !== undefined) b.setAttribute('aria-pressed', String(+b.dataset.pen === state.pen));
    }
    const tl = tools[state.tool];
    noteEl.textContent = tl.name + ': ' + tl.note;
    uiDirty = true;
  }

  function select(n) {
    if (n < 0 || n >= tools.length) return;
    state.tool = n;
    sync();
  }

  // ---- one tick ------------------------------------------------------------------------
  function tick() {
    ticks++;
    const tl = tools[state.tool];
    for (const h of held.values()) {
      if (tl.type === K.BOMB) { if (++h.n % 12 === 0) sim.bomb(h.x, h.y, BOMBS[state.pen]); }
      else sim.dab(h.x, h.y, PENS[state.pen], tl.type, hue & 255);
    }
    if (held.size) hue = (hue + 0.7) % 256;      // sand changes colour as it is poured
    world.step();
  }

  // The glow: the brightest lit pixel (alpha 0xfe) in each three-by-three
  // block of cells, plus the flashes, blurred twice over.
  function paintGlow() {
    for (let gy = 0; gy < gh; gy++) {
      const y0 = gy * GS, y1 = Math.min(H, y0 + GS);
      for (let gx = 0; gx < gw; gx++) {
        const x0 = gx * GS, x1 = Math.min(W, x0 + GS);
        let lit = 0, best = 0;
        for (let y = y0; y < y1; y++) {
          for (let i = y * W + x0, e = y * W + x1; i < e; i++) {
            const p = buf[i];
            if (p >>> 24 !== 0xfe) continue;
            const v = (p & 255) + (p >> 8 & 255) + (p >> 16 & 255);
            if (v > best) { best = v; lit = p; }
          }
        }
        glowBuf[gy * gw + gx] = lit ? (lit | 0xff000000) >>> 0 : 0xff000000;
      }
    }
    world.blast.light(glowBuf, gw, gh, GS);
    blur(glowBuf, glowTmp, gw, gh, 1);
    blur(glowBuf, glowTmp, gw, gh, 2);
    glowCtx.putImageData(glowImg, 0, 0);
  }

  // A box blur of radius r, across then down, in place (tmp is scratch).
  // Down is done a row at a time with a running sum for every column, so
  // memory is read in order.
  function blur(px, tmp, w, h, r) {
    const inv = 1 / (2 * r + 1);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sr = 0, sg = 0, sb = 0;
      for (let k = -r; k <= r; k++) {
        const p = px[row + Math.min(w - 1, Math.max(0, k))];
        sr += p & 255; sg += p >> 8 & 255; sb += p >> 16 & 255;
      }
      for (let x = 0; x < w; x++) {
        tmp[row + x] = (0xff000000 | ((sb * inv) << 16) | ((sg * inv) << 8) | (sr * inv)) >>> 0;
        const pa = px[row + Math.min(w - 1, x + r + 1)], pb = px[row + Math.max(0, x - r)];
        sr += (pa & 255) - (pb & 255); sg += (pa >> 8 & 255) - (pb >> 8 & 255); sb += (pa >> 16 & 255) - (pb >> 16 & 255);
      }
    }
    colR.fill(0); colG.fill(0); colB.fill(0);
    for (let k = -r; k <= r; k++) {
      const row = Math.min(h - 1, Math.max(0, k)) * w;
      for (let x = 0; x < w; x++) { const p = tmp[row + x]; colR[x] += p & 255; colG[x] += p >> 8 & 255; colB[x] += p >> 16 & 255; }
    }
    for (let y = 0; y < h; y++) {
      const o = y * w, add = Math.min(h - 1, y + r + 1) * w, sub = Math.max(0, y - r) * w;
      for (let x = 0; x < w; x++) {
        px[o + x] = (0xff000000 | ((colB[x] * inv) << 16) | ((colG[x] * inv) << 8) | (colR[x] * inv)) >>> 0;
        const pa = tmp[add + x], pb = tmp[sub + x];
        colR[x] += (pa & 255) - (pb & 255); colG[x] += (pa >> 8 & 255) - (pb >> 8 & 255); colB[x] += (pa >> 16 & 255) - (pb >> 16 & 255);
      }
    }
  }

  // A shake when something big goes off: the whole picture jolts and settles.
  function shake() {
    const s = world.shake;
    if (!shaking || s < 0.15) {
      if (stage.style.transform) stage.style.transform = '';
      world.shake = 0;
      return;
    }
    const a = Math.random() * 6.2832;
    stage.style.transform = 'translate(' + (Math.cos(a) * s).toFixed(1) + 'px,' + (Math.sin(a) * s).toFixed(1) + 'px)';
    world.shake *= 0.8;
  }

  // Draws the world as it stands: the cells, the strip, then the glow.
  function draw() {
    world.render(buf, sky);
    if (++frames % 20 === 0 && sim.dots !== state.dots) { state.dots = sim.dots; uiDirty = true; }
    if (uiDirty) { P.paintStrip(buf, W, H, lay, tools, state); uiDirty = false; }
    ctx.putImageData(img, 0, 0);
  }

  let last = 0, owed = 0, fpsT = 0, fpsN = 0, paused = false;
  function frame(now) {
    requestAnimationFrame(frame);
    if (paused) { last = now; return; }
    owed += Math.min(100, now - last);
    last = now;
    let n = 0;
    const t0 = performance.now();
    while (owed >= STEP && n < 3) {
      const s = performance.now();
      tick();
      const d = performance.now() - s;
      if (d > perf.worstTick) perf.worstTick = d;
      owed -= STEP; n++;
    }
    if (n === 3) owed = 0;
    if (!n) return;
    const t1 = performance.now();
    draw();
    const t2 = performance.now();
    if (glowCtx && (frames & 1 || world.blast.flashes.length)) paintGlow();     // soft and slow: every other frame will do
    const t3 = performance.now();
    shake();
    perf.tick += ((t1 - t0) / n - perf.tick) * 0.05;
    perf.render += (t2 - t1 - perf.render) * 0.05;
    perf.glow += (t3 - t2 - perf.glow) * 0.05;
    fpsN++;
    if (now - fpsT > 1000) {
      perf.fps = fpsN * 1000 / (now - fpsT);
      fpsN = 0; fpsT = now;
      if (perfEl) {
        perfEl.textContent = W + 'x' + H + ' cells  tick ' + perf.tick.toFixed(2) + ' ms  draw ' + perf.render.toFixed(2) +
          '  glow ' + perf.glow.toFixed(2) + '  ' + perf.fps.toFixed(0) + ' fps  pieces ' + world.chunks.list.length +
          '  grains ' + sim.np + '  people ' + world.people.list.length;
      }
    }
  }

  // ---- the pen ------------------------------------------------------------------------
  function cellAt(e) {
    const r = canvas.getBoundingClientRect();
    return { x: Math.floor((e.clientX - r.left) / cell), y: Math.floor((e.clientY - r.top) / cell), n: 0 };
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const p = cellAt(e);
    if (p.y >= H) return;                  // the strip is not part of the street
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    held.set(e.pointerId, p);
    const tl = tools[state.tool];
    if (tl.type === K.BOMB) sim.bomb(p.x, p.y, BOMBS[state.pen]);    // one for the press itself
    else sim.dab(p.x, p.y, PENS[state.pen], tl.type, hue & 255);
  });
  canvas.addEventListener('pointermove', (e) => {
    const was = held.get(e.pointerId);
    if (!was) return;
    const p = cellAt(e);
    p.y = Math.min(p.y, H - 2);
    p.n = was.n;
    const tl = tools[state.tool];
    if (tl.type !== K.BOMB) sim.stroke(was.x, was.y, p.x, p.y, PENS[state.pen], tl.type, hue & 255);
    held.set(e.pointerId, p);
  });
  const lift = (e) => held.delete(e.pointerId);
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // The number keys pick from the table in order; e is the eraser.
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const n = '1234567890'.indexOf(e.key);
    if (n >= 0 && n < tools.length - 1) select(n);
    else if (e.key === 'e') select(tools.length - 1);
  });

  // Rebuild when the width changes or the height changes a lot. A phone's
  // toolbars sliding in and out only nudge the height, and that should not
  // wipe what someone has done to the street.
  let seenW = window.innerWidth, seenH = window.innerHeight, pending = 0;
  window.addEventListener('resize', () => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      if (window.innerWidth === seenW && Math.abs(window.innerHeight - seenH) < 120) return;
      seenW = window.innerWidth; seenH = window.innerHeight;
      build();
    }, 200);
  });

  if (perfEl && q.get('perf') === '1') perfEl.hidden = false;
  build();
  requestAnimationFrame((now) => { last = now; fpsT = now; requestAnimationFrame(frame); });

  // For poking at it from the console and from screenshot scripts.
  window.__city = {
    get world() { return world; }, get sim() { return sim; }, get town() { return town; },
    get layout() { return lay; }, get size() { return { W, H, rows, cell }; },
    tools, state, perf, select, tick, restart: start, K, BOMBS,
    bomb(x, y, r) { sim.bomb(x, y, r || BOMBS[state.pen]); },
    // For filmstrips: stop the clock, then step it by hand.
    pause() { paused = true; },
    resume() { paused = false; },
    advance(n) {
      for (let k = 0; k < n; k++) tick();
      draw();
      if (glowCtx) paintGlow();
      shake();
    },
  };
})();
