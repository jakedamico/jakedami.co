// What holds what up, worked out again whenever something built changes.
//
// Three tests, from the ground up:
//   Reach. Everything built has to be within reach of something that stands
//     on the ground, each step sideways costing what that cell is made of
//     (SPAN in kinds.js). A wooden floor reaches 21 cells out from a wall;
//     blow the wall away and the far end of the floor reaches nothing.
//   Load. At every height, what carries the weight above (walls, columns,
//     doors in walls) must be strong enough for all of it, and the weight
//     has to sit over them. Cut most of the way through a tower and it gives
//     way there; take one side away and the rest tips over.
//   Whatever is left over (cut off, out of reach, given way) comes down as
//     pieces (chunks.js).
// It also clears the back wall from wherever the building round it has gone.
(function () {
  'use strict';
  const P = window.Powder;
  const K = P.K, KIND = P.KIND;
  const { EDGE, GROUND, RUBBLE, EMBER } = K;
  const STRUCT = KIND.STRUCT, POWDER = KIND.POWDER, MASS = KIND.MASS, BEAR = KIND.BEAR, SPAN = KIND.SPAN;

  const LIMIT = 80;        // how far anything may reach (see SPAN in kinds.js)
  const HANG = 3;          // what hanging one cell under something costs
  const COLUMN = 1000;     // cells this strong, in runs at least 3 tall, are what a building stands on
  const FAR = 255;

  P.Struct = function (world) {
    const sim = world.sim, W = sim.W, H = sim.H, N = W * H;
    const T = sim.T, C = sim.C, B = sim.B, DM = sim.DM;
    const NB8 = sim.NB8;
    const dist = new Uint8Array(N);
    const lbl = new Int32Array(N);
    const seen = new Uint8Array(N);
    const stack = new Int32Array(N);
    const cells = new Int32Array(N);
    const group = new Int32Array(N);
    const buckets = [];
    for (let d = 0; d <= LIMIT; d++) buckets.push([]);
    const rMass = new Float64Array(H), rMom = new Float64Array(H), rStr = new Float64Array(H);
    const rLo = new Int32Array(H), rHi = new Int32Array(H), rCol = new Float64Array(H);
    let xa = 1, xb = W - 2;               // the columns being worked on (see window())
    const decay = { x0: W, y0: H, x1: -1, y1: -1 };
    const tips = [];
    const stats = { runs: 0, ms: 0, last: 0, pieces: 0, cuts: 0 };

    // Stands on the ground: directly, or on a heap that goes all the way down.
    function grounded(i) {
      let j = i + W, t = T[j];
      if (t === GROUND || t === EDGE) return true;
      if (!POWDER[t]) return false;
      while (POWDER[T[j]]) j += W;
      t = T[j];
      return t === GROUND || t === EDGE;
    }

    // ---- reach -------------------------------------------------------------------
    // Cheapest way from the ground to every built cell: up is free (a thing
    // resting on another is held as well as it is, through a heap too),
    // sideways costs what the next cell is made of, more if it is cracked,
    // and hanging underneath costs HANG. Cells it cannot reach within LIMIT
    // keep dist FAR.
    function reach() {
      let n = 0;
      for (let y = 1; y < H - 1; y++) {
        const row = y * W;
        dist.fill(FAR, row + xa, row + xb + 1);
        for (let i = row + xa; i <= row + xb; i++) {
          if (!STRUCT[T[i]]) continue;
          cells[n++] = i;
          if (grounded(i)) { dist[i] = 0; buckets[0].push(i); }
        }
      }
      for (let d = 0; d <= LIMIT; d++) {
        const q = buckets[d];
        while (q.length) {
          const i = q.pop();
          if (dist[i] !== d) continue;
          let u = i - W;
          while (POWDER[T[u]]) u -= W;
          if (STRUCT[T[u]] && d < dist[u]) { dist[u] = d; q.push(u); }
          let j = i - 1, t = T[j];
          if (STRUCT[t]) {
            const e = d + SPAN[t] + (DM[j] >> 5);
            if (e <= LIMIT && e < dist[j]) { dist[j] = e; buckets[e].push(j); }
          }
          j = i + 1; t = T[j];
          if (STRUCT[t]) {
            const e = d + SPAN[t] + (DM[j] >> 5);
            if (e <= LIMIT && e < dist[j]) { dist[j] = e; buckets[e].push(j); }
          }
          j = i + W;
          if (STRUCT[T[j]]) {
            const e = d + HANG;
            if (e <= LIMIT && e < dist[j]) { dist[j] = e; buckets[e].push(j); }
          }
        }
      }
      return n;
    }

    // ---- load ----------------------------------------------------------------------
    // Each standing building (a connected group) is checked row by row.
    // Returns how many gave way.
    function load(n) {
      for (let y = 1; y < H - 1; y++) lbl.fill(0, y * W + xa, y * W + xb + 1);
      let comp = 0, cuts = 0;
      for (let k = 0; k < n; k++) {
        const s = cells[k];
        if (lbl[s] || dist[s] === FAR || !STRUCT[T[s]]) continue;
        comp++;
        let sp = 0, m = 0, ymin = H, ymax = 0;
        lbl[s] = comp;
        stack[sp++] = s;
        while (sp) {
          const i = stack[--sp];
          group[m++] = i;
          const y = (i / W) | 0;
          if (y < ymin) ymin = y;
          if (y > ymax) ymax = y;
          let j = i - W;
          if (!lbl[j] && STRUCT[T[j]] && dist[j] !== FAR) { lbl[j] = comp; stack[sp++] = j; }
          j = i + W;
          if (!lbl[j] && STRUCT[T[j]] && dist[j] !== FAR) { lbl[j] = comp; stack[sp++] = j; }
          j = i - 1;
          if (!lbl[j] && STRUCT[T[j]] && dist[j] !== FAR) { lbl[j] = comp; stack[sp++] = j; }
          j = i + 1;
          if (!lbl[j] && STRUCT[T[j]] && dist[j] !== FAR) { lbl[j] = comp; stack[sp++] = j; }
        }
        if (m > 12) cuts += check(comp, m, ymin, ymax);
      }
      return cuts;
    }

    function check(comp, m, ymin, ymax) {
      for (let y = ymin; y <= ymax; y++) { rMass[y] = 0; rMom[y] = 0; rStr[y] = 0; rLo[y] = W; rHi[y] = -1; rCol[y] = 0; }
      let topM = 0, topX = 0;
      for (let k = 0; k < m; k++) {
        const i = group[k], t = T[i], x = i % W, y = (i / W) | 0, cx = x + 0.5;
        const mm = MASS[t];
        rMass[y] += mm; rMom[y] += mm * cx;
        // A heap resting on it weighs on it too.
        let u = i - W;
        while (POWDER[T[u]]) {
          const uy = (u / W) | 0, um = MASS[T[u]];
          if (uy >= ymin) { rMass[uy] += um; rMom[uy] += um * cx; } else { topM += um; topX += um * cx; }
          u -= W;
        }
        // Does it carry what is above it?
        const up = i - W;
        if (lbl[up] !== comp || !BEAR[t]) continue;
        rStr[y] += BEAR[t] * (1 - DM[i] / 320);
        // A column: a strong cell in a run of at least three (this one, the
        // one above, and the one above that or below it).
        const dn = i + W;
        if (BEAR[t] >= COLUMN && BEAR[T[up]] >= COLUMN &&
          ((lbl[up - W] === comp && BEAR[T[up - W]] >= COLUMN) || (lbl[dn] === comp && BEAR[T[dn]] >= COLUMN))) {
          if (x < rLo[y]) rLo[y] = x;
          if (x > rHi[y]) rHi[y] = x;
          rCol[y] += BEAR[t];
        }
      }
      // From the top down, the weight above each row against what it stands
      // on. A hole a few rows tall does not cut a wall: seen side on, the
      // wall stands for a whole wall in depth, and the floors bridge it. So
      // each row is judged on the best of the two rows either side of it.
      // And the weight only has to sit over the columns where the columns
      // are what carries it (not, say, in a water tank on legs).
      let M = topM, MX = topX, fail = -1, lean = 0;
      for (let y = ymin; y <= ymax; y++) {
        if (y > ymin && M > 8) {
          let str = 0, lo = W, hi = -1, col = 0;
          for (let v = Math.max(ymin + 1, y - 2); v <= Math.min(ymax, y + 2); v++) {
            if (rStr[v] > str) str = rStr[v];
            if (rCol[v] > col) { col = rCol[v]; }
            if (rLo[v] < lo) lo = rLo[v];
            if (rHi[v] > hi) hi = rHi[v];
          }
          if (str < M) { fail = y; lean = 0; }
          else if (M > 30 && rLo[y] <= rHi[y] && rCol[y] >= 0.6 * rStr[y]) {
            const cx = MX / M;
            if (cx < lo - 1.5) { fail = y; lean = -1; } else if (cx > hi + 2.5) { fail = y; lean = 1; }
          }
        }
        M += rMass[y]; MX += rMom[y];
      }
      if (fail < 0) return 0;
      // It gives way at the lowest row that fails: every joint between that
      // row and what is above it snaps (the pieces fly out a little), and
      // what is above comes down.
      let x0 = W, x1 = 0;
      for (let k = 0; k < m; k++) {
        const i = group[k];
        if (((i / W) | 0) !== fail || lbl[i - W] !== comp) continue;
        const x = i % W;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        sim.chip(i, (sim.unit() - 0.5) * 3, -0.5 - sim.unit());
      }
      // Whatever comes away from above this row was leaning: it should start to tip that way.
      if (lean) tips.push({ x0, x1, y: fail, lean });
      stats.cuts++;
      return 1;
    }

    // ---- letting go ------------------------------------------------------------------
    // Every group of built cells that nothing reaches comes down as a piece.
    function detach(n) {
      for (let y = 1; y < H - 1; y++) seen.fill(0, y * W + xa, y * W + xb + 1);
      let made = 0;
      for (let k = 0; k < n; k++) {
        const s = cells[k];
        if (seen[s] || dist[s] !== FAR || !STRUCT[T[s]]) continue;
        let sp = 0, m = 0;
        seen[s] = 1;
        stack[sp++] = s;
        while (sp) {
          const i = stack[--sp];
          group[m++] = i;
          for (let o = 0; o < 8; o++) {
            const j = i + NB8[o];
            if (!seen[j] && STRUCT[T[j]] && dist[j] === FAR) { seen[j] = 1; stack[sp++] = j; }
          }
        }
        let tip = 0;
        if (tips.length) {
          let gx0 = W, gx1 = 0, gy1 = 0;
          for (let q = 0; q < m; q++) { const x = group[q] % W, y = (group[q] / W) | 0; if (x < gx0) gx0 = x; if (x > gx1) gx1 = x; if (y > gy1) gy1 = y; }
          for (const t of tips) if (gy1 <= t.y && gy1 >= t.y - 3 && gx1 >= t.x0 && gx0 <= t.x1) tip = t.lean;
        }
        if (m < 4 || !world.chunks.make(group, m, undefined, undefined, undefined, tip)) crumble(m);
        made++;
      }
      return made;
    }

    // Too small (or too often fallen) to be a piece: it drops as rubble.
    function crumble(m) {
      for (let k = 0; k < m; k++) {
        const i = group[k];
        if (T[i] === EMBER) sim.fire(i, 10 + (sim.rand() & 15));
        else { T[i] = RUBBLE; DM[i] = 0; }
      }
    }

    // ---- the back wall -----------------------------------------------------------------
    function decayBox(x0, y0, x1, y1) {
      if (x0 < decay.x0) decay.x0 = x0;
      if (y0 < decay.y0) decay.y0 = y0;
      if (x1 > decay.x1) decay.x1 = x1;
      if (y1 > decay.y1) decay.y1 = y1;
    }

    // Is the room round (x, y) still there: a floor and a ceiling within a
    // storey of it, or walls close by on both sides?
    function enclosed(x, y) {
      let u = false, d = false;
      for (let k = 1; k <= 11 && y - k >= 0; k++) if (STRUCT[T[(y - k) * W + x]]) { u = true; break; }
      if (u) for (let k = 1; k <= 11 && y + k < H; k++) if (STRUCT[T[(y + k) * W + x]]) { d = true; break; }
      if (u && d) return true;
      const row = y * W;
      let l = false, r = false;
      for (let k = 1; k <= 22 && x - k >= 0; k++) if (STRUCT[T[row + x - k]]) { l = true; break; }
      if (l) for (let k = 1; k <= 22 && x + k < W; k++) if (STRUCT[T[row + x + k]]) { r = true; break; }
      return l && r;
    }

    // Wallpaper with nothing left round it comes away in flakes.
    function decayBack() {
      if (decay.x1 < decay.x0) return;
      const x0 = Math.max(1, decay.x0), x1 = Math.min(W - 2, decay.x1);
      const y0 = Math.max(1, decay.y0), y1 = Math.min(H - 2, decay.y1);
      decay.x0 = W; decay.y0 = H; decay.x1 = -1; decay.y1 = -1;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * W + x;
          if (!B[i] || STRUCT[T[i]] || enclosed(x, y)) continue;
          if ((sim.rand() & 7) === 0) sim.emit(x + 0.5, y + 0.5, (sim.unit() - 0.5) * 0.3, 0, RUBBLE, B[i], 0, 0);
          B[i] = 0;
        }
      }
    }

    // Only the columns that matter: those that changed, widened each way to
    // the nearest column with nothing built in it, so every building that
    // changed is looked at whole and nothing else is.
    function window() {
      const ch = sim.changed;
      const empty = (x) => {
        for (let i = W + x; i < N - W; i += W) if (STRUCT[T[i]]) return false;
        return true;
      };
      xa = Math.max(1, Math.min(ch.x0, W - 2));
      xb = Math.min(W - 2, Math.max(ch.x1, xa));
      while (xa > 1 && !empty(xa - 1)) xa--;
      while (xb < W - 2 && !empty(xb + 1)) xb++;
      xa = Math.max(1, xa - 1); xb = Math.min(W - 2, xb + 1);
    }

    function analyze() {
      const t0 = performance.now();
      window();
      let n = reach();
      for (let round = 0; round < 3 && load(n); round++) n = reach();
      stats.pieces += detach(n);
      tips.length = 0;
      decayBack();
      const ch = sim.changed;
      ch.any = false; ch.x0 = W; ch.y0 = H; ch.x1 = -1; ch.y1 = -1;
      stats.runs++;
      stats.last = performance.now() - t0;
      stats.ms += stats.last;
    }

    return { analyze, decayBox, stats, now: false };
  };
})();
