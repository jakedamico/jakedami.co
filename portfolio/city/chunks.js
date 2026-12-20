// Pieces: whatever breaks off in one lump, falling, turning over and
// breaking up.
//
// When part of a building loses what held it up, or a blast knocks a lump
// out of a wall, its cells leave the grid and become one rigid piece with a
// position, a speed and a spin. It falls, tips over whatever it lands on
// (the push back from the ground acts where they touch, not under its
// middle), and when it hits something hard enough the part that struck
// breaks off as debris and smashes what it hit, so a falling floor can take
// the one below it down too. When it comes to rest it goes back into the
// grid: still standing if it is big, as rubble if it is small.
(function () {
  'use strict';
  const P = window.Powder;
  const K = P.K, KIND = P.KIND, PAINT = P.PAINT, PAL = P.PAL;
  const { EMPTY, GROUND, GLASS, STEEL, RUBBLE, EMBER, DUST } = K;
  const D = KIND.D, STRUCT = KIND.STRUCT, MASS = KIND.MASS, LANDS = KIND.LANDS, HARD = KIND.HARD, POWDER = KIND.POWDER;

  const G = 0.09;          // gravity, cells a tick a tick (the same for grains and people)
  const MAXV = 7, MAXW = 0.3;
  const BREAK = 1.1;       // a hit faster than this breaks off the part that struck
  const SHATTER = 2.6;     // faster than this a small piece comes apart; a big one at much less
  const HEAVY = 150;       // pieces heavier than this plough through loose heaps instead of resting on them
  const BIG = 24;          // pieces at least this many cells go back in standing; smaller ones as rubble
  const MAX = 400;

  // A fixed scramble of two numbers and a salt.
  function hash(a, b, s) {
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(s, 1103515245) | 0;
    h = Math.imul(h ^ h >>> 13, 1274126177);
    return (h ^ h >>> 16) >>> 0;
  }
  // Which lump a cell falls in when something breaks into lumps about
  // `pitch` cells across: the nearest of a scattered set of centres.
  P.lump = function (x, y, pitch, salt) {
    const u0 = Math.floor(x / pitch), v0 = Math.floor(y / pitch);
    let best = 1e9, key = 0;
    for (let v = v0 - 1; v <= v0 + 1; v++) {
      for (let u = u0 - 1; u <= u0 + 1; u++) {
        const h = hash(u, v, salt);
        const sx = (u + (h & 255) / 256) * pitch, sy = (v + (h >>> 8 & 255) / 256) * pitch;
        const d = (sx - x) * (sx - x) + (sy - y) * (sy - y);
        if (d < best) { best = d; key = (v + 32768) * 65536 + (u + 32768); }
      }
    }
    return key;
  };

  P.Chunks = function (world) {
    const sim = world.sim, W = sim.W, H = sim.H;
    const T = sim.T, C = sim.C, A = sim.A, B = sim.B, DM = sim.DM, GEN = sim.GEN, S = sim.S;
    const unit = sim.unit, rand = sim.rand;
    const list = [];
    const hit = { x: 0, y: 0, nx: 0, ny: -1 };
    let salt = 1;

    // ---- making pieces -------------------------------------------------------------
    // Takes `n` grid cells (indices in `cells`) out of the grid as one piece.
    // vx, vy, w: how it starts moving. Left out, it gets a shove from any
    // blast that has just gone off nearby. False if it cannot be made (the
    // caller lets the cells crumble instead).
    function make(cells, n, vx, vy, w, tip) {
      if (list.length >= MAX) return false;
      let gen = 0, x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let k = 0; k < n; k++) {
        const i = cells[k], x = i % W, y = (i / W) | 0;
        if (GEN[i] > gen) gen = GEN[i];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      if (gen >= 3) return false;          // it has come down three times already: let it crumble
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1, size = bw * bh;
      const kind = new Uint8Array(size), paint = new Uint16Array(size), aux = new Uint8Array(size), back = new Uint16Array(size);
      for (let k = 0; k < n; k++) {
        const i = cells[k], j = (((i / W) | 0) - y0) * bw + (i % W - x0);
        kind[j] = T[i]; paint[j] = C[i]; aux[j] = A[i];
        if (B[i]) { back[j] = B[i]; B[i] = 0; }
        T[i] = EMPTY; A[i] = 0; DM[i] = 0; GEN[i] = 0;
        sim.touch(i);
      }
      capture(kind, back, bw, bh, x0, y0);
      const c = { bw, bh, kind, paint, aux, back, x: 0, y: 0, a: 0, vx: 0, vy: 0, w: 0,
        gen: gen + 1, rest: 0, age: 0, dead: false };
      if (!shape(c)) return true;
      c.x = x0 + c.cx; c.y = y0 + c.cy;
      if (vx === undefined) shove(c); else { c.vx = vx; c.vy = vy; c.w = w || 0; }
      if (tip) { c.w += tip * 0.008; c.vx += tip * 0.06; c.tip = tip; }    // it gave way leaning: it starts to tip that way
      list.push(c);
      world.struct.decayBox(x0 - 2, y0 - 2, x1 + 2, y1 + 2);
      return true;
    }

    // The back wall a piece takes with it: whatever it encloses, along a row
    // or down a column, so a falling corner of a building keeps its rooms.
    function capture(kind, back, bw, bh, x0, y0) {
      const rowLo = new Int16Array(bh).fill(bw), rowHi = new Int16Array(bh).fill(-1);
      const colLo = new Int16Array(bw).fill(bh), colHi = new Int16Array(bw).fill(-1);
      for (let ly = 0; ly < bh; ly++) {
        for (let lx = 0; lx < bw; lx++) {
          if (!kind[ly * bw + lx]) continue;
          if (lx < rowLo[ly]) rowLo[ly] = lx;
          if (lx > rowHi[ly]) rowHi[ly] = lx;
          if (ly < colLo[lx]) colLo[lx] = ly;
          if (ly > colHi[lx]) colHi[lx] = ly;
        }
      }
      for (let ly = 0; ly < bh; ly++) {
        for (let lx = 0; lx < bw; lx++) {
          const j = ly * bw + lx;
          if (kind[j]) continue;
          if ((rowLo[ly] < lx && lx < rowHi[ly]) || (colLo[lx] < ly && ly < colHi[lx])) {
            const g = (y0 + ly) * W + x0 + lx;
            if (B[g]) { back[j] = B[g]; B[g] = 0; }
          }
        }
      }
    }

    // Mass, centre, how hard it is to turn, and the cells round its edge
    // (the only ones that can touch anything).
    function shape(c) {
      const bw = c.bw, bh = c.bh, kind = c.kind;
      let m = 0, mx = 0, my = 0, n = 0;
      for (let ly = 0; ly < bh; ly++) {
        for (let lx = 0; lx < bw; lx++) {
          const k = kind[ly * bw + lx];
          if (!k) continue;
          const mm = MASS[k] || 1;
          m += mm; mx += mm * (lx + 0.5); my += mm * (ly + 0.5); n++;
        }
      }
      if (!n) return false;
      const cx = mx / m, cy = my / m;
      let I = 0, r2 = 0;
      const hx = [], hy = [];
      for (let ly = 0; ly < bh; ly++) {
        for (let lx = 0; lx < bw; lx++) {
          const j = ly * bw + lx, k = kind[j];
          if (!k) continue;
          const rx = lx + 0.5 - cx, ry = ly + 0.5 - cy, d2 = rx * rx + ry * ry;
          I += (MASS[k] || 1) * (d2 + 1 / 6);
          if (d2 > r2) r2 = d2;
          if (lx === 0 || ly === 0 || lx === bw - 1 || ly === bh - 1 ||
            !kind[j - 1] || !kind[j + 1] || !kind[j - bw] || !kind[j + bw]) { hx.push(rx); hy.push(ry); }
        }
      }
      c.m = m; c.n = n; c.cx = cx; c.cy = cy; c.I = I; c.R = Math.sqrt(r2) + 0.75;
      c.hx = Float32Array.from(hx); c.hy = Float32Array.from(hy);
      return true;
    }

    // A blast that has just gone off shoves a piece away from it, harder the
    // closer and the lighter it is.
    function kick(c, x, y, R, power) {
      const dx = c.x - x, dy = c.y - y, d = Math.hypot(dx, dy) || 1, reach = R * 4;
      if (d > reach) return;
      const k = power * 1.8 * (1 - d / reach) / Math.sqrt(Math.max(1, c.m / 30));
      c.vx += dx / d * k; c.vy += dy / d * k - 0.25 * k;
      c.w += (unit() - 0.5) * 0.12 * k;
    }
    function shove(c) {
      for (const b of world.blast.recent) if (sim.frame - b.frame <= 3) kick(c, b.x, b.y, b.R, b.power);
    }
    function push(x, y, R, power) { for (const c of list) kick(c, x, y, R, power); }

    // ---- moving -------------------------------------------------------------------
    function step() {
      for (let k = 0; k < list.length; k++) {
        const c = list[k];
        advance(c);
        if (c.dead) { list[k] = list[list.length - 1]; list.pop(); k--; }
      }
    }

    function advance(c) {
      c.age++;
      c.vy += G;
      const sp = Math.hypot(c.vx, c.vy);
      if (sp > MAXV) { c.vx *= MAXV / sp; c.vy *= MAXV / sp; }
      c.w *= 0.996;
      if (c.w > MAXW) c.w = MAXW; else if (c.w < -MAXW) c.w = -MAXW;
      // Small enough steps that no corner moves more than about half a cell.
      const reach = Math.max(Math.abs(c.vx), Math.abs(c.vy)) + Math.abs(c.w) * c.R;
      const steps = Math.min(14, Math.max(1, Math.ceil(reach / 0.6)));
      let touched = false, stuck = false, worst = 0, hx = 0, hy = 0, hnx = 0, hny = 0;
      for (let s = 0; s < steps; s++) {
        const f = 1 / steps;
        let nx = c.x + c.vx * f, ny = c.y + c.vy * f, na = c.a + c.w * f;
        if (!probe(c, nx, ny, na)) { c.x = nx; c.y = ny; c.a = na; if (c.m > HEAVY) plough(c); continue; }
        touched = true;
        const impact = resolve(c);
        if (impact > worst) { worst = impact; hx = hit.x; hy = hit.y; hnx = hit.nx; hny = hit.ny; }
        // Then on with whatever motion it has left (sliding, turning about where it touches).
        nx = c.x + c.vx * f; ny = c.y + c.vy * f; na = c.a + c.w * f;
        if (!probe(c, nx, ny, na)) { c.x = nx; c.y = ny; c.a = na; if (c.m > HEAVY) plough(c); continue; }
        // Stuck. If something has ended up inside it where it is, ease it out;
        // either way it loses some of its motion, so being stuck cannot store
        // motion up and let it go all at once.
        if (probe(c, c.x, c.y, c.a)) {
          let gx = 0, gy = 0;
          for (let q = 0; q < 4; q++) { gx += qgx[q]; gy += qgy[q]; }
          const l = Math.hypot(gx, gy);
          if (l > 0.5) { c.x += gx / l * 0.25; c.y += gy / l * 0.25; } else c.y -= 0.25;
        }
        c.vx *= 0.7; c.vy *= 0.7; c.w *= 0.7;
        stuck = true;
        break;
      }
      if (c.y - c.R > H + 4 || c.x + c.R < -4 || c.x - c.R > W + 4) { c.dead = true; return; }
      if (worst > BREAK) { fracture(c, hx, hy, hnx, hny, worst); if (c.dead) return; }
      const still = c.vx * c.vx + c.vy * c.vy < 0.0036 && Math.abs(c.w) < 0.004;
      c.rest = touched && (still || stuck) ? c.rest + 1 : 0;
      if (c.rest > 10 || c.age > 1500) { stamp(c); c.dead = true; }
    }

    // A heavy piece pushes through loose heaps: whatever grains its edge is
    // now in are thrown up and aside.
    function plough(c) {
      const cos = Math.cos(c.a), sin = Math.sin(c.a), hx = c.hx, hy = c.hy;
      for (let k = 0; k < hx.length; k++) {
        const rx = hx[k], ry = hy[k];
        const wx = c.x + cos * rx - sin * ry, wy = c.y + sin * rx + cos * ry;
        if (wy < 1 || wx < 1 || wx >= W - 1 || wy >= H - 1) continue;
        const j = (wy | 0) * W + (wx | 0), t = T[j];
        if (!POWDER[t]) continue;
        const ox = cos * rx - sin * ry;
        sim.emit(wx, wy - 0.5, c.vx * 0.5 + Math.sign(ox || unit() - 0.5) * (0.4 + unit()), Math.min(c.vy, 0) * 0.3 - 0.6 - unit() * 1.3,
          t, C[j], 0, 0);
        T[j] = EMPTY; A[j] = 0; DM[j] = 0;
      }
    }

    // Would the piece, at this place and angle, overlap anything solid? The
    // cells that touch are sorted into four groups by which quarter of the
    // piece they are in, each with where it touches and which way is out
    // (towards whatever is open round the cells it touches), so a piece
    // resting on two things is held at both, and one resting on one turns
    // about it.
    const qx = new Float64Array(4), qy = new Float64Array(4), qn = new Int32Array(4);
    const qgx = new Float64Array(4), qgy = new Float64Array(4);
    const kx = new Float64Array(4), ky = new Float64Array(4), knx = new Float64Array(4), kny = new Float64Array(4);
    function probe(c, x, y, a) {
      const cos = Math.cos(a), sin = Math.sin(a), hx = c.hx, hy = c.hy, soft = c.m > HEAVY;
      const solid = (t) => D[t] >= 4 && !(soft && POWDER[t]);
      qx.fill(0); qy.fill(0); qn.fill(0); qgx.fill(0); qgy.fill(0);
      let n = 0;
      for (let k = 0; k < hx.length; k++) {
        const rx = hx[k], ry = hy[k];
        const wx = x + cos * rx - sin * ry, wy = y + sin * rx + cos * ry;
        if (wy < 1) continue;                               // above the top: open sky
        const ix = wx | 0, iy = wy | 0;
        if (!(wx < 1 || ix >= W - 1 || iy >= H - 1 || solid(T[iy * W + ix]))) continue;
        const q = (rx < 0 ? 0 : 1) + (ry < 0 ? 0 : 2);
        n++; qn[q]++; qx[q] += wx; qy[q] += wy;
        for (let oy = -1; oy <= 1; oy++) {
          const ry2 = iy + oy;
          for (let ox = -1; ox <= 1; ox++) {
            if (!ox && !oy) continue;
            const rx2 = ix + ox;
            if (ry2 < 1 || (rx2 > 0 && rx2 < W - 1 && ry2 < H - 1 && !solid(T[ry2 * W + rx2]))) { qgx[q] += ox; qgy[q] += oy; }
          }
        }
      }
      return n > 0;
    }

    // The push back from what it touched, at each place it touched, worked
    // over a few times so they settle together: stops it going in, sets it
    // turning, and drags on it. Returns how hard it hit (and sets `hit`).
    function resolve(c) {
      const im = 1 / c.m, iI = 1 / c.I;
      let m = 0, worst = 0;
      for (let q = 0; q < 4; q++) {
        if (!qn[q]) continue;
        const px = qx[q] / qn[q], py = qy[q] / qn[q];
        let nx = qgx[q], ny = qgy[q], l = Math.hypot(nx, ny);
        if (l < 0.5) { nx = c.x - px; ny = c.y - py; l = Math.hypot(nx, ny); if (l < 1e-6) { nx = 0; ny = -1; l = 1; } }
        kx[m] = px; ky[m] = py; knx[m] = nx / l; kny[m] = ny / l; m++;
      }
      for (let it = 0; it < 4; it++) {
        for (let k = 0; k < m; k++) {
          const nx = knx[k], ny = kny[k], rx = kx[k] - c.x, ry = ky[k] - c.y;
          const vpx = c.vx - c.w * ry, vpy = c.vy + c.w * rx;
          const vn = vpx * nx + vpy * ny;
          if (vn >= 0) continue;
          if (it === 0 && -vn > worst) { worst = -vn; hit.x = kx[k]; hit.y = ky[k]; hit.nx = nx; hit.ny = ny; }
          const rn = rx * ny - ry * nx;
          const e = it === 0 && vn < -0.8 ? 0.15 : 0;          // a gentle touch does not bounce
          const j = -(1 + e) * vn / (im + rn * rn * iI);
          c.vx += j * nx * im; c.vy += j * ny * im; c.w += rn * j * iI;
          const tx = -ny, ty = nx;
          const ux = c.vx - c.w * ry, uy = c.vy + c.w * rx;
          const vt = ux * tx + uy * ty, rt = rx * ty - ry * tx;
          let jt = -vt / (im + rt * rt * iI);
          const lim = 0.7 * j;
          if (jt > lim) jt = lim; else if (jt < -lim) jt = -lim;
          c.vx += jt * tx * im; c.vy += jt * ty * im; c.w += rt * jt * iI;
        }
      }
      return worst;
    }

    // ---- breaking ------------------------------------------------------------------
    // It hit something at (hx, hy) at speed v. The part that struck breaks
    // off and sprays along the surface; what it hit is smashed; and if it
    // hit hard enough the rest comes apart in lumps.
    function fracture(c, hx, hy, nx, ny, v) {
      const reach = Math.min(14, (v - BREAK) * 4.5 + 1.6);
      const cos = Math.cos(c.a), sin = Math.sin(c.a);
      const bw = c.bw, bh = c.bh, kind = c.kind, paint = c.paint, back = c.back;
      let removed = 0;
      for (let ly = 0; ly < bh; ly++) {
        for (let lx = 0; lx < bw; lx++) {
          const j = ly * bw + lx, k = kind[j];
          if (!k) continue;
          const rx = lx + 0.5 - c.cx, ry = ly + 0.5 - c.cy;
          const wx = c.x + cos * rx - sin * ry, wy = c.y + sin * rx + cos * ry;
          if (Math.hypot(wx - hx, wy - hy) > reach * (0.7 + 0.6 * unit())) continue;
          if (k === STEEL && unit() < 0.7) continue;          // steel bends rather than breaks
          const pvx = c.vx - c.w * (wy - c.y), pvy = c.vy + c.w * (wx - c.x);
          const vn = pvx * nx + pvy * ny;
          const ox = (pvx - vn * nx) * 0.55 - nx * vn * (0.1 + 0.3 * unit()) + (unit() - 0.5) * v * 0.7;
          const oy = (pvy - vn * ny) * 0.55 - ny * vn * (0.1 + 0.3 * unit()) + (unit() - 0.5) * v * 0.5 - 0.25;
          sim.emit(wx, wy, ox, oy, LANDS[k] || RUBBLE, k === EMBER ? PAL.CHAR + (rand() & 3) : paint[j], 0, k === EMBER ? sim.HOT : 0);
          kind[j] = 0; back[j] = 0;
          removed++;
        }
      }
      smash(hx, hy, nx, ny, v, c.m);
      puff(hx, hy, Math.min(40, removed + ((v * 4) | 0)));
      world.people.crush(hx, hy, reach + 3, c.vx, c.vy);
      // A big piece is weak for its size: a whole building coming down hard
      // breaks into lumps about a room across; a small lump only when it is
      // thrown hard.
      const n = c.n + removed, shatter = Math.max(BREAK + 0.05, SHATTER * Math.sqrt(80 / Math.max(80, n)));
      split(c, v > shatter ? Math.max(5, Math.min(18, Math.round(Math.sqrt(n) * 0.8 / v))) : 0);
    }

    // What it hit takes damage too: glass breaks, and anything not hard
    // enough is knocked out and thrown back up. A heavy piece hits harder
    // than a light one at the same speed.
    function smash(hx, hy, nx, ny, v, m) {
      const heft = Math.min(1.4, Math.sqrt(m / 120));
      const r = Math.min(7, (v - BREAK) * 2.2 * heft + 1), force = (v - BREAK) * 42 * heft;
      const cx = hx - nx * 1.2, cy = hy - ny * 1.2;
      const x0 = Math.max(1, Math.floor(cx - r)), x1 = Math.min(W - 2, Math.ceil(cx + r));
      const y0 = Math.max(1, Math.floor(cy - r)), y1 = Math.min(H - 2, Math.ceil(cy + r));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
          if (dx * dx + dy * dy > r * r) continue;
          const i = y * W + x, t = T[i];
          if (t === GLASS) sim.shatter(i, -nx * v, -ny * v);
          else if ((STRUCT[t] || (t === GROUND && v > 3.2)) && unit() * HARD[t] < force) {
            sim.chip(i, nx * v * 2 + (unit() - 0.5) * v * 2, ny * v * 2 - unit() * v);
          }
        }
      }
    }

    // A cloud of dust where something came down.
    function puff(x, y, n) {
      for (let k = 0; k < n; k++) {
        const qx = (x + (unit() - 0.5) * 9) | 0, qy = (y - unit() * 6) | 0;
        if (qx < 1 || qy < 1 || qx >= W - 1 || qy >= H - 1) continue;
        const i = qy * W + qx;
        if (T[i] === EMPTY) sim.gas(i, DUST, 30 + (rand() & 63));
      }
    }

    // What is left of a piece after a hit: still one piece, or several
    // (it broke through), or many lumps about `pitch` across (it shattered).
    function split(c, pitch) {
      const bw = c.bw, bh = c.bh, kind = c.kind, size = bw * bh;
      const lab = new Int32Array(size).fill(-1);
      const groups = [], stack = [];
      const salt2 = salt++;
      for (let s = 0; s < size; s++) {
        if (!kind[s] || lab[s] >= 0) continue;
        const key = pitch ? P.lump(s % bw, (s / bw) | 0, pitch, salt2) : 0;
        const g = [];
        lab[s] = groups.length;
        stack.push(s);
        while (stack.length) {
          const j = stack.pop();
          g.push(j);
          const lx = j % bw, ly = (j / bw) | 0;
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              const qx = lx + ox, qy = ly + oy;
              if (qx < 0 || qy < 0 || qx >= bw || qy >= bh) continue;
              const q = qy * bw + qx;
              if (!kind[q] || lab[q] >= 0) continue;
              if (pitch && P.lump(qx, qy, pitch, salt2) !== key) continue;
              lab[q] = groups.length;
              stack.push(q);
            }
          }
        }
        groups.push(g);
      }
      if (!groups.length) { c.dead = true; return; }
      if (groups.length === 1) {
        if (groups[0].length < 4) { for (const j of groups[0]) debris(c, j); c.dead = true; } else recenter(c);
        return;
      }
      for (const g of groups) {
        if (g.length < 4) { for (const j of g) debris(c, j); continue; }
        child(c, g);
      }
      c.dead = true;
    }

    // The piece lost some cells but is still one piece: its centre has moved
    // within it, so move it in the world to match, at the speed that point had.
    function recenter(c) {
      const ocx = c.cx, ocy = c.cy;
      if (!shape(c)) { c.dead = true; return; }
      const dx = c.cx - ocx, dy = c.cy - ocy;
      const cos = Math.cos(c.a), sin = Math.sin(c.a);
      const wx = cos * dx - sin * dy, wy = sin * dx + cos * dy;
      c.x += wx; c.y += wy;
      c.vx -= c.w * wy; c.vy += c.w * wx;
    }

    // A new piece from some of the cells of another.
    function child(c, g) {
      if (list.length >= MAX) { for (const j of g) debris(c, j); return; }
      let lx0 = c.bw, ly0 = c.bh, lx1 = -1, ly1 = -1;
      for (const j of g) {
        const lx = j % c.bw, ly = (j / c.bw) | 0;
        if (lx < lx0) lx0 = lx;
        if (lx > lx1) lx1 = lx;
        if (ly < ly0) ly0 = ly;
        if (ly > ly1) ly1 = ly;
      }
      const bw = lx1 - lx0 + 1, bh = ly1 - ly0 + 1, size = bw * bh;
      const kind = new Uint8Array(size), paint = new Uint16Array(size), aux = new Uint8Array(size), back = new Uint16Array(size);
      for (const j of g) {
        const q = (((j / c.bw) | 0) - ly0) * bw + (j % c.bw - lx0);
        kind[q] = c.kind[j]; paint[q] = c.paint[j]; aux[q] = c.aux[j]; back[q] = c.back[j];
      }
      // The back wall inside its outline goes with it (each bit to one piece only).
      for (let ly = ly0; ly <= ly1; ly++) {
        for (let lx = lx0; lx <= lx1; lx++) {
          const j = ly * c.bw + lx;
          if (!c.kind[j] && c.back[j]) { back[(ly - ly0) * bw + (lx - lx0)] = c.back[j]; c.back[j] = 0; }
        }
      }
      const n = { bw, bh, kind, paint, aux, back, x: 0, y: 0, a: c.a, vx: 0, vy: 0, w: c.w,
        gen: c.gen, rest: 0, age: 0, dead: false };
      if (!shape(n)) return;
      const rx = lx0 + n.cx - c.cx, ry = ly0 + n.cy - c.cy;
      const cos = Math.cos(c.a), sin = Math.sin(c.a);
      const wx = cos * rx - sin * ry, wy = sin * rx + cos * ry;
      n.x = c.x + wx; n.y = c.y + wy;
      n.vx = c.vx - c.w * wy + (unit() - 0.5) * 0.3;        // breaking apart, they push off each other a little
      n.vy = c.vy + c.w * wx - unit() * 0.2;
      n.w += (unit() - 0.5) * 0.08;
      list.push(n);
    }

    // One cell of a piece flies off as a grain, at the speed that point was moving.
    function debris(c, j) {
      const k = c.kind[j];
      if (!k) return;
      const lx = j % c.bw, ly = (j / c.bw) | 0;
      const rx = lx + 0.5 - c.cx, ry = ly + 0.5 - c.cy;
      const cos = Math.cos(c.a), sin = Math.sin(c.a);
      const ox = cos * rx - sin * ry, oy = sin * rx + cos * ry;
      sim.emit(c.x + ox, c.y + oy, c.vx - c.w * oy + (unit() - 0.5) * 0.4, c.vy + c.w * ox - unit() * 0.3,
        LANDS[k] || RUBBLE, k === EMBER ? PAL.CHAR + (rand() & 3) : c.paint[j], 0, k === EMBER ? sim.HOT : 0);
    }

    // ---- coming to rest -------------------------------------------------------------
    // Back into the grid where it lies, cell by cell, at whatever angle it
    // ended up. A big piece goes back in as what it was (a fallen wall is
    // still a wall, and can fall again), with its wallpaper; a small one as
    // rubble. Wallpaper with no room left round it is cleared (struct.js).
    function stamp(c) {
      const cos = Math.cos(c.a), sin = Math.sin(c.a), ext = c.R + 1;
      const xa = Math.max(1, Math.floor(c.x - ext)), xb = Math.min(W - 2, Math.ceil(c.x + ext));
      const ya = Math.max(1, Math.floor(c.y - ext)), yb = Math.min(H - 2, Math.ceil(c.y + ext));
      const keep = c.n >= BIG, bw = c.bw, bh = c.bh, kind = c.kind;
      for (let gy = ya; gy <= yb; gy++) {
        const dy = gy + 0.5 - c.y;
        let lx = cos * (xa + 0.5 - c.x) + sin * dy + c.cx, ly = -sin * (xa + 0.5 - c.x) + cos * dy + c.cy;
        for (let gx = xa; gx <= xb; gx++, lx += cos, ly -= sin) {
          if (lx < 0 || ly < 0 || lx >= bw || ly >= bh) continue;
          const j = (ly | 0) * bw + (lx | 0), k = kind[j], g = gy * W + gx;
          if (k) {
            if (D[T[g]] >= 4) continue;
            const t = keep ? k : (LANDS[k] || RUBBLE);
            T[g] = t; C[g] = c.paint[j]; A[g] = keep ? c.aux[j] : 0; DM[g] = 0; GEN[g] = c.gen; S[g] = 0;
            if (!keep && k === EMBER) C[g] = PAL.CHAR + (rand() & 3);
            if (STRUCT[t]) sim.touch(g);
          } else if (keep && c.back[j] && T[g] === EMPTY && !B[g]) B[g] = c.back[j];
        }
      }
      world.struct.decayBox(xa, ya, xb, yb);
    }

    // ---- drawing -------------------------------------------------------------------
    function render(out) {
      for (const c of list) {
        const cos = Math.cos(c.a), sin = Math.sin(c.a), ext = c.R + 1;
        const xa = Math.max(0, Math.floor(c.x - ext)), xb = Math.min(W - 1, Math.ceil(c.x + ext));
        const ya = Math.max(0, Math.floor(c.y - ext)), yb = Math.min(H - 1, Math.ceil(c.y + ext));
        const bw = c.bw, bh = c.bh, kind = c.kind, paint = c.paint, back = c.back;
        for (let gy = ya; gy <= yb; gy++) {
          const dy = gy + 0.5 - c.y;
          let lx = cos * (xa + 0.5 - c.x) + sin * dy + c.cx, ly = -sin * (xa + 0.5 - c.x) + cos * dy + c.cy;
          for (let gx = xa; gx <= xb; gx++, lx += cos, ly -= sin) {
            if (lx < 0 || ly < 0 || lx >= bw || ly >= bh) continue;
            const j = (ly | 0) * bw + (lx | 0), g = gy * W + gx;
            if (kind[j]) { if (D[T[g]] < 4) out[g] = PAINT[paint[j]]; }
            else if (back[j] && T[g] === EMPTY) out[g] = PAINT[back[j]];
          }
        }
      }
    }

    // The piece, if any, that is moving fast through the point (x, y).
    function at(x, y) {
      for (const c of list) {
        if (c.vx * c.vx + c.vy * c.vy < 0.5) continue;
        const dx = x - c.x, dy = y - c.y;
        if (dx * dx + dy * dy > c.R * c.R) continue;
        const cos = Math.cos(c.a), sin = Math.sin(c.a);
        const lx = cos * dx + sin * dy + c.cx, ly = -sin * dx + cos * dy + c.cy;
        if (lx < 0 || ly < 0 || lx >= c.bw || ly >= c.bh) continue;
        if (c.kind[(ly | 0) * c.bw + (lx | 0)]) return c;
      }
      return null;
    }

    return { list, make, step, render, push, at, clear() { list.length = 0; } };
  };
})();
