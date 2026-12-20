// The powder: a grid of cells stepped 60 times a second, and the loose
// things that fly over it.
//
// Each cell has a kind (T), a paint (C), a counter (A: life, fuel, heat),
// the back wall behind it (B: a paint shown when the cell is empty, 0 for
// open sky), how cracked it is (DM) and how many times it has already come
// down (GEN). Debris, sparks and glass that are thrown fly as particles and
// land back in the grid as grains.
(function () {
  'use strict';
  const P = window.Powder;
  const K = P.K, KIND = P.KIND, PAINT = P.PAINT, PAL = P.PAL;
  const { EMPTY, EDGE, WOOD, GLASS, FURN, DOOR, SIGN, STAIR, EMBER, SAND, RUBBLE, DIRT, ASH, SHARD, WATER,
    FIRE, SMOKE, STEAM, DUST, BOMB, FUSE, ACTIVE } = K;
  const D = KIND.D, STRUCT = KIND.STRUCT, FLAM = KIND.FLAM, HARD = KIND.HARD, LANDS = KIND.LANDS;
  const LIGHT = 0xfe;

  // Particle flags. HOT sets fire to what it lands on; COLD is a spark that
  // sets nothing off; WHITE is a glint of glass rather than a coloured spark;
  // FLAME is a puff of a fireball (its paint holds the life it started with).
  const HOT = 1, COLD = 2, WHITE = 4, FLAME = 8;
  const GRAV = 0.09;

  // How thickly the pen lays each kind down, out of 256 per cell per tick.
  const RATE = new Uint16Array(P.NT).fill(256);
  RATE[SAND] = 70; RATE[WATER] = 110; RATE[FIRE] = 120;

  P.Sim = function (W, H, seed) {
    const N = W * H;
    const T = new Uint8Array(N), A = new Uint8Array(N), S = new Uint8Array(N);
    const DM = new Uint8Array(N), GEN = new Uint8Array(N);
    const C = new Uint16Array(N), B = new Uint16Array(N);
    const NB4 = [-W, 1, W, -1];
    const NB8 = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
    const hooks = { explode: null };
    let tick = 1, frame = 0, dots = 0;
    let rs = (seed >>> 0) || 0x2545f491;
    function rand() { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return rs >>> 0; }
    const unit = () => rand() / 4294967296;

    // Where something built has changed since the support was last worked
    // out. struct.js reads it and clears it.
    const changed = { any: false, x0: W, y0: H, x1: -1, y1: -1 };
    function touch(i) {
      const x = i % W, y = (i / W) | 0;
      changed.any = true;
      if (x < changed.x0) changed.x0 = x;
      if (x > changed.x1) changed.x1 = x;
      if (y < changed.y0) changed.y0 = y;
      if (y > changed.y1) changed.y1 = y;
    }

    function clear() {
      T.fill(EMPTY); A.fill(0); S.fill(0); DM.fill(0); GEN.fill(0); C.fill(0); B.fill(0);
      for (let x = 0; x < W; x++) { T[x] = EDGE; T[N - W + x] = EDGE; }
      for (let y = 0; y < H; y++) { T[y * W] = EDGE; T[y * W + W - 1] = EDGE; }
      np = 0;
      changed.any = true; changed.x0 = 0; changed.y0 = 0; changed.x1 = W - 1; changed.y1 = H - 1;
    }

    // Moves carry the kind, paint, counter and DM (a bomb keeps its size in DM).
    function swap(i, j) {
      const t = T[i], a = A[i], c = C[i], d = DM[i];
      T[i] = T[j]; A[i] = A[j]; C[i] = C[j]; DM[i] = DM[j];
      T[j] = t; A[j] = a; C[j] = c; DM[j] = d;
      S[i] = tick; S[j] = tick;
    }

    // The paint a fresh cell of kind t gets. `hue` (0..255) colours sand.
    function tint(t, hue) {
      switch (t) {
        case SAND: return PAL.SAND + (((hue | 0) & 0xfc) | (rand() & 3));
        case WATER: return PAL.WATER + (rand() & 3);
        case SMOKE: return PAL.SMOKE + (rand() & 3);
        case STEAM: return PAL.STEAM + (rand() & 3);
        case DUST: return PAL.DUST + (rand() & 3);
        case ASH: return PAL.ASH + (rand() & 3);
        case DIRT: return PAL.DIRT + (rand() & 3);
        case SHARD: return PAL.SHARD + (rand() & 3);
        case EMBER: return PAL.EMBER + (rand() & 3);
        case RUBBLE: return PAL.DUST + (rand() & 3);
        case BOMB: return PAL.BOMB;
        case FUSE: return PAL.FUSE;
        default: return 0;
      }
    }

    function put(i, t, hue) {
      if (STRUCT[T[i]] || STRUCT[t]) touch(i);
      T[i] = t; A[i] = 0; S[i] = tick; DM[i] = 0; GEN[i] = 0;
      if (t === FIRE) { const l = 22 + rand() % 26; A[i] = l; C[i] = PAL.FIRE + l; } else C[i] = tint(t, hue);
    }

    function fire(i, life) {
      if (STRUCT[T[i]]) touch(i);
      T[i] = FIRE; A[i] = life; C[i] = PAL.FIRE + Math.min(63, life); S[i] = tick; DM[i] = 0;
    }
    function gas(i, t, life) {
      if (STRUCT[T[i]]) touch(i);
      T[i] = t; A[i] = life; C[i] = tint(t); S[i] = tick; DM[i] = 0;
    }

    // A fuse: after `delay` ticks the cell goes off with a blast of radius r.
    function arm(i, delay, r) {
      T[i] = FUSE; A[i] = delay; DM[i] = r; C[i] = PAL.FUSE; S[i] = tick;
    }

    // A bomb pressed at (x, y). Onto something solid it goes off right there;
    // in the air (or in water) it drops, and goes off where it lands.
    function bomb(x, y, r) {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return;
      const i = y * W + x, t = T[i];
      if (D[t] === 0 || t === WATER) { put(i, BOMB); DM[i] = r; }
      else if (t !== EDGE && t !== FUSE) hooks.explode(x, y, r, 1);
    }

    // ---- particles --------------------------------------------------------------
    // `kind` is what it lands as; 0 is a spark, which only lives `life` ticks.
    // For a spark the paint is a hue (0..255); for a grain it is its paint.
    const MAXP = 20000;
    const px = new Float32Array(MAXP), py = new Float32Array(MAXP);
    const pvx = new Float32Array(MAXP), pvy = new Float32Array(MAXP);
    const pk = new Uint8Array(MAXP), pf = new Uint8Array(MAXP);
    const pc = new Uint16Array(MAXP), pl = new Int16Array(MAXP);
    let np = 0;
    function emit(x, y, vx, vy, kind, paint, life, flags) {
      if (np >= MAXP) return false;
      px[np] = x; py[np] = y; pvx[np] = vx; pvy[np] = vy;
      pk[np] = kind; pc[np] = paint; pl[np] = life | 0; pf[np] = flags | 0;
      np++;
      return true;
    }

    // A grain comes down at (x, y): there, or on top of whatever got there first.
    function land(x, y, kind, paint, flags) {
      const cx = x | 0;
      let cy = y | 0;
      if (cx < 1 || cx >= W - 1 || cy >= H - 1) return;
      if (cy < 1) cy = 1;
      let j = cy * W + cx, tries = 10;
      while (tries-- && D[T[j]] !== 0 && j > 2 * W) j -= W;
      if (D[T[j]] !== 0) return;
      T[j] = kind; C[j] = paint; A[j] = 0; S[j] = tick; DM[j] = 0;
      if (kind === BOMB) DM[j] = 10;
      if ((flags & HOT) && (rand() & 1)) fire(j, 10 + (rand() & 15));
    }

    // Something thrown hits cell j hard enough to knock it out: it flies on as debris.
    function chip(j, vx, vy) {
      const t = T[j], x = j % W, y = (j / W) | 0;
      emit(x + 0.5, y + 0.5, vx * 0.3 + (unit() - 0.5) * 0.7, vy * 0.3 - unit() * 0.6,
        LANDS[t] || RUBBLE, t === EMBER ? PAL.CHAR + (rand() & 3) : C[j], 0, t === EMBER ? HOT : 0);
      if (STRUCT[t]) touch(j);
      T[j] = EMPTY; A[j] = 0; DM[j] = 0;
    }

    // A pane breaks: a shard flies on in the direction it was hit, maybe with a glint.
    function shatter(j, vx, vy) {
      const x = j % W, y = (j / W) | 0;
      touch(j);
      T[j] = EMPTY; A[j] = 0;
      emit(x + 0.5, y + 0.5, vx * 0.6 + (unit() - 0.5) * 1.2, vy * 0.6 + (unit() - 0.5) * 1.2 - 0.3,
        SHARD, PAL.SHARD + (rand() & 3), 0, 0);
      if ((rand() & 3) === 0) emit(x + 0.5, y + 0.5, (unit() - 0.5) * 2, (unit() - 0.5) * 2 - 0.5, 0, 0, 8 + (rand() & 7), COLD | WHITE);
    }

    function stepParticles() {
      for (let p = 0; p < np; p++) {
        const kind = pk[p], spark = kind === 0, flame = (pf[p] & FLAME) !== 0;
        const drag = flame ? 0.86 : spark ? 0.96 : 0.992;
        let vx = pvx[p] * drag, vy = pvy[p] * drag + (flame ? -0.018 : spark ? 0.035 : GRAV);
        if (vy > 7) vy = 7;
        let x = px[p], y = py[p], dead = false;
        if (spark && --pl[p] <= 0) {
          dead = true;
          // A burnt-out puff leaves smoke behind, so the fireball rolls up into a plume.
          if (flame && y >= 1 && (rand() & 3) === 0) {
            const j = (y | 0) * W + (x | 0);
            if (T[j] === EMPTY) gas(j, SMOKE, 40 + (rand() & 63));
          }
        }
        if (!dead) {
          const sp = Math.max(Math.abs(vx), Math.abs(vy));
          const n = sp > 1 ? Math.min(8, Math.ceil(sp)) : 1;
          const sx = vx / n, sy = vy / n;
          for (let s = 0; s < n; s++) {
            const nx = x + sx, ny = y + sy;
            if (nx < 1 || nx >= W - 1 || ny >= H - 1) { dead = true; break; }
            if (ny < 1) { x = nx; y = ny; continue; }             // above the top: open sky, it comes back down
            const cx = nx | 0, cy = ny | 0, j = cy * W + cx, t = T[j];
            if (D[t] === 0) { x = nx; y = ny; continue; }
            // It has struck something.
            if (spark) {
              if (pf[p] & HOT) lick(j, -1);
              dead = true;
              break;
            }
            const speed = Math.sqrt(vx * vx + vy * vy);
            if (t === GLASS && speed > 0.7) {                     // smashes straight through a pane
              shatter(j, vx, vy);
              vx *= 0.75; vy *= 0.75; x = nx; y = ny;
              continue;
            }
            if (STRUCT[t] && speed > 2.4 && unit() * HARD[t] < (speed - 2.4) * 22) {
              chip(j, vx, vy);                                     // knocks a piece out, and slows
              vx *= 0.5; vy *= 0.5; x = nx; y = ny;
              continue;
            }
            if (speed > 1.6 && pl[p] < 2) {                        // skitters off
              pl[p]++;
              const side = D[T[(y | 0) * W + cx]] !== 0, flat = D[T[cy * W + (x | 0)]] !== 0;
              if (side && !flat) { vx = -vx * 0.35; vy *= 0.8; } else { vy = -vy * 0.3; vx *= 0.7; }
              break;
            }
            land(x, y, kind, pc[p], pf[p]);
            dead = true;
            break;
          }
        }
        if (!dead) { px[p] = x; py[p] = y; pvx[p] = vx; pvy[p] = vy; continue; }
        np--;
        px[p] = px[np]; py[p] = py[np]; pvx[p] = pvx[np]; pvy[p] = pvy[np];
        pk[p] = pk[np]; pc[p] = pc[np]; pl[p] = pl[np]; pf[p] = pf[np];
        p--;
      }
    }

    // ---- fire ---------------------------------------------------------------------
    // What a flame does when it touches cell n. True if it was put out.
    function lick(n, from) {
      const t = T[n];
      if (t === WATER) { if (from >= 0) gas(from, STEAM, 50 + rand() % 70); return true; }
      if (t === BOMB) { arm(n, 2, DM[n] || 10); return false; }
      const f = FLAM[t];
      if (f && (rand() & 255) < f) ignite(n);
      return false;
    }

    // Sets a thing that burns alight. It stays standing while it burns. Wood
    // that has burnt once (charred, badly weakened) will not catch again.
    // While a cell burns, DM says what it was: 100 for timber, which chars
    // when it burns out, 0 for furniture, which burns away.
    function ignite(n) {
      const t = T[n];
      if (!FLAM[t] || DM[n] > 180) return;
      const timber = t === WOOD || t === DOOR || t === STAIR;
      T[n] = EMBER; A[n] = timber ? 150 + rand() % 105 : 50 + rand() % 80;
      DM[n] = timber ? 100 : 0;
      C[n] = PAL.EMBER + (rand() & 3); S[n] = tick;
      touch(n);
    }

    // ---- movement -------------------------------------------------------------------
    // Falling through clear air covers up to three cells a tick.
    function fall(i, b) {
      swap(i, T[b + W] === EMPTY ? (T[b + W + W] === EMPTY ? b + W + W : b + W) : b);
    }

    // `slide` out of 4: how readily it rolls off a heap. Sand always tries;
    // rubble holds a steeper slope.
    function powder(i, d, slide) {
      const b = i + W, tb = T[b];
      if (tb === EMPTY) { fall(i, b); return true; }
      if (D[tb] < d) { if (rand() & 3) swap(i, b); return true; }
      if (slide < 4 && (rand() & 3) >= slide) return false;
      const s = rand() & 1 ? 1 : -1;
      if (D[T[b + s]] < d && D[T[i + s]] < d) { swap(i, b + s); return true; }
      if (D[T[b - s]] < d && D[T[i - s]] < d) { swap(i, b - s); return true; }
      return false;
    }

    function liquid(i, d, reach) {
      const b = i + W, tb = T[b];
      if (tb === EMPTY) { fall(i, b); return; }
      if (D[tb] < d) { swap(i, b); return; }
      const s = rand() & 1 ? 1 : -1;
      if (D[T[b + s]] < d && D[T[i + s]] < d) { swap(i, b + s); return; }
      if (D[T[b - s]] < d && D[T[i - s]] < d) { swap(i, b - s); return; }
      // Level out: slide along to the nearest place it could fall, one way
      // then the other. With nowhere lower in reach it stays put, so a
      // puddle settles instead of wandering the floor for ever.
      for (let side = 0; side < 2; side++) {
        const dir = side ? -s : s;
        let j = i, n = reach;
        while (n-- && D[T[j + dir]] === 0) {
          j += dir;
          if (D[T[j + W]] < d) { swap(i, j); return; }
        }
      }
    }

    function rise(i) {
      const u = i - W, dx = rand() % 3 - 1;
      if (T[u + dx] === EMPTY) { swap(i, u + dx); return; }
      if (T[u] === EMPTY) { swap(i, u); return; }
      if (dx && T[i + dx] === EMPTY) swap(i, i + dx);
    }

    // ---- one tick ---------------------------------------------------------------------
    function step() {
      tick = tick % 255 + 1;
      frame++;
      const ltr = frame & 1;
      for (let y = H - 2; y >= 1; y--) {
        const row = y * W;
        for (let k = 1; k < W - 1; k++) {
          const i = row + (ltr ? k : W - 1 - k);
          const t = T[i];
          if (t < ACTIVE || S[i] === tick) continue;
          switch (t) {
            case SAND: case SHARD: powder(i, 6, 4); break;
            case RUBBLE: case DIRT: powder(i, 6, 1); break;
            case ASH: powder(i, 4, 2); break;
            case WATER: liquid(i, 2, 10); break;

            case BOMB:
              // Falls with a bright tail, and goes off where it comes to rest.
              if (powder(i, 6, 4)) emit(i % W + 0.5, y - 0.5, 0, 0, 0, 4 + (rand() & 15), 5, COLD);
              else arm(i, 1, DM[i] || 10);
              break;

            case FUSE:
              if (A[i] <= 1) hooks.explode(i % W, y, DM[i] || 10, 1); else A[i]--;
              break;

            case FIRE: {
              const life = A[i];
              if (life <= 1) {
                if ((rand() & 7) === 0) gas(i, SMOKE, 24 + (rand() & 31)); else T[i] = EMPTY;
                break;
              }
              A[i] = life - 1; C[i] = PAL.FIRE + Math.min(63, life - 1);
              if (B[i] && (rand() & 31) === 0) B[i] = P.charred(B[i]);     // scorches the wall behind
              if (lick(i + NB4[rand() & 3], i)) break;
              if (rand() & 1) {
                const u = i - W, dx = rand() % 3 - 1;
                if (T[u + dx] === EMPTY) swap(i, u + dx);
                else if (T[u] === EMPTY) swap(i, u);
              }
              break;
            }

            case SMOKE: case DUST: {
              const a = A[i];
              if (a === 0) { T[i] = EMPTY; break; }
              A[i] = a - 1;
              if (t === SMOKE ? rand() & 1 : (rand() & 3) === 0) rise(i);
              break;
            }

            case STEAM: {
              const a = A[i];
              if (a === 0) {                                // half of it comes back down as rain
                if (rand() & 1) { T[i] = WATER; C[i] = tint(WATER); } else T[i] = EMPTY;
                break;
              }
              if ((rand() & 3) === 0) A[i] = a - 1;
              if (rand() & 1) rise(i);
              break;
            }

            case EMBER: {
              // Something built, burning. It holds up whatever it held up
              // until it burns through. Timber is left charred and weak (it
              // stands until the weight on it brings it down); furniture
              // burns away.
              const a = A[i];
              if (a === 0) {
                if (DM[i] >= 100 && (rand() & 7) < 5) { T[i] = WOOD; C[i] = PAL.CHAR + (rand() & 3); DM[i] = 220; }
                else if ((rand() & 3) === 0) { T[i] = ASH; C[i] = tint(ASH); DM[i] = 0; } else { T[i] = EMPTY; DM[i] = 0; }
                touch(i);
                break;
              }
              if (rand() & 1) A[i] = a - 1;
              if ((rand() & 7) === 0) C[i] = PAL.EMBER + (rand() & 3);
              if (B[i - W] && (rand() & 63) === 0) B[i - W] = P.charred(B[i - W]);
              const n = i + NB8[rand() & 7], tn = T[n];
              if (tn === EMPTY) {
                if ((rand() & 7) === 0) fire(n, 10 + rand() % 20);
              } else if (tn === WATER) {                     // put out, and left charred
                T[i] = WOOD; C[i] = PAL.CHAR + (rand() & 3);
                gas(n, STEAM, 50 + rand() % 70);
              } else lick(n, i);
              break;
            }
          }
        }
      }
      stepParticles();
    }

    // ---- the pen ----------------------------------------------------------------------
    // One press of a round pen of radius r at (cx, cy). EMPTY rubs out
    // anything, the wall behind included.
    function dab(cx, cy, r, t, hue) {
      const rate = RATE[t], r2 = r * r + r;
      for (let dy = -r; dy <= r; dy++) {
        const y = cy + dy;
        if (y < 1 || y >= H - 1) continue;
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx;
          if (x < 1 || x >= W - 1 || dx * dx + dy * dy > r2) continue;
          const j = y * W + x, cur = T[j];
          if (t === EMPTY) {
            if (cur === EDGE) continue;
            if (STRUCT[cur]) touch(j);
            T[j] = EMPTY; A[j] = 0; DM[j] = 0; B[j] = 0;
            continue;
          }
          if (D[cur] !== 0) {                         // only into air; but fire drawn onto a thing lights it
            if (t === FIRE && (rand() & 7) === 0) lick(j, -1);
            continue;
          }
          if (rate < 256 && (rand() & 255) >= rate) continue;
          put(j, t, hue);
        }
      }
    }

    function stroke(x0, y0, x1, y1, r, t, hue) {
      const dx = x1 - x0, dy = y1 - y0;
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / Math.max(1, r)));
      for (let k = 1; k <= n; k++) dab(Math.round(x0 + dx * k / n), Math.round(y0 + dy * k / n), r, t, hue);
    }

    // ---- to pixels ----------------------------------------------------------------------
    // Writes the grid into `out`. An empty cell shows the wall behind it, or
    // the sky; one that last held light fades back to that.
    function render(out, sky) {
      let n = 0;
      for (let i = 0; i < N; i++) {
        const t = T[i];
        if (t > EDGE) {
          out[i] = PAINT[C[i]];
          if (t >= ACTIVE) n++;
          continue;
        }
        const b = B[i], base = b ? PAINT[b] : sky[i];
        const p = out[i];
        if (p === base) continue;
        if (p >>> 24 === LIGHT) {
          const r0 = base & 255, g0 = base >> 8 & 255, b0 = base >> 16 & 255;
          const dr = ((p & 255) - r0) * 212 >> 8, dg = ((p >> 8 & 255) - g0) * 196 >> 8, db = ((p >> 16 & 255) - b0) * 184 >> 8;
          out[i] = dr < 8 && dr > -8 && dg < 8 && dg > -8 && db < 8 && db > -8 ? base
            : (LIGHT << 24 | (b0 + db) << 16 | (g0 + dg) << 8 | (r0 + dr));
        } else out[i] = base;
      }
      dots = n + np;
    }

    function renderParticles(out) {
      for (let p = 0; p < np; p++) {
        const y = py[p];
        if (y < 1) continue;
        const j = (y | 0) * W + (px[p] | 0);
        if (D[T[j]] !== 0) continue;                 // behind something solid
        if (pk[p]) out[j] = PAINT[pc[p]];
        else if (pf[p] & FLAME) {
          // Fresh puffs are drawn as small crosses, so the fireball looks solid.
          const k = pl[p] / (pc[p] || 1), c = PAINT[PAL.FLAME + Math.min(15, ((1 - k) * 16) | 0)];
          out[j] = c;
          if (k > 0.45) {
            const x = px[p] | 0;
            if (x > 1 && D[T[j - 1]] === 0) out[j - 1] = c;
            if (x < W - 2 && D[T[j + 1]] === 0) out[j + 1] = c;
            if (y > 2 && D[T[j - W]] === 0) out[j - W] = c;
            if (D[T[j + W]] === 0) out[j + W] = c;
          }
        } else if (pf[p] & WHITE) out[j] = PAINT[PAL.GLINT];
        else {
          const l = pl[p];
          out[j] = PAINT[PAL.SPARK + ((pc[p] & 0xfc) | (l > 12 ? 3 : l >> 2))];
        }
      }
    }

    clear();
    return {
      W, H, N, T, A, S, C, B, DM, GEN, NB4, NB8, hooks, changed,
      rand, unit, touch, clear, step, render, renderParticles,
      put, fire, gas, arm, bomb, ignite, lick, emit, land, chip, shatter, dab, stroke, swap,
      px, py, pvx, pvy, pk, pc, pl, pf, HOT, COLD, WHITE, FLAME, GRAV,
      get np() { return np; },
      get frame() { return frame; },
      get tick() { return tick; },
      get dots() { return dots; },
    };
  };
})();
