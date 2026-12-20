// Sizes the grid to the window in whole device pixels, builds the city into
// it, runs the sim at 60 ticks a second, turns pointers into pen strokes, and
// lays real links and buttons over the ones drawn in cells.
//
// URL settings, for testing: ?px=2 (cell size in CSS pixels), ?intro=0 (no
// opening fireworks), ?glow=0 (no halo round lit things), ?sheet=1 (the
// typeface instead of the city).
(function () {
  'use strict';
  const P = window.Powder, K = P.K, F = P.font;
  const q = new URLSearchParams(location.search);

  const stage = document.getElementById('stage');
  const canvas = document.getElementById('field');
  const ctx = canvas.getContext('2d');
  const glowEl = document.getElementById('glow');
  const glowCtx = q.get('glow') === '0' ? null : glowEl.getContext('2d');
  const toolsEl = document.getElementById('tools');
  const noteEl = document.getElementById('note');
  const safeEl = document.getElementById('safe');
  const linkEls = Array.from(document.querySelectorAll('#links a'));
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const tools = P.table.concat(P.eraser).map((e) => ({ name: e.name, note: e.note, color: e.color, type: K[e.is] }));
  const PENS = [0, 2, 4, 8];             // pen radius in cells, matching the four squares in the strip
  const STEP = 1000 / 60;
  const state = { tool: 0, pen: 2, dots: 0 };

  let sim, lay, city, img, buf, glowImg, glowBuf, W, H, rows, cell;
  let t = 0, hue = 0, shows = [], uiDirty = true, frames = 0;
  const held = new Map();                // pointer id -> the cell it is over

  // ---- building ---------------------------------------------------------
  function build() {
    const vw = window.innerWidth, vh = window.innerHeight, dpr = window.devicePixelRatio || 1;
    // A cell is a whole number of device pixels, so every square is the same
    // size. Small enough that a window is a few cells and a letter on a sign
    // is a few more; a phone's are smaller still, to fit a street across it.
    // On a phone it is the smallest whole number of device pixels that is at
    // least 1.3 CSS pixels, which keeps the strip's lettering readable.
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
    if (glowCtx) {                         // half the grid each way; the browser blurs it
      glowEl.width = W >> 1;
      glowEl.height = H >> 1;
      glowEl.style.width = W * cell + 'px';
      glowEl.style.height = H * cell + 'px';
      glowImg = glowCtx.createImageData(W >> 1, H >> 1);
      glowBuf = new Uint32Array(glowImg.data.buffer);
    } else glowEl.hidden = true;

    sim = P.Sim(W, H);
    start();
    placeControls();
  }

  // Puts the city up fresh and plans the opening.
  function start() {
    sim.clear();
    held.clear();
    t = 0;
    shows = [];
    if (q.has('sheet')) {
      const sample = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', "0123456789 .,'!?:-+/()",
        'the quick brown fox jumps', 'over the lazy dog.'];
      sample.forEach((line, n) => F.draw(line, 6, 8 + n * 24, 2, (x, y) => sim.solid(x, y, K.INK, 0)));
      city = null;
      return;
    }
    city = P.buildCity(sim, linkEls.map((a) => a.textContent.trim()));
    if (q.get('intro') === '0' || calm) return;

    // A few fireworks over the rooftops to open: sent up from whichever
    // roofs have clear sky above them. Their sparks light nothing.
    const pads = city.roofs.filter((r) => {
      for (let y = r.y - 1; y > 22; y--) if (sim.T[y * W + r.x] !== K.EMPTY) return false;
      return r.y > 90;
    });
    for (let k = 0; k < Math.min(6, pads.length * 2); k++) {
      const pad = pads[(k * 3 + 1) % pads.length];
      shows.push({ at: 45 + k * 34 + ((Math.random() * 16) | 0), x: pad.x, y: pad.y - 1,
        rise: pad.y - 30 - ((Math.random() * city.ground * 0.22) | 0), hue: (Math.random() * 256) | 0 });
    }
  }

  // ---- the strip's real controls ------------------------------------------
  function place(el, x, y, w, h) {
    el.style.left = x * cell + 'px';
    el.style.top = y * cell + 'px';
    el.style.width = w * cell + 'px';
    el.style.height = h * cell + 'px';
  }

  function placeControls() {
    linkEls.forEach((a, n) => {
      const r = city && city.links[n];
      a.hidden = !r;
      a.style.pointerEvents = '';
      if (r) place(a, r.x, r.y, r.w, r.h);
    });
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
        b.textContent = 'pen size ' + (h.n + 1);
        b.dataset.pen = h.n;
        b.addEventListener('click', () => { state.pen = h.n; sync(); });
      } else {
        b.textContent = 'reset the city';
        b.addEventListener('click', () => { start(); placeControls(); });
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

  // A sign that has been wrecked stops taking clicks (the link is still
  // there for the keyboard and for screen readers). It counts as wrecked
  // once more than half its letters are gone.
  function checkSigns() {
    if (!city) return;
    city.links.forEach((r, n) => {
      let left = 0;
      for (const i of r.cells) if (sim.T[i] === K.NEON) left++;
      linkEls[n].style.pointerEvents = left * 2 < r.cells.length ? 'none' : '';
    });
  }

  // ---- one tick -----------------------------------------------------------
  function tick() {
    t++;
    for (const s of shows) if (s.at === t) sim.flare(s.x, s.y, s.rise, s.hue);
    const tl = tools[state.tool];
    for (const h of held.values()) sim.dab(h.x, h.y, PENS[state.pen], tl.type, hue & 255);
    if (held.size) hue = (hue + 0.7) % 256;                  // sand changes colour as it is poured
    if (city && !calm && t % 40 === 0) city.flick(Math.random(), Math.random());   // a light goes on or off somewhere
    if (t % 30 === 0) checkSigns();
    sim.step();
  }

  // Copies every lit pixel (the ones the sim marks with alpha 0xfe) into the
  // glow canvas, one for each two-by-two block of cells.
  function paintGlow() {
    const gw = W >> 1, gh = H >> 1;
    for (let gy = 0; gy < gh; gy++) {
      let i = gy * 2 * W, o = gy * gw;
      for (let gx = 0; gx < gw; gx++, i += 2, o++) {
        const a = buf[i], b = buf[i + 1], c = buf[i + W], d = buf[i + W + 1];
        const lit = a >>> 24 === 0xfe ? a : b >>> 24 === 0xfe ? b : c >>> 24 === 0xfe ? c : d >>> 24 === 0xfe ? d : 0;
        glowBuf[o] = lit ? lit | 0xff000000 : 0;
      }
    }
    glowCtx.putImageData(glowImg, 0, 0);
  }

  let last = 0, owed = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    owed += Math.min(100, now - last);
    last = now;
    let n = 0;
    while (owed >= STEP && n < 3) { tick(); owed -= STEP; n++; }
    if (n === 3) owed = 0;
    if (!n) return;
    sim.render(buf);
    if (++frames % 20 === 0 && sim.dots !== state.dots) { state.dots = sim.dots; uiDirty = true; }
    if (uiDirty) { P.paintStrip(buf, W, H, lay, tools, state); uiDirty = false; }
    ctx.putImageData(img, 0, 0);
    if (glowCtx) paintGlow();
  }

  // ---- the pen ------------------------------------------------------------
  function cellAt(e) {
    const r = canvas.getBoundingClientRect();
    return { x: Math.floor((e.clientX - r.left) / cell), y: Math.floor((e.clientY - r.top) / cell) };
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const p = cellAt(e);
    if (p.y >= H) return;                  // the strip is not part of the city
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    held.set(e.pointerId, p);
    const tl = tools[state.tool];
    if (tl.type === K.BOMB) sim.bomb(p.x, p.y);               // one for the press itself
    else sim.dab(p.x, p.y, PENS[state.pen], tl.type, hue & 255);
  });
  canvas.addEventListener('pointermove', (e) => {
    const was = held.get(e.pointerId);
    if (!was) return;
    const p = cellAt(e);
    p.y = Math.min(p.y, H - 2);
    sim.stroke(was.x, was.y, p.x, p.y, PENS[state.pen], tools[state.tool].type, hue & 255);
    held.set(e.pointerId, p);
  });
  const lift = (e) => held.delete(e.pointerId);
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // The number keys, then - and =, pick from the table in order; e is the eraser.
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const n = '1234567890-='.indexOf(e.key);
    if (n >= 0 && n < tools.length - 1) select(n);
    else if (e.key === 'e') select(tools.length - 1);
  });

  // Rebuild when the width changes or the height changes a lot. A phone's
  // toolbars sliding in and out only nudge the height, and that should not
  // wipe what someone has done to the city.
  let seenW = window.innerWidth, seenH = window.innerHeight, pending = 0;
  window.addEventListener('resize', () => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      if (window.innerWidth === seenW && Math.abs(window.innerHeight - seenH) < 120) return;
      seenW = window.innerWidth; seenH = window.innerHeight;
      build();
    }, 200);
  });

  build();
  requestAnimationFrame((now) => { last = now; requestAnimationFrame(frame); });

  // For poking at it from the console and from screenshot scripts.
  window.__powder = {
    get sim() { return sim; }, get city() { return city; }, get layout() { return lay; },
    get size() { return { W, H, rows, cell }; },
    tools, state, select, tick, restart: start, K,
  };
})();
