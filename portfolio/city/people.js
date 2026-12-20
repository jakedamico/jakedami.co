// People: small figures who walk the floors and the street, go up and down
// the stairs, and react to what happens round them.
//
// They are drawn over the grid, not made of it. They stand on anything
// solid, walk in front of furniture, doors, pillars and stairs, step up and
// down small heaps, and turn round at walls and drops. A stair is a path
// they follow from one end to the other. They run from blasts and fire,
// and can be thrown, knocked flat and set alight. Cartoon rules: nobody
// dies. They get up, sooty, and run.
(function () {
  'use strict';
  const P = window.Powder;
  const K = P.K, KIND = P.KIND, hex = P.colors.hex;
  const { FIRE, EMBER, WATER, EMPTY } = K;
  const D = KIND.D, WALL = KIND.WALL;

  const SKIN = ['#f1c7a1', '#e2ae80', '#c68c5f', '#9a6440', '#70482f', '#f7dcc2'].map((h) => hex(h));
  const HAIR = ['#2b1d16', '#5c3721', '#a8743a', '#1e1e26', '#8b3a22', '#d9d2c4', '#e6bc5c'].map((h) => hex(h));
  const SHIRT = ['#ff5d5d', '#ffd23f', '#3fd0ff', '#ff79d2', '#7cf07a', '#ffffff', '#ff9a3d', '#a98bff',
    '#2fbf8a', '#4a7dff'].map((h) => hex(h));
  const PANTS = ['#2b3a67', '#22222c', '#5a4632', '#4a4f5a', '#a08a5a', '#6b2f3f', '#2f5a4a'].map((h) => hex(h));
  const SOOT = [0, hex('#141213'), hex('#3b3330'), hex('#2a2524'), hex('#2a2524')];
  const FLAMES = ['#fff0a0', '#ffc23a', '#ff7a1a', '#ff4a10'].map((h) => hex(h, 0xfe));

  // Sprites, 3 wide and 7 tall, head first. 1 hair, 2 skin, 3 shirt, 4 trousers.
  const STAND = [0, 1, 0, 0, 2, 0, 3, 3, 3, 2, 3, 2, 0, 3, 0, 0, 4, 0, 4, 0, 4];
  const STRIDE = [0, 1, 0, 0, 2, 0, 3, 3, 3, 2, 3, 2, 0, 3, 0, 0, 4, 0, 0, 4, 0];
  const ALARM = [2, 1, 2, 3, 2, 3, 0, 3, 0, 0, 3, 0, 0, 3, 0, 0, 4, 0, 4, 0, 4];
  const ALARM2 = [2, 1, 2, 3, 2, 3, 0, 3, 0, 0, 3, 0, 0, 3, 0, 0, 4, 0, 0, 4, 0];

  const WALK = 0, IDLE = 1, AIR = 2, DOWN = 3, STAIRS = 4;
  const G = 0.09, PACE = 0.2, RUN = 0.55;

  P.People = function (world) {
    const sim = world.sim, W = sim.W, H = sim.H, T = sim.T;
    const unit = sim.unit, rand = sim.rand;
    const list = [];
    const ends = new Map();         // stair ends, by the cell a person stands in to get on
    const pick = (a) => a[rand() % a.length];

    const solid = (x, y) => y >= H - 1 || D[T[y * W + x]] >= 4;
    const free = (x, y) => y > 1 && !WALL[T[y * W + x]] && !WALL[T[(y - 1) * W + x]];

    function add(x, y) {
      const p = { x: x + 0.5, y, fy: y, vx: 0, vy: 0, dir: rand() & 1 ? 1 : -1, mode: WALK,
        t: 60 + rand() % 240, panic: 0, burn: 0, soot: false, ang: 0, spin: 0, step: 0,
        pace: 0.8 + unit() * 0.45, id: list.length, stair: null, k: 0, sd: 0, wait: 0,
        look: [0, pick(HAIR), pick(SKIN), pick(SHIRT), pick(PANTS)] };
      list.push(p);
      return p;
    }

    // A stair from (x0, y0), the feet of someone at its foot, rising `n`
    // cells one cell sideways (dir) for each cell up.
    function addStair(x0, y0, dir, n) {
      const s = { x0, y0, dir, n };
      ends.set(y0 * W + x0, { s, k: 0 });
      ends.set((y0 - n) * W + x0 + dir * n, { s, k: n });
      return s;
    }

    // ---- moving ---------------------------------------------------------------------
    function step() {
      const f = sim.frame;
      for (const p of list) {
        if (p.burn > 0) burning(p);
        if (p.panic > 0) p.panic--;
        if (p.mode === AIR) { fly(p); continue; }
        const cx = Math.floor(p.x);
        if (cx < 1 || cx >= W - 1 || p.y >= H - 1) { p.mode = AIR; continue; }
        if (p.mode === STAIRS) { climb(p); continue; }
        // Something fast going past knocks them flying.
        if ((f + p.id) % 3 === 0) {
          const c = world.chunks.at(p.x, p.y - 3);
          if (c) { knock(p, c.vx * 0.7, c.vy * 0.7 - 0.8); continue; }
        }
        if (!solid(cx - 1, p.y + 1) && !solid(cx, p.y + 1) && !solid(cx + 1, p.y + 1)) {
          p.mode = AIR; p.fy = p.y; p.vy = 0; p.vx = p.dir * (p.panic ? RUN : PACE) * 0.6;
          continue;
        }
        unbury(p);
        if ((f + p.id) % 6 === 0) senses(p);
        if (p.mode === DOWN) {
          if (--p.t <= 0) { p.mode = WALK; p.t = 100; p.panic = Math.max(p.panic, 240); }
          continue;
        }
        if (p.mode === IDLE && !p.panic) {
          if (--p.t <= 0) { p.mode = WALK; p.t = 80 + rand() % 260; if (rand() % 5 < 2) p.dir = -p.dir; }
          continue;
        }
        p.mode = WALK;
        if (!p.panic && --p.t <= 0) { p.mode = IDLE; p.t = 40 + rand() % 160; continue; }
        walk(p, (p.panic ? RUN : PACE) * p.pace);
      }
    }

    function walk(p, speed) {
      const nx = p.x + p.dir * speed;
      const ncx = Math.floor(nx);
      if (ncx !== Math.floor(p.x)) {
        if (ncx < 2 || ncx > W - 3) { p.dir = -p.dir; return; }
        const y = p.y;
        let ny = -1;
        if (free(ncx, y)) ny = y;
        else if (free(ncx, y - 1) && solid(ncx, y)) ny = y - 1;           // a step up
        else if (free(ncx, y - 2) && solid(ncx, y - 1)) ny = y - 2;       // a big step, over rubble
        if (ny < 0) { p.dir = -p.dir; return; }
        if (!solid(ncx, ny + 1)) {
          if (solid(ncx, ny + 2) && free(ncx, ny + 1)) ny += 1;           // a step down
          else if (solid(ncx, ny + 3) && free(ncx, ny + 2)) ny += 2;
          else if (p.panic && unit() < 0.04) {                            // in a panic, they jump
            p.x = nx; p.mode = AIR; p.fy = y; p.vx = p.dir * speed; p.vy = -0.6;
            return;
          } else { p.dir = -p.dir; return; }
        }
        p.y = ny;
        // At either end of a stair, heading the way it goes (towards the
        // wall it starts from): up or down they go, about half the time.
        const e = ends.get(ny * W + ncx);
        if (e && p.dir === -e.s.dir && p.wait <= 0 && (p.panic || (rand() & 1))) {
          p.mode = STAIRS; p.stair = e.s; p.k = e.k; p.sd = e.k ? -1 : 1;
          p.x = ncx + 0.5;
          return;
        }
        if (p.wait > 0) p.wait--;
      }
      p.x = nx;
      p.step += speed;
    }

    // Following a stair, a cell up (or down) for each cell along.
    function climb(p) {
      const s = p.stair;
      p.k += p.sd * (p.panic ? RUN : PACE) * p.pace * 0.8;
      p.step += PACE;
      const k = Math.max(0, Math.min(s.n, p.k));
      p.x = s.x0 + s.dir * k + 0.5;
      p.y = s.y0 - Math.round(k);
      if (p.k <= 0 || p.k >= s.n) {
        p.mode = WALK; p.dir = s.dir; p.wait = 3; p.t = 60 + rand() % 200;
        p.x = s.x0 + s.dir * (p.k <= 0 ? 0 : s.n) + 0.5;
        p.y = s.y0 - (p.k <= 0 ? 0 : s.n);
        return;
      }
      // The stair has gone from under them.
      const cx = Math.floor(p.x);
      if (!solid(cx, p.y + 1) && !solid(cx - 1, p.y + 1) && !solid(cx + 1, p.y + 1)) {
        p.mode = AIR; p.fy = p.y; p.vx = 0; p.vy = 0;
      }
    }

    // Thrown, falling or jumping: a body in the air, tumbling if it was thrown.
    function fly(p) {
      p.vy = Math.min(6, p.vy + G);
      p.vx *= 0.995;
      p.ang += p.spin;
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(p.vx), Math.abs(p.vy)) / 0.8));
      for (let s = 0; s < n; s++) {
        const nx = p.x + p.vx / n, ny = p.fy + p.vy / n;
        const cx = Math.floor(nx), cy = Math.floor(ny);
        if (cx < 1 || cx > W - 2) { p.vx = -p.vx * 0.4; break; }
        if (cy >= H - 2) { landed(p, H - 3); return; }
        if (cy > 4 && WALL[T[(cy - 3) * W + cx]]) { p.vx = -p.vx * 0.3; break; }     // hits a wall
        if (p.vy < 0 && cy > 8 && WALL[T[(cy - 6) * W + cx]]) { p.vy = 0; break; }   // hits a ceiling
        if (p.vy >= 0 && cy >= 1 && solid(cx, cy + 1)) { p.x = nx; landed(p, cy); return; }
        p.x = nx; p.fy = ny;
      }
      if (p.fy > H) p.fy = H - 3;
    }

    function landed(p, y) {
      const hard = p.vy > 2.4 || p.spin;
      p.y = Math.max(2, y); p.fy = p.y; p.vx = 0; p.vy = 0; p.ang = 0; p.spin = 0;
      if (hard) { p.mode = DOWN; p.t = 50 + rand() % 90; } else p.mode = WALK;
      unbury(p);
    }

    // Something solid on top of them (a heap landed on them): they climb out.
    function unbury(p) {
      const cx = Math.floor(p.x);
      if (free(cx, p.y)) return;
      for (let k = 1; k < 40 && p.y - k > 2; k++) {
        if (free(cx, p.y - k)) { p.y -= k; p.fy = p.y; return; }
      }
    }

    function knock(p, vx, vy) {
      p.mode = AIR; p.fy = p.y; p.vx = vx; p.vy = vy;
      p.spin = (unit() - 0.5) * 0.5 || 0.1;
      p.panic = 360 + rand() % 300;
    }

    // Every few ticks: are they on fire, in water, or walking into flames?
    function senses(p) {
      const cx = Math.floor(p.x);
      for (let r = 0; r < 7; r++) {
        const t = T[(p.y - r) * W + cx];
        if (t === WATER) { if (p.burn) { p.burn = 0; p.soot = true; } break; }
        if ((t === FIRE || t === EMBER) && !p.burn) { p.burn = 140 + rand() % 120; p.panic = 420; p.dir = -p.dir; break; }
      }
      for (let a = 2; a <= 7; a++) {
        const x = cx + p.dir * a;
        if (x < 1 || x >= W - 1) break;
        const t = T[(p.y - 3) * W + x], u = T[p.y * W + x];
        if (t === FIRE || t === EMBER || u === FIRE || u === EMBER) {
          p.dir = -p.dir; p.panic = Math.max(p.panic, 260);
          if (p.mode === IDLE) p.mode = WALK;
          break;
        }
      }
    }

    // On fire: flames come off their head, and they can set alight what
    // they run past. Then it goes out and leaves them black.
    function burning(p) {
      p.burn--;
      if (p.burn === 0) { p.soot = true; return; }
      p.panic = Math.max(p.panic, 60);
      const cx = Math.floor(p.x), hy = (p.mode === AIR ? Math.floor(p.fy) : p.y) - 7;
      if (hy > 1 && hy < H - 1 && (rand() & 3) === 0) {
        const i = hy * W + cx;
        if (T[i] === EMPTY) sim.fire(i, 6 + (rand() & 7));
      }
    }

    // ---- reacting ------------------------------------------------------------------------
    // A blast of radius R at (x, y): close by, they are thrown (and maybe set
    // alight); further out they run from it.
    function blast(x, y, R, power) {
      for (const p of list) {
        const py = (p.mode === AIR ? p.fy : p.y) - 3;
        const dx = p.x - x, dy = py - y, d = Math.hypot(dx, dy) || 1;
        if (d < R * 1.9) {
          const k = power * (1 - d / (R * 1.9));
          const sp = 1.5 + 4.5 * k;
          knock(p, dx / d * sp, dy / d * sp - 1.3 - 1.4 * k);
          p.stair = null;
          if (d < R * 0.9 && unit() < 0.75) p.burn = 120 + rand() % 100;
        } else if (d < R * 8) {
          p.panic = Math.max(p.panic, 300 + rand() % 300);
          p.dir = dx >= 0 ? 1 : -1;
          if (p.mode === IDLE) p.mode = WALK;
        }
      }
    }

    // The shock wave passing, between radii r0 and r1, with strength f left:
    // strong enough, it knocks people off their feet.
    function shock(x, y, r0, r1, f, R) {
      for (const p of list) {
        if (p.mode === AIR || p.mode === DOWN) continue;
        const dx = p.x - x, dy = p.y - 3 - y, d = Math.hypot(dx, dy) || 1;
        if (d < r0 || d >= r1) continue;
        if (f > 0.45 && d < R * 2.8) knock(p, dx / d * 1.4 * f, -1.1 * f);
        else { p.panic = Math.max(p.panic, 240); p.dir = dx >= 0 ? 1 : -1; if (p.mode === IDLE) p.mode = WALK; }
      }
    }

    // Something heavy came down at (x, y): anyone within r is knocked flying.
    function crush(x, y, r, vx, vy) {
      for (const p of list) {
        if (p.mode === AIR) continue;
        const dx = p.x - x, dy = p.y - 3 - y;
        if (dx * dx + dy * dy > r * r) continue;
        knock(p, vx * 0.5 + Math.sign(dx || 1) * (0.6 + unit()), Math.min(vy * 0.3, 0) - 1.2 - unit());
      }
    }

    // ---- drawing -------------------------------------------------------------------------
    const colour = [0, 0, 0, 0, 0];
    function render(out) {
      const f = sim.frame;
      for (const p of list) {
        let spr, q = 0, cy;
        const cx = Math.floor(p.x);
        if (p.mode === AIR) {
          q = ((Math.round(p.ang / (Math.PI / 2)) % 4) + 4) % 4;
          spr = ALARM;
          cy = Math.floor(p.fy) - 3;
        } else if (p.mode === DOWN) {
          q = p.dir > 0 ? 1 : 3;
          spr = STAND;
          cy = p.y - 1;
        } else {
          const stride = (p.mode === WALK || p.mode === STAIRS) && ((p.step / 1.6) | 0) & 1;
          spr = p.panic ? (stride ? ALARM2 : ALARM) : (stride ? STRIDE : STAND);
          cy = p.y - 3;
        }
        const look = p.soot ? SOOT : p.look;
        colour[1] = look[1]; colour[2] = look[2]; colour[3] = look[3]; colour[4] = look[4];
        if (p.burn) { colour[1] = FLAMES[(f + p.id) & 3]; colour[3] = FLAMES[(f + p.id + 1 + (f >> 2)) & 3]; }
        for (let sy = 0; sy < 7; sy++) {
          for (let sx = 0; sx < 3; sx++) {
            const code = spr[sy * 3 + sx];
            if (!code) continue;
            const u = sx - 1, v = sy - 3;
            const wx = cx + (q === 0 ? u : q === 1 ? -v : q === 2 ? -u : v);
            const wy = cy + (q === 0 ? v : q === 1 ? u : q === 2 ? -v : -u);
            if (wx < 0 || wy < 0 || wx >= W || wy >= H) continue;
            out[wy * W + wx] = colour[code];
          }
        }
      }
    }

    return { list, add, addStair, step, render, blast, shock, crush, clear() { list.length = 0; ends.clear(); } };
  };
})();
