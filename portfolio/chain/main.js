// Fits the machine to the window, runs it, and handles the page around it:
// a tap starts the run, the reset button (or a tap once it is over) stands
// everything back up, and the real links follow the signs they sit on.
//
// Physics steps at a fixed 120 a second whatever the screen does; each frame
// is drawn between the last two steps, so motion stays smooth at 60 or 120 Hz.
//
// URL settings, for testing: ?perf=1 (timings on screen), ?auto=1 (start on
// its own after a moment).
(function () {
  'use strict';
  const C = window.Chain, World = C.World, paint = C.paint;
  const q = new URLSearchParams(location.search);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const bg = document.getElementById('bg'), fg = document.getElementById('fg');
  const bgx = bg.getContext('2d'), fgx = fg.getContext('2d');
  const links = [...document.querySelectorAll('#links a')];
  const startBtn = document.getElementById('start'), resetBtn = document.getElementById('reset');
  const perfEl = document.getElementById('perf');

  let M = C.buildMachine();
  let fx = new paint.Fx();
  let view = null;
  // idle: waiting for a tap. running: the run is on. settling: the name is
  // done, things are coming to rest. done: still. rewind: standing back up.
  let state = 'idle';
  let seen = 0, acc = 0, last = 0, settleUntil = 0;
  let rewind = null;
  const perf = { physics: 0, draw: 0, frame: 0, worst: 0, fps: 0, steps: 0 };

  // ---- size -------------------------------------------------------------------------
  // The whole machine (and a little of the walls past its edges) fits on
  // screen; spare height goes to the sky above.
  function fit() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const k = Math.min(vw / 41.6, vh / (M.H + 1));
    view = { vw, vh, dpr, k, ox: (vw - M.W * k) / 2, oy: vh - M.H * k };
    for (const c of [bg, fg]) {
      c.width = Math.round(vw * dpr);
      c.height = Math.round(vh * dpr);
    }
    bgx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint.backdrop(bgx, view, M);
    drawnStill = false;
    const f = M.first;
    const s = Math.max(44, (f.hh * 2 + 1) * k);
    place(startBtn, view.ox + f.x * k - s / 2, view.oy + f.y * k - s / 2, s, s);
  }
  function place(el, x, y, w, h) {
    el.style.left = x + 'px'; el.style.top = y + 'px';
    el.style.width = w + 'px'; el.style.height = h + 'px';
  }

  // The links ride on their signs: same place, same tilt. Each is a little
  // bigger than the board, so it is easy to hit with a thumb.
  function follow(t) {
    const k = view.k;
    for (const a of links) {
      const S = M.signs.find((s) => s.label === a.dataset.sign);
      const p = (rewind && rewind.poses.get(S)) || World.pose(S, t);
      const w = S.hw * 2 * k + 8, h = Math.max(44, S.hh * 2 * k + 8);
      const x = view.ox + p.x * k - w / 2, y = view.oy + p.y * k - h / 2;
      const tf = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) rotate(' + Math.atan2(p.s, p.c).toFixed(4) + 'rad)';
      if (a._tf !== tf) {
        a._tf = tf;
        a.style.transform = tf;
        if (a._w !== w) { a._w = w; a.style.width = w + 'px'; a.style.height = h + 'px'; }
      }
    }
  }

  // ---- what the run does, for the eye -----------------------------------------------------
  function events(now) {
    while (seen < M.events.length) {
      const e = M.events[seen++];
      const b = e.body;
      if (e.type === 'release') b.cutAt = now;
      else if (e.type === 'land') { b.landedAt = now; fx.puff(b.x, b.y + b.hh, b.hw, now); }
      else if (e.type === 'ring') b.rangAt = now;
      else if (e.type === 'done') {
        if (!calm) fx.confetti(M, now);
        state = 'settling';
        settleUntil = now + 3000;
      }
    }
  }

  // ---- controls -------------------------------------------------------------------------
  function start() {
    if (state !== 'idle') return;
    M.kick();
    state = 'running';
    acc = 0;
    fg.classList.add('running');
    startBtn.hidden = true;
    resetBtn.hidden = false;
  }

  // Stand it all back up: a fresh machine, with every piece flying back
  // from where it lies to where it starts.
  function reset() {
    if (state === 'idle' || state === 'rewind') return;
    const old = M, now = performance.now();
    M = C.buildMachine();
    seen = 0; acc = 0;
    fx.clear();
    const from = new Map();
    for (let i = 0; i < old.bodies.length; i++) {
      const a = old.bodies[i], b = M.bodies[i];
      if (a.invM === 0) continue;
      from.set(b, { x: a.x, y: a.y, a: Math.atan2(a.s, a.c) });
    }
    rewind = { t0: now, dur: calm ? 1 : 900, from, poses: new Map() };
    state = 'rewind';
    resetBtn.hidden = true;
    fg.classList.remove('running');
  }

  function tween(now) {
    const r = rewind, u = Math.min(1, (now - r.t0) / r.dur);
    r.poses.clear();
    let i = 0;
    for (const [b, f] of r.from) {
      // a little stagger, so they do not all move as one
      const d = Math.min(1, Math.max(0, (u - (i++ % 7) * 0.025) / 0.85));
      const e = d < 0.5 ? 4 * d * d * d : 1 - Math.pow(-2 * d + 2, 3) / 2;
      let a1 = Math.atan2(b.s, b.c), a0 = f.a;
      while (a0 - a1 > Math.PI) a0 -= 2 * Math.PI;
      while (a1 - a0 > Math.PI) a0 += 2 * Math.PI;
      const a = a0 + (a1 - a0) * e;
      r.poses.set(b, { x: f.x + (b.x - f.x) * e, y: f.y + (b.y - f.y) * e, c: Math.cos(a), s: Math.sin(a) });
    }
    if (u >= 1) {
      rewind = null;
      state = 'idle';
      startBtn.hidden = false;
    }
  }

  fg.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    if (state === 'idle') start();
    else if (state === 'done') reset();
  });
  startBtn.addEventListener('click', start);
  resetBtn.addEventListener('click', reset);

  // ---- the loop ---------------------------------------------------------------------------
  let paused = false, fpsT = 0, fpsN = 0, drawnStill = false;
  function frame(now) {
    requestAnimationFrame(frame);
    const dtMs = Math.min(100, now - last);
    last = now;
    if (paused) return;
    const t0 = performance.now();
    let steps = 0;
    if (state === 'running' || state === 'settling') {
      acc += dtMs / 1000;
      const dt = M.world.dt;
      while (acc >= dt && steps < 8) { M.world.step(); acc -= dt; steps++; }
      if (steps === 8) acc = 0;
      events(now);
      if (state === 'settling' && (now > settleUntil || !M.moving())) { state = 'done'; acc = M.world.dt; }
    }
    const t1 = performance.now();
    if (state === 'rewind') tween(now);
    fx.step(dtMs / 1000);
    fx.hint = state === 'idle' && !calm ? Math.max(0, Math.sin(now / 1000 * 4.5)) * 0.06 * (Math.sin(now / 1000 * 1.3) > 0.2 ? 1 : 0) : 0;
    fx.ring = state === 'idle' && !calm;
    // Once it is all over and still, nothing changes: stop drawing.
    if (state === 'done' && !fx.busy() && drawnStill) return;
    drawnStill = state === 'done' && !fx.busy();
    const alpha = state === 'running' || state === 'settling' ? acc / M.world.dt : 1;
    fgx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    fgx.clearRect(0, 0, view.vw, view.vh);
    paint.scene(fgx, view, M, alpha, now, fx, rewind && rewind.poses);
    follow(alpha);
    const t2 = performance.now();

    perf.physics += (t1 - t0 - perf.physics) * 0.05;
    perf.draw += (t2 - t1 - perf.draw) * 0.05;
    perf.frame += (t2 - t0 - perf.frame) * 0.05;
    if ((state === 'running' || state === 'settling') && t2 - t0 > perf.worst) {
      perf.worst = t2 - t0;
      perf.worstAt = state + ' step ' + M.world.steps + ' (' + steps + ' steps that frame, ' + (t1 - t0).toFixed(1) + ' ms physics)';
    }
    perf.steps += steps;
    fpsN++;
    if (now - fpsT > 1000) {
      perf.fps = fpsN * 1000 / (now - fpsT);
      fpsN = 0; fpsT = now;
      if (!perfEl.hidden) {
        perfEl.textContent = state + '  ' + perf.fps.toFixed(0) + ' fps  physics ' + perf.physics.toFixed(2) + ' ms  draw ' +
          perf.draw.toFixed(2) + ' ms  worst ' + perf.worst.toFixed(1) + ' ms  ' + view.vw + 'x' + view.vh + ' @' + view.dpr;
      }
    }
  }

  // Rebuild only for a real change of size, not a phone's toolbars sliding.
  let seenW = window.innerWidth, seenH = window.innerHeight, pending = 0;
  window.addEventListener('resize', () => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      if (window.innerWidth === seenW && Math.abs(window.innerHeight - seenH) < 4) return;
      seenW = window.innerWidth; seenH = window.innerHeight;
      fit();
    }, 120);
  });

  if (q.get('perf') === '1') perfEl.hidden = false;
  fit();
  requestAnimationFrame((now) => { last = now; fpsT = now; requestAnimationFrame(frame); });
  if (q.get('auto') === '1') setTimeout(start, 800);

  // Run a throwaway copy of the machine for a few seconds of its time once
  // the page is up, so the browser has compiled the physics before the real
  // tap: otherwise the first step after the tap is the slowest frame of all.
  setTimeout(() => {
    const W = C.buildMachine();
    W.kick();
    for (let i = 0; i < 600 && state === 'idle'; i++) W.world.step();
  }, 400);

  // For poking at it from the console and from screenshot scripts.
  window.__chain = {
    get machine() { return M; }, get state() { return state; }, get view() { return view; }, perf, start, reset,
    pause() { paused = true; }, resume() { paused = false; last = performance.now(); },
    // Step the physics by hand (while paused) and draw the result.
    advance(n, ms) {
      const now = performance.now();
      for (let i = 0; i < n; i++) { M.world.step(); fx.step(1 / 120); }
      events(now);
      fgx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      fgx.clearRect(0, 0, view.vw, view.vh);
      paint.scene(fgx, view, M, 1, now + (ms || 0), fx, null);
      follow(1);
    },
  };
})();
