// Explosions: what a blast does to everything round it, the shock wave it
// sends out, and the flash.
//
// A blast works in rings. In the middle everything is blown apart: thrown
// hard, or burnt away into a fireball. Further out anything built breaks
// into lumps that fly off spinning (pieces, chunks.js, not single grains),
// and loose things are thrown. Further still, walls crack and weaken, so
// what is left may no longer hold. Then a shock wave runs outward, blowing
// out windows as it reaches them and knocking people over.
(function () {
  'use strict';
  const P = window.Powder;
  const K = P.K, KIND = P.KIND, PAL = P.PAL;
  const { EMPTY, EDGE, GROUND, GLASS, STEEL, EMBER, WATER, BOMB, FUSE, DUST, SHARD } = K;
  const D = KIND.D, STRUCT = KIND.STRUCT, POWDER = KIND.POWDER, LANDS = KIND.LANDS, FLAM = KIND.FLAM;

  P.Blast = function (world) {
    const sim = world.sim, W = sim.W, H = sim.H;
    const T = sim.T, C = sim.C, B = sim.B, DM = sim.DM, A = sim.A;
    const unit = sim.unit, rand = sim.rand;
    const flashes = [], waves = [], recent = [];
    let count = 0;

    // Throws cell i (at x, y) along (ux, uy) at `speed`, with a kick upward.
    function fling(i, x, y, ux, uy, speed) {
      const t = T[i], kind = LANDS[t];
      if (kind) {
        sim.emit(x + 0.5, y + 0.5, ux * speed + (unit() - 0.5) * 0.7, uy * speed - 0.5 - unit() * 0.9,
          kind, t === EMBER ? PAL.CHAR + (rand() & 3) : C[i], 0, t === EMBER ? sim.HOT : 0);
      }
      if (STRUCT[t]) sim.touch(i);
      T[i] = EMPTY; A[i] = 0; DM[i] = 0;
    }

    // Shaken: cracked and weakened (and darker), or knocked loose.
    function crack(i, amount) {
      const d = Math.min(255, DM[i] + amount) | 0;
      if (d > 215 && unit() < 0.45) { sim.chip(i, (unit() - 0.5) * 1.2, -0.8); return; }
      DM[i] = d;
      if (d > 90) C[i] = P.darker(C[i]);
      sim.touch(i);
    }

    function explode(cx, cy, R, power) {
      power = power || 1;
      count++;
      const ox = cx + 0.5, oy = cy + 0.5;
      const R1 = Math.ceil(R * 1.75), core = R * 0.5, punch = R * 1.15;
      const x0 = Math.max(1, cx - R1), x1 = Math.min(W - 2, cx + R1);
      const y0 = Math.max(1, cy - R1), y1 = Math.min(H - 2, cy + R1);
      const pitch = Math.max(3, Math.min(6, Math.round(R * 0.4)));
      const lumps = new Map();
      if (T[cy * W + cx] === FUSE) T[cy * W + cx] = EMPTY;

      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - ox, dy = y + 0.5 - oy, true_d = Math.sqrt(dx * dx + dy * dy);
          const d = true_d + (unit() - 0.5) * R * 0.25;          // a ragged edge
          if (d > R1) continue;
          const i = y * W + x, t = T[i];
          const ux = true_d ? dx / true_d : 0, uy = true_d ? dy / true_d : -1;
          // The wall behind: burnt through in the middle, scorched round it.
          if (B[i] && d < R * 1.1) B[i] = d < core * 1.3 ? 0 : P.charred(B[i]);
          if (t === EMPTY) {
            if (d < core && unit() < 0.55) sim.fire(i, 6 + rand() % 18);
            continue;
          }
          if (t === EDGE || t === FUSE || D[t] === 0) continue;
          if (t === BOMB) { sim.arm(i, 2 + (rand() & 3), DM[i] || 10); continue; }
          if (d < core) {
            // Blown apart: most of it thrown hard, the rest burnt away.
            if (unit() < 0.65) fling(i, x, y, ux, uy, power * (3.2 + 2.6 * unit()));
            else { if (STRUCT[t]) sim.touch(i); T[i] = EMPTY; }
            if (unit() < 0.45) sim.fire(i, 6 + rand() % 20);
          } else if (d < punch) {
            const nd = Math.min(1, d / R);
            if (STRUCT[t]) {
              if (t === STEEL && nd > 0.6) { crack(i, 160 * power); continue; }   // steel bends, holds
              const key = P.lump(x, y, pitch, count * 7919);
              let g = lumps.get(key);
              if (!g) lumps.set(key, g = []);
              g.push(i);
            } else if (t === GROUND || POWDER[t] || t === WATER) {
              fling(i, x, y, ux, uy, power * (1.1 + 2.6 * (1 - nd)) * (0.7 + 0.6 * unit()));
              if (unit() < 0.3) sim.gas(i, DUST, 40 + (rand() & 63));
            }
          } else if (STRUCT[t]) {
            const k = 1 - (d - punch) / (R1 - punch);
            crack(i, k * 230 * power);
            if (FLAM[t] && unit() < 0.15 * k) sim.ignite(i);
          }
        }
      }

      // Each lump flies off whole, spinning, away from the middle: harder
      // the closer it was.
      for (const cells of lumps.values()) {
        let sx = 0, sy = 0;
        for (const i of cells) { sx += i % W; sy += (i / W) | 0; }
        const mx = sx / cells.length + 0.5, my = sy / cells.length + 0.5;
        const dx = mx - ox, dy = my - oy, d = Math.hypot(dx, dy) || 1;
        const sp = power * (1.0 + 2.8 * (1 - Math.min(1, d / R))) * (0.75 + 0.5 * unit());
        const vx = dx / d * sp, vy = dy / d * sp - 0.6 - 0.7 * unit();
        if (cells.length < 3 || !world.chunks.make(cells, cells.length, vx, vy, (unit() - 0.5) * 0.5)) {
          for (const i of cells) fling(i, i % W, (i / W) | 0, dx / d, dy / d, sp);
        }
      }

      // The fireball: puffs that burst out fast, slow quickly, burn from
      // white to red and roll up into smoke.
      for (let k = 0, n = Math.round(R * R * 1.3 * power); k < n; k++) {
        const a = unit() * 6.2832, sp = R * (0.05 + 0.22 * Math.sqrt(unit())) * power, life = 10 + rand() % 22;
        const r0 = unit() * R * 0.25;
        sim.emit(ox + Math.cos(a) * r0, oy + Math.sin(a) * r0, Math.cos(a) * sp, Math.sin(a) * sp - 0.15,
          0, life, life, sim.HOT | sim.FLAME);
      }
      // Sparks, hot enough to set alight whatever they land on.
      for (let k = 0, n = 14 + R * 3; k < n; k++) {
        const a = unit() * 6.2832, sp = (0.8 + unit() * 2.8) * power;
        sim.emit(ox, oy, Math.cos(a) * sp, Math.sin(a) * sp - 0.6, 0, 16 + (rand() & 31), 14 + rand() % 22, sim.HOT);
      }

      flashes.push({ x: ox, y: oy, r: R * 3.6, t: 0, life: 12, R });
      waves.push({ x: ox, y: oy, r: R * 0.4, max: R * 3.6, v: Math.max(2.4, R * 0.32), R, power });
      recent.push({ x: ox, y: oy, R, power, frame: sim.frame });
      world.chunks.push(ox, oy, R, power);
      world.people.blast(ox, oy, R, power);
      world.kick(R * power);
      world.struct.now = true;
      world.struct.decayBox(x0 - 4, y0 - 4, x1 + 4, y1 + 4);
    }

    // ---- the shock wave ---------------------------------------------------------------
    function step() {
      for (let k = waves.length - 1; k >= 0; k--) {
        const w = waves[k];
        const r0 = w.r, r1 = Math.min(w.max, w.r + w.v);
        w.r = r1;
        ring(w, r0, r1);
        if (r1 >= w.max) waves.splice(k, 1);
      }
      for (let k = flashes.length - 1; k >= 0; k--) if (++flashes[k].t >= flashes[k].life) flashes.splice(k, 1);
      for (let k = recent.length - 1; k >= 0; k--) if (sim.frame - recent[k].frame > 6) recent.splice(k, 1);
    }

    // What the wave does as it passes between radius r0 and r1.
    function ring(w, r0, r1) {
      const f = 1 - r0 / w.max;
      const ya = Math.max(1, Math.floor(w.y - r1)), yb = Math.min(H - 2, Math.ceil(w.y + r1));
      for (let y = ya; y <= yb; y++) {
        const dy = y + 0.5 - w.y, o2 = r1 * r1 - dy * dy;
        if (o2 < 0) continue;
        const outer = Math.sqrt(o2), i2 = r0 * r0 - dy * dy, inner = i2 > 0 ? Math.sqrt(i2) : 0;
        for (let side = -1; side <= 1; side += 2) {
          const a = side < 0 ? w.x - outer : w.x + inner, b = side < 0 ? w.x - inner : w.x + outer;
          const xa = Math.max(1, Math.floor(a)), xb = Math.min(W - 2, Math.floor(b));
          for (let x = xa; x <= xb; x++) {
            const i = y * W + x;
            const dx = x + 0.5 - w.x, d = Math.hypot(dx, dy) || 1;
            if (T[i] === GLASS) sim.shatter(i, dx / d * 2.6 * f * w.power, dy / d * 2.6 * f * w.power);
            const b2 = B[i];
            if (b2 && P.WINDOW[b2]) {
              B[i] = P.WINDOW[b2] === 1 ? 0 : P.WINDOW[b2];
              if (T[i] === EMPTY && (rand() & 1)) {
                sim.emit(x + 0.5, y + 0.5, dx / d * 2.2 * f + (unit() - 0.5), dy / d * 2.2 * f - 0.4, SHARD, PAL.SHARD + (rand() & 3), 0, 0);
              }
            }
          }
        }
      }
      // Loose things caught by it are pushed on.
      const px = sim.px, py = sim.py, pvx = sim.pvx, pvy = sim.pvy;
      for (let p = 0, n = sim.np; p < n; p++) {
        const dx = px[p] - w.x, dy = py[p] - w.y, d = Math.hypot(dx, dy);
        if (d < r0 || d >= r1 || d === 0) continue;
        pvx[p] += dx / d * 1.1 * f * w.power;
        pvy[p] += dy / d * 1.1 * f * w.power;
      }
      world.people.shock(w.x, w.y, r0, r1, f * w.power, w.R);
    }

    // ---- light --------------------------------------------------------------------------
    // Brightens the picture round each flash (the blast lights up the
    // street) and draws the wave as a faint ring.
    function overlay(out) {
      // The first frame of a big one lights up everything a little.
      for (const fl of flashes) {
        if (fl.t > 1) continue;
        const s = (fl.t ? 18 : 40) * Math.min(1, fl.R / 12);
        for (let i = 0, n = W * H; i < n; i++) {
          const p = out[i];
          out[i] = (p & 0xff000000 | Math.min(255, (p >> 16 & 255) + s * 0.7) << 16 |
            Math.min(255, (p >> 8 & 255) + s * 0.85) << 8 | Math.min(255, (p & 255) + s)) >>> 0;
        }
      }
      for (const fl of flashes) {
        const k = 1 - fl.t / fl.life, amt = k * k * 255, r = fl.r;
        const xa = Math.max(0, Math.floor(fl.x - r)), xb = Math.min(W - 1, Math.ceil(fl.x + r));
        const ya = Math.max(0, Math.floor(fl.y - r)), yb = Math.min(H - 1, Math.ceil(fl.y + r));
        for (let y = ya; y <= yb; y++) {
          const dy = y + 0.5 - fl.y;
          for (let x = xa; x <= xb; x++) {
            const dx = x + 0.5 - fl.x, d2 = (dx * dx + dy * dy) / (r * r);
            if (d2 >= 1) continue;
            const s = (1 - d2) * (1 - d2) * amt, i = y * W + x, p = out[i];
            const R0 = Math.min(255, (p & 255) + s), G0 = Math.min(255, (p >> 8 & 255) + s * 0.86),
              B0 = Math.min(255, (p >> 16 & 255) + s * 0.62);
            out[i] = (p & 0xff000000 | B0 << 16 | G0 << 8 | R0) >>> 0;
          }
        }
      }
      // The shock wave: a bright ring, and a fainter one just inside it.
      for (const w of waves) {
        const k = 1 - w.r / w.max;
        for (let band = 0; band < 2; band++) {
          const r = w.r - band * 1.5, s = (band ? 45 : 120) * k * w.power;
          if (r <= 0) continue;
          for (let a = 0, n = Math.ceil(r * 6.3); a < n; a++) {
            const t = a / n * 6.2832, x = (w.x + Math.cos(t) * r) | 0, y = (w.y + Math.sin(t) * r) | 0;
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            const i = y * W + x, p = out[i];
            out[i] = (p & 0xff000000 | Math.min(255, (p >> 16 & 255) + s) << 16 |
              Math.min(255, (p >> 8 & 255) + s) << 8 | Math.min(255, (p & 255) + s)) >>> 0;
          }
        }
      }
    }

    // Adds the flashes to the glow layer, which is 1/scale of the grid's size each way.
    function light(glow, gw, gh, scale) {
      for (const fl of flashes) {
        const k = 1 - fl.t / fl.life, amt = k * k * 255, r = fl.r * 1.5 / scale;
        const fx = fl.x / scale, fy = fl.y / scale;
        const xa = Math.max(0, Math.floor(fx - r)), xb = Math.min(gw - 1, Math.ceil(fx + r));
        const ya = Math.max(0, Math.floor(fy - r)), yb = Math.min(gh - 1, Math.ceil(fy + r));
        for (let y = ya; y <= yb; y++) {
          for (let x = xa; x <= xb; x++) {
            const dx = x + 0.5 - fx, dy = y + 0.5 - fy, d2 = (dx * dx + dy * dy) / (r * r);
            if (d2 >= 1) continue;
            const s = (1 - d2) * amt, i = y * gw + x, p = glow[i];
            glow[i] = (0xff000000 | Math.min(255, (p >> 16 & 255) + s * 0.55) << 16 |
              Math.min(255, (p >> 8 & 255) + s * 0.85) << 8 | Math.min(255, (p & 255) + s)) >>> 0;
          }
        }
      }
    }

    return { explode, step, overlay, light, recent, flashes, waves, clear() { flashes.length = waves.length = recent.length = 0; } };
  };
})();
