// The powder: a grid of cells, one material each, stepped 60 times a second.
// Every cell carries a kind (T), a counter (A: life, fuel, energy) and a
// colour byte (C) that travels with the grain. Loose sparks and thrown
// debris fly as free particles over the grid and land back in it.
//
// The city is made of the same cells. What is built (masonry, glass, steel,
// signs, cloth, wood, plants) stands only while it is joined to the ground:
// cut a tower off at the base and everything above crumbles into rubble.
(function () {
  'use strict';
  const P = window.Powder = window.Powder || {};

  // Kinds below SAND never act on their own, so the step skips them.
  const EMPTY = 0, EDGE = 1, INK = 2, BLOCK = 3, WOOD = 4, FLOWER = 5,
    MASON = 6, GLASS = 7, STEEL = 8, NEON = 9, CLOTH = 10,
    SAND = 11, WATER = 12, MUD = 13, NITRO = 14, ACID = 15, FIRE = 16, SMOKE = 17, STEAM = 18,
    SEED = 19, PLANT = 20, TIP = 21, EMBER = 22, ANT = 23, IRON = 24, RUBBLE = 25, BOMB = 26,
    FUSE = 27, FWORK = 28, ROCKET = 29, FLARE = 30, DUST = 31, STAR = 32, ASH = 33, LOG = 34,
    VENT = 35, NT = 36;

  P.K = { EMPTY, EDGE, INK, BLOCK, WOOD, FLOWER, MASON, GLASS, STEEL, NEON, CLOTH, SAND, WATER, MUD,
    NITRO, ACID, FIRE, SMOKE, STEAM, SEED, PLANT, TIP, EMBER, ANT, IRON, RUBBLE, BOMB, FUSE, FWORK,
    ROCKET, FLARE, DUST, STAR, ASH, LOG, VENT };

  // Weight. A mover may enter any cell lighter than itself, and the two swap:
  // sand sinks through water, iron through sand. 0 is air and gas, 255 is
  // anything that stays where it is.
  const D = new Uint8Array(NT).fill(255);
  D[EMPTY] = 0; D[FIRE] = 0; D[SMOKE] = 0; D[STEAM] = 0; D[DUST] = 0;
  D[ANT] = 1; D[WATER] = 2; D[ACID] = 2; D[MUD] = 3; D[NITRO] = 4; D[ASH] = 5;
  D[SEED] = 6; D[SAND] = 6; D[FWORK] = 6; D[RUBBLE] = 6; D[BOMB] = 6; D[IRON] = 9;

  // Structure. 1: part of something built, and falls if it is cut off from
  // the ground. 2: fixed, holds itself and whatever is joined to it.
  const HOLDS = new Uint8Array(NT);
  HOLDS[MASON] = HOLDS[GLASS] = HOLDS[STEEL] = HOLDS[NEON] = HOLDS[CLOTH] = HOLDS[WOOD] = HOLDS[EMBER] = 1;
  HOLDS[PLANT] = HOLDS[FLOWER] = HOLDS[TIP] = HOLDS[VENT] = HOLDS[LOG] = 1;
  HOLDS[BLOCK] = HOLDS[INK] = 2;

  // What a growing tip may push into.
  const GROW = new Uint8Array(NT);
  GROW[EMPTY] = GROW[WATER] = GROW[MUD] = GROW[SMOKE] = GROW[STEAM] = GROW[DUST] = 1;

  // How readily acid eats each kind, out of 256 per touch.
  const EATS = new Uint8Array(NT);
  EATS[MASON] = 44; EATS[GLASS] = 22; EATS[STEEL] = 9; EATS[NEON] = 44; EATS[CLOTH] = 120; EATS[WOOD] = 60;
  EATS[FLOWER] = 110; EATS[PLANT] = 110; EATS[TIP] = 110; EATS[SEED] = 110; EATS[ANT] = 255; EATS[SAND] = 26;
  EATS[RUBBLE] = 44; EATS[IRON] = 9; EATS[ASH] = 80; EATS[FWORK] = 80; EATS[VENT] = 44; EATS[STAR] = 80;

  // How thickly the pen lays each kind down, out of 256 per cell per tick.
  const RATE = new Uint16Array(NT).fill(256);
  RATE[SAND] = 70; RATE[WATER] = 110; RATE[MUD] = 110; RATE[NITRO] = 90; RATE[ACID] = 80;
  RATE[FIRE] = 120; RATE[SEED] = 5; RATE[ANT] = 3; RATE[IRON] = 70;
  RATE[FWORK] = 40; RATE[DUST] = 16;

  // Kinds the dot counter counts: loose things, not what is built or planted.
  const COUNTED = new Uint8Array(NT);
  for (let t = SAND; t < NT; t++) COUNTED[t] = 1;
  COUNTED[PLANT] = COUNTED[TIP] = COUNTED[LOG] = COUNTED[VENT] = 0;

  // ---- colour ------------------------------------------------------------
  // Pixels are 0xAABBGGRR. Anything that gives off light is written with
  // alpha 0xfe, which looks the same and tells the renderer to let the pixel
  // fade when the cell empties, so fire and sparks leave an afterglow.
  const FLAT = 0xff, GLOW = 0xfe;
  const BLACK = 0xff000000;
  function rgb(r, g, b, a) {
    return (((a === undefined ? FLAT : a) << 24) | (b << 16) | (g << 8) | r) >>> 0;
  }
  function hex(h, a) {
    const n = parseInt(h.slice(1), 16);
    return rgb(n >> 16 & 255, n >> 8 & 255, n & 255, a);
  }
  function hsl(h, s, l, a) {
    const f = (n) => {
      const k = (n + h * 12) % 12;
      return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return rgb(f(0), f(8), f(4), a);
  }

  const PAL = [];
  for (let t = 0; t < NT; t++) PAL.push(new Uint32Array(256));
  function shades(t, list, a) {
    for (let c = 0; c < 256; c++) PAL[t][c] = hex(list[c % list.length], a);
  }
  PAL[EDGE].fill(BLACK);
  shades(INK, ['#f3f0e7', '#96928a', '#4b4944', '#c9c5bb']);   // page white, quiet grey, floor line, soft white
  shades(BLOCK, ['#8a8e96', '#7d8189', '#9599a1', '#70747c']);
  shades(WATER, ['#3b8cff', '#2f7ef2', '#4a97ff', '#2874e6']);
  shades(MUD, ['#9a5f35', '#8a5230', '#a86a3c', '#7c4829']);
  shades(NITRO, ['#ffd21f', '#f5c410', '#ffdd4a', '#e6b400']);
  shades(ACID, ['#8dff3a', '#7af02a', '#a2ff5c', '#6cde1e']);
  shades(SMOKE, ['#5d5a72', '#514e65', '#69667f', '#474459']);
  shades(STEAM, ['#8296b0', '#7387a1', '#91a4bc', '#667a94']);
  shades(SEED, ['#fff0a8', '#ffe680', '#fff6c8', '#f7da6a']);
  shades(PLANT, ['#27b45a', '#1f9f4e', '#32c466', '#188a42']);
  shades(TIP, ['#a8ff8f']);
  shades(ANT, ['#ff6f9c', '#ff86ad', '#f55a8a', '#ff7aa5']);
  shades(IRON, ['#a9bccd', '#97abbe', '#bccddb', '#8799ac']);
  shades(BOMB, ['#ff2d2d'], GLOW);
  shades(FWORK, ['#c58cff', '#b477f5', '#d5a3ff', '#a566ea']);
  shades(DUST, ['#dfe9ff', '#b6ccff', '#ffffff', '#9fb9f2'], GLOW);
  shades(ASH, ['#85817a', '#77736c', '#928e86', '#6a665f']);
  shades(EMBER, ['#ff7a1a', '#ff9d2e', '#e8500f', '#ffc04a'], GLOW);
  shades(FUSE, ['#ffffff'], GLOW);
  shades(ROCKET, ['#fff6c4'], GLOW);
  shades(FLARE, ['#fff6c4'], GLOW);
  // Wood: four grains, then the same four charred by a fire that went out.
  {
    const fresh = ['#c98f4f', '#b87f43', '#d59b5a', '#a8713a'], burnt = ['#6e4a2a', '#5f3f24', '#7a5430', '#52361f'];
    for (let c = 0; c < 256; c++) PAL[WOOD][c] = hex((c & 4 ? burnt : fresh)[c & 3]);
  }
  // Logs that keep a fire going: alight (flickering), or out and charred.
  {
    const lit = ['#ff7a1a', '#ff9d2e', '#e8500f', '#ffc04a'], out = ['#5a3d26', '#4d3320', '#66462c', '#42291a'];
    for (let c = 0; c < 256; c++) PAL[LOG][c] = c & 4 ? hex(out[c & 3]) : hex(lit[c & 3], GLOW);
  }
  // Sand: the top six bits are the hue, the low two a grain-to-grain shade.
  for (let c = 0; c < 256; c++) PAL[SAND][c] = hsl((c >> 2) / 64, 0.92, 0.57 + (c & 3) * 0.035);
  // Fire: indexed by the life it has left, pale yellow down to dull red.
  for (let c = 0; c < 256; c++) {
    const k = Math.min(1, c / 30);
    PAL[FIRE][c] = rgb(
      Math.round(255 * Math.min(1, 0.5 + k * 0.9)),
      Math.round(245 * Math.pow(k, 1.5)),
      Math.round(255 * Math.max(0, k - 0.72) * 1.7), GLOW);
  }
  // Flowers: even is a petal, odd its centre.
  const PETALS = ['#ff6fb5', '#ffd84a', '#b98cff', '#f7f3ff', '#ff6a5a', '#7fd6ff'];
  for (let c = 0; c < 256; c++) {
    const h = (c >> 1) % PETALS.length;
    PAL[FLOWER][c] = c & 1 ? hex(h === 1 ? '#ff8a2a' : '#fff2a8') : hex(PETALS[h]);
  }
  // Stars: eight levels of brightness to twinkle through.
  for (let c = 0; c < 256; c++) {
    const k = 0.3 + 0.7 * ((c & 7) / 7);
    PAL[STAR][c] = rgb(Math.round(234 * k), Math.round(241 * k), Math.round(255 * k), GLOW);
  }
  // Sparks: 64 hues by 4 brightnesses, dimming as they die.
  const SPARK = new Uint32Array(256);
  for (let c = 0; c < 256; c++) SPARK[c] = hsl((c >> 2) / 64, 1, [0.2, 0.36, 0.54, 0.7][c & 3], GLOW);

  // Paint. Everything built shares one palette of up to 256 colours, and its
  // colour byte is an index into it; rubble uses the same palette, so what
  // falls off a building keeps the building's colours. paint() hands out an
  // index for a colour, the same one each time it is asked.
  const PAINT = new Uint32Array(256);
  const painted = new Map();
  function paint(h, glow) {
    const key = glow ? h + '*' : h;
    let n = painted.get(key);
    if (n === undefined) {
      n = Math.min(painted.size, 255);
      PAINT[n] = hex(h, glow ? GLOW : FLAT);
      painted.set(key, n);
    }
    return n;
  }
  PAL[MASON] = PAL[GLASS] = PAL[STEEL] = PAL[NEON] = PAL[CLOTH] = PAL[RUBBLE] = PAL[VENT] = PAINT;
  // The brick the pen lays, and what wood and plants look like once fallen.
  const BRICK = [paint('#b5563f'), paint('#a44a36'), paint('#c2634a')], MORTAR = paint('#7d3a2c');
  const TIMBER = ['#c98f4f', '#b87f43', '#d59b5a', '#a8713a'].map((h) => paint(h));
  const LEAF = ['#27b45a', '#1f9f4e', '#32c466', '#188a42'].map((h) => paint(h));
  const PETAL = PETALS.map((h) => paint(h));
  function brickAt(x, y) {
    if (y % 3 === 2 || (x + (((y / 3) | 0) & 1) * 3) % 6 === 5) return MORTAR;
    return BRICK[(x * 7 + y * 13) % 3];
  }

  P.colors = { hex, hsl, rgb, BLACK, sand: PAL[SAND], ink: PAL[INK] };
  P.paint = paint;

  // ---- the grid ----------------------------------------------------------
  P.Sim = function (W, H) {
    const N = W * H;
    const T = new Uint8Array(N), A = new Uint8Array(N), C = new Uint8Array(N);
    const S = new Uint8Array(N);          // the tick a cell last moved on
    const NB4 = [-W, 1, W, -1];
    const NB8 = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
    // Blast sizes follow the grid, so a bomb is about as big on a phone.
    const SMALL = Math.max(5, Math.min(8, Math.round(W / 90)));
    const BLAST = Math.max(14, Math.min(22, Math.round(W / 32)));
    let backdrop = new Uint32Array(N).fill(BLACK);
    let tick = 1, frame = 0, dots = 0;
    let seed = (Date.now() ^ 0x9e3779b9) | 0 || 1;
    function rand() {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      return seed >>> 0;
    }
    const unit = () => rand() / 4294967296;

    // ---- what holds what up -------------------------------------------------
    const mark = new Uint8Array(N), stack = new Int32Array(N), loose = new Int32Array(N);
    let nloose = 0, dirty = true;

    function clear() {
      T.fill(EMPTY); A.fill(0); C.fill(0); S.fill(0);
      for (let x = 0; x < W; x++) { T[x] = EDGE; T[N - W + x] = EDGE; }
      for (let y = 0; y < H; y++) { T[y * W] = EDGE; T[y * W + W - 1] = EDGE; }
      np = 0; nloose = 0; dirty = true;
    }

    function swap(i, j) {
      const t = T[i], a = A[i], c = C[i];
      T[i] = T[j]; A[i] = A[j]; C[i] = C[j];
      T[j] = t; A[j] = a; C[j] = c;
      S[i] = tick; S[j] = tick;
    }

    // A fresh cell of kind t. `hue` (0..255) colours sand.
    function put(i, t, hue) {
      if (HOLDS[T[i]] || HOLDS[t]) dirty = true;
      T[i] = t; A[i] = 0; S[i] = tick;
      if (t === SAND) C[i] = (hue & 0xfc) | (rand() & 3);
      else if (t === FIRE) { A[i] = 22 + rand() % 26; C[i] = A[i]; }
      else if (t === STAR) C[i] = rand() & 7;
      else if (t === DUST) { A[i] = 30 + rand() % 160; C[i] = rand() & 3; }
      else if (t === MASON) C[i] = brickAt(i % W, (i / W) | 0);
      else C[i] = rand() & 3;
    }

    // The city's own cells, written straight in. Only ink may sit on the
    // grid's edge: anything that can burn or fall there would open it.
    function solid(x, y, t, c, a) {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      if (t !== INK && (x < 1 || y < 1 || x >= W - 1 || y >= H - 1)) return;
      const i = y * W + x;
      T[i] = t; A[i] = a || 0; C[i] = c;
      dirty = true;
    }

    // One grain let go at (x, y), if there is air there.
    function drop(x, y, t, hue) {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return;
      const i = y * W + x;
      if (D[T[i]] === 0) put(i, t, hue);
    }

    // A bomb at (x, y). In the air it falls, and goes off where it lands;
    // pressed straight onto something, it goes off right there.
    function bomb(x, y) {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return;
      const i = y * W + x, t = T[i];
      if (D[t] === 0) put(i, BOMB);
      else if (t !== EDGE && t !== BLOCK && t !== INK) arm(i, 1, BLAST);
    }

    // A firework sent up from (x, y) to burst after `rise` cells. Its sparks
    // are for show: they light nothing they land on.
    function flare(x, y, rise, hue) {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return;
      const i = y * W + x;
      if (D[T[i]] !== 0) return;
      T[i] = FLARE; A[i] = Math.min(255, rise); C[i] = hue & 255; S[i] = tick;
    }

    // Finds everything built that no longer reaches the ground. Structure is
    // held if it stands on the bottom of the grid, is joined (corners count)
    // to something held, or rests on a heap that is packed solid all the way
    // down. What is left over goes on the `loose` list to crumble.
    function settle() {
      mark.fill(0);
      let sp = 0;
      for (let x = 1; x < W - 1; x++) {
        let packed = true;                      // no air, liquid or gas from here to the bottom
        for (let y = H - 2; y >= 1; y--) {
          const i = y * W + x, t = T[i], h = HOLDS[t];
          if (h) {
            const under = T[i + W];
            if (h === 2 || y === H - 2 || (packed && !HOLDS[under] && D[under] < 255)) { mark[i] = 1; stack[sp++] = i; }
          } else if (D[t] < 5) packed = false;
        }
      }
      while (sp) {
        const i = stack[--sp];
        for (let k = 0; k < 8; k++) {
          const j = i + NB8[k];
          if (!mark[j] && HOLDS[T[j]]) { mark[j] = 1; stack[sp++] = j; }
        }
      }
      nloose = 0;
      for (let i = W; i < N - W; i++) if (HOLDS[T[i]] === 1 && !mark[i]) loose[nloose++] = i;
      dirty = false;
      return nloose;
    }

    // A built cell lets go and becomes rubble in its own colour.
    function crumble(i) {
      const t = T[i];
      if (t === EMBER || (t === LOG && A[i])) { put(i, FIRE); return; }
      if (t === WOOD || t === LOG) C[i] = TIMBER[C[i] & 3];
      else if (t === PLANT || t === TIP) C[i] = LEAF[C[i] & 3];
      else if (t === FLOWER) C[i] = PETAL[(C[i] >> 1) % PETAL.length];
      T[i] = RUBBLE; A[i] = 0; S[i] = tick;
    }

    // Loose structure comes down from the bottom up, a row a tick: a cell
    // goes once nothing built is left under it.
    function crumbleStep() {
      for (let k = 0; k < nloose; k++) {
        const i = loose[k];
        if (HOLDS[T[i]] === 1) {
          const b = i + W;
          if (HOLDS[T[b]] || S[b] === tick) continue;
          crumble(i);
        }
        loose[k--] = loose[--nloose];
      }
    }

    // ---- free particles ---------------------------------------------------
    // kind 0 is a spark: it has a hue, a life, and dies where it lands,
    // setting off what it lands on. COLD is a spark that sets nothing off (a
    // rocket's trail). Any other kind is a thrown grain, which turns back
    // into a cell.
    const MAXP = 12000, COLD = 255;
    const qx = new Float32Array(MAXP), qy = new Float32Array(MAXP);
    const qvx = new Float32Array(MAXP), qvy = new Float32Array(MAXP);
    const ql = new Int16Array(MAXP), qk = new Uint8Array(MAXP), qc = new Uint8Array(MAXP);
    let np = 0;
    function emit(x, y, vx, vy, life, kind, c) {
      if (np >= MAXP) return false;
      qx[np] = x; qy[np] = y; qvx[np] = vx; qvy[np] = vy; ql[np] = life; qk[np] = kind; qc[np] = c;
      np++;
      return true;
    }

    function stepParticles() {
      for (let p = 0; p < np; p++) {
        let x = qx[p], y = qy[p];
        const grain = qk[p] !== 0 && qk[p] !== COLD;
        const vx = qvx[p] * 0.985, vy = (qvy[p] + (grain ? 0.06 : 0.035)) * 0.985;
        let hit = -2;                               // -2 still flying, -1 off the grid, else the cell struck
        for (let s = 0; s < 3 && hit === -2; s++) {       // in thirds, so nothing skips a one-cell wall
          const nx = x + vx / 3, ny = y + vy / 3;
          const cx = nx | 0, cy = ny | 0;
          if (cx < 1 || cy < 1 || cx >= W - 1 || cy >= H - 1) hit = -1;
          else if (D[T[cy * W + cx]] !== 0) hit = cy * W + cx;
          else { x = nx; y = ny; }
        }
        let dead = hit !== -2;
        if (!dead && !grain && --ql[p] <= 0) dead = true;
        if (!dead) { qx[p] = x; qy[p] = y; qvx[p] = vx; qvy[p] = vy; continue; }
        if (grain) {
          // Land where it last was; if something has filled that in, sit on top.
          let j = (y | 0) * W + (x | 0), tries = 8;
          while (tries-- && D[T[j]] !== 0 && j > 2 * W) j -= W;
          if (D[T[j]] === 0) { T[j] = qk[p]; C[j] = qc[p]; A[j] = 0; S[j] = tick; }
        } else if (hit >= 0 && qk[p] === 0) sparkLands(hit);
        np--;
        qx[p] = qx[np]; qy[p] = qy[np]; qvx[p] = qvx[np]; qvy[p] = qvy[np];
        ql[p] = ql[np]; qk[p] = qk[np]; qc[p] = qc[np];
        p--;
      }
    }

    // ---- reactions --------------------------------------------------------
    // Sets a firework off. A heap lights from the top, where there is air to
    // fly into; one buried under something else just goes off where it lies.
    function launch(j) {
      while (T[j - W] === FWORK) j -= W;
      C[j] = rand() & 255;                       // its colour, from here on
      if (D[T[j - W]] !== 0) { burst(j, false); return; }
      T[j] = ROCKET; A[j] = 70 + rand() % 120; S[j] = tick;
    }

    function burst(j, cold) {
      const x = j % W + 0.5, y = ((j / W) | 0) + 0.5, hue = C[j];
      const other = rand() & 1 ? (hue + 96 + (rand() & 63)) & 255 : hue;
      T[j] = EMPTY;
      const n = 46 + rand() % 36;
      for (let k = 0; k < n; k++) {
        const a = unit() * 6.2832, sp = 0.25 + Math.sqrt(unit()) * 1.5;
        emit(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 0.3, 26 + rand() % 30, cold ? COLD : 0, k & 1 ? hue : other);
      }
    }

    // A fuse: after `delay` ticks the cell goes off with a blast of radius r.
    function arm(j, delay, r) {
      T[j] = FUSE; A[j] = delay; C[j] = r; S[j] = tick;
    }

    function sparkLands(j) {
      const t = T[j];
      if (t === FWORK) { if ((rand() & 7) === 0) launch(j); }
      else if (t === NITRO) arm(j, 2, SMALL);
      else if (t === BOMB) arm(j, 2, BLAST);
      else if (t === ANT) put(j, FIRE);
      else if (t === PLANT || t === FLOWER || t === SEED || t === TIP || t === CLOTH) { if ((rand() & 7) === 0) put(j, FIRE); }
      else if (t === WOOD) { if ((rand() & 15) === 0) { T[j] = EMBER; A[j] = 70 + rand() % 110; C[j] = rand() & 3; } }
      else if (t === LOG) { if (A[j] === 0) { A[j] = 20; C[j] = rand() & 3; } }
    }

    // A flame at `from` licks cell n. True if the flame was put out.
    function lick(n, from) {
      switch (T[n]) {
        case WATER: case MUD:
          T[from] = STEAM; A[from] = 50 + rand() % 70; C[from] = rand() & 3;
          return true;
        case WOOD:
          if (rand() % 100 < 10) { T[n] = EMBER; A[n] = 70 + rand() % 110; C[n] = rand() & 3; }
          break;
        case PLANT: case TIP: case FLOWER: case SEED: case CLOTH:
          if (rand() & 1) put(n, FIRE);
          break;
        case ANT: put(n, FIRE); break;
        case NITRO: arm(n, 2, SMALL); break;
        case BOMB: arm(n, 2, BLAST); break;
        case FWORK: if ((rand() & 3) === 0) launch(n); break;
        case LOG: if (A[n] === 0) { A[n] = 20; C[n] = rand() & 3; } break;
      }
      return false;
    }

    // A blast of radius R at cell i. The middle is burnt away; further out,
    // walls and loose grains are thrown clear and land as rubble. Blocks and
    // the edge of the grid are all that shrug it off. Only the middle of a
    // blast cuts steel.
    function explode(i, R) {
      const cx = i % W, cy = (i / W) | 0, R2 = R * R, core = R2 * 0.36, push = R > 10 ? 1.5 : 1;
      T[i] = EMPTY;
      for (let dy = -R; dy <= R; dy++) {
        const y = cy + dy;
        if (y < 1 || y >= H - 1) continue;
        for (let dx = -R; dx <= R; dx++) {
          const x = cx + dx;
          if (x < 1 || x >= W - 1) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 > R2 - rand() % (R * 2)) continue;          // a ragged edge
          const j = y * W + x, t = T[j];
          switch (t) {
            case EDGE: case INK: case BLOCK: case FUSE: case ROCKET: case FLARE: break;
            case NITRO: arm(j, 1 + (rand() & 3), SMALL); break;
            case BOMB: arm(j, 2 + (rand() & 3), BLAST); break;
            case FWORK: launch(j); break;
            case WOOD: case LOG:
              if (d2 < core) put(j, FIRE);
              else { T[j] = EMBER; A[j] = 60 + rand() % 90; C[j] = rand() & 3; }
              break;
            case WATER: case MUD: case ACID:
              T[j] = STEAM; A[j] = 40 + rand() % 80; C[j] = rand() & 3; S[j] = tick;
              break;
            case STEEL:
              if (d2 > core) break;
              // falls through
            case MASON: case GLASS: case NEON: case VENT: case RUBBLE: case SAND: case IRON: case ASH: case SEED: {
              if (d2 < core * 0.5) { T[j] = FIRE; A[j] = 6 + rand() % 22; C[j] = A[j]; S[j] = tick; break; }
              // Thrown clear; it lands as rubble in its own colour, or as the grain it was.
              const kind = HOLDS[t] ? RUBBLE : t, d = Math.sqrt(d2) + 0.5, f = (0.8 + unit() * 1.4) * push;
              T[j] = EMPTY;
              if (!emit(x + 0.5, y + 0.5, dx / d * f + (unit() - 0.5) * 0.4, dy / d * f - 0.9, 0, kind, C[j])) T[j] = kind;
              break;
            }
            default:
              T[j] = FIRE; A[j] = 6 + rand() % 22; C[j] = A[j]; S[j] = tick;
          }
        }
      }
      // A big one blows the windows out well beyond the crater.
      if (R > 10) {
        const far = Math.round(R * 1.8);
        for (let dy = -far; dy <= far; dy++) {
          const y = cy + dy;
          if (y < 1 || y >= H - 1) continue;
          for (let dx = -far; dx <= far; dx++) {
            const x = cx + dx;
            if (x < 1 || x >= W - 1 || dx * dx + dy * dy > far * far) continue;
            const j = y * W + x;
            if (T[j] === GLASS && (rand() & 1)) crumble(j);
          }
        }
      }
      for (let k = 0, n = 6 + R; k < n; k++) {
        const a = unit() * 6.2832, sp = (0.6 + unit() * 1.2) * push;
        emit(cx + 0.5, cy + 0.5, Math.cos(a) * sp, Math.sin(a) * sp - 0.3, 14 + rand() % 16, 0, 16 + (rand() & 31));
      }
      dirty = true;
    }

    function bloom(i) {
      const h = (rand() % PETALS.length) << 1;
      T[i] = FLOWER; C[i] = h | 1;
      for (let n = 0; n < 4; n++) {
        const j = i + NB4[n];
        if (T[j] === EMPTY) { T[j] = FLOWER; C[j] = h; }
      }
    }

    // ---- movement ---------------------------------------------------------
    // Falling through clear air covers up to three cells a tick.
    function fall(i, b) {
      swap(i, T[b + W] === EMPTY ? (T[b + W + W] === EMPTY ? b + W + W : b + W) : b);
    }

    function powder(i, d) {
      const b = i + W, tb = T[b];
      if (tb === EMPTY) { fall(i, b); return true; }
      if (D[tb] < d) { if (rand() & 3) swap(i, b); return true; }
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
      if (T[u + dx] === EMPTY) { swap(i, u + dx); return true; }
      if (T[u] === EMPTY) { swap(i, u); return true; }
      if (dx && T[i + dx] === EMPTY) { swap(i, i + dx); return true; }
      return false;
    }

    // ---- one tick ---------------------------------------------------------
    function step() {
      tick = tick % 255 + 1;
      frame++;
      const ltr = frame & 1;
      for (let y = H - 2; y >= 1; y--) {
        const row = y * W;
        for (let k = 1; k < W - 1; k++) {
          const i = row + (ltr ? k : W - 1 - k);
          const t = T[i];
          if (t < SAND || S[i] === tick) continue;
          switch (t) {
            case SAND: case FWORK: case RUBBLE: powder(i, 6); break;
            case ASH: powder(i, 5); break;
            case IRON: powder(i, 9); break;
            case WATER: liquid(i, 2, 12); break;
            case MUD: liquid(i, 3, 4); break;       // thick: it slumps into a low mound
            case NITRO: liquid(i, 4, 6); break;

            case ACID: {
              const n = i + NB4[rand() & 3], tn = T[n];
              if (EATS[tn]) {
                if ((rand() & 255) < EATS[tn]) {
                  if (HOLDS[tn]) dirty = true;
                  if ((rand() & 3) === 0) { T[n] = SMOKE; A[n] = 12 + (rand() & 15); C[n] = rand() & 3; } else T[n] = EMPTY;
                  if (rand() & 1) { T[i] = EMPTY; break; }           // used up
                }
              } else if (tn === WATER && (rand() & 15) === 0) { T[i] = WATER; C[i] = rand() & 3; break; }   // watered down
              liquid(i, 2, 9);
              break;
            }

            case BOMB:
              // Falls with a bright tail, and goes off where it comes to rest.
              if (powder(i, 6)) emit(i % W + 0.5, ((i / W) | 0) + 0.5, 0, 0, 5, COLD, 4 + (rand() & 15));
              else arm(i, 1, BLAST);
              break;

            case FIRE: {
              const life = A[i];
              if (life <= 1) {
                if ((rand() & 7) === 0) { T[i] = SMOKE; A[i] = 24 + (rand() & 31); C[i] = rand() & 3; }
                else T[i] = EMPTY;
                break;
              }
              A[i] = life - 1; C[i] = life - 1;
              if (lick(i + NB4[rand() & 3], i)) break;
              if (rand() & 1) {
                const u = i - W, dx = rand() % 3 - 1;
                if (T[u + dx] === EMPTY) swap(i, u + dx);
                else if (T[u] === EMPTY) swap(i, u);
              }
              break;
            }

            case SMOKE: {
              const a = A[i];
              if (a === 0) { T[i] = EMPTY; break; }
              A[i] = a - 1;
              if (rand() & 1) rise(i);
              break;
            }

            case STEAM: {
              const a = A[i];
              if (a === 0) {                       // half of it comes back down as rain
                if (rand() & 1) { T[i] = WATER; C[i] = rand() & 3; } else T[i] = EMPTY;
                break;
              }
              if ((rand() & 3) === 0) A[i] = a - 1;
              if (rand() & 1) rise(i);
              break;
            }

            case SEED: {
              if (powder(i, 6)) break;
              // At rest: a touch of water or mud and it sprouts.
              const n = i + NB4[rand() & 3], tn = T[n];
              if (tn === WATER || tn === MUD) {
                T[n] = EMPTY;
                T[i] = TIP;
                A[i] = tn === MUD ? 44 + rand() % 36 : 14 + rand() % 18;
                C[i] = tn === MUD ? 3 : 1;
                dirty = true;
              }
              break;
            }

            case PLANT: {
              // Now and then a stem beside water drinks it and puts out a shoot.
              if (rand() & 63) break;
              const n = i + NB4[rand() & 3], tn = T[n];
              if (tn === WATER || tn === MUD) {
                T[n] = TIP; S[n] = tick;
                A[n] = tn === MUD ? 18 + rand() % 20 : 5 + rand() % 9;
                C[n] = tn === MUD ? 3 : 1;
              }
              break;
            }

            case TIP: {
              // C is the pace: 1 on water, 3 on mud. A is how far it can still climb.
              const pace = C[i];
              if ((rand() & 15) >= pace * 3) break;
              const e = A[i];
              if (e === 0) {                         // done climbing: flower, if there is air to flower into
                if (D[T[i - W]] === 0) bloom(i); else { T[i] = PLANT; C[i] = rand() & 3; }
                break;
              }
              const r = rand() % 10, dx = r < 6 ? 0 : r < 8 ? -1 : 1;
              let j = i - W + dx;
              if (!GROW[T[j]]) {
                j = i - W;
                if (!GROW[T[j]]) {
                  j = i - W - dx;
                  if (!GROW[T[j]]) {
                    j = i + (rand() & 1 ? 1 : -1);
                    if (!GROW[T[j]]) { T[i] = PLANT; C[i] = rand() & 3; break; }   // boxed in: just stem
                  }
                }
              }
              const tj = T[j], drank = tj === WATER || tj === MUD;
              T[i] = PLANT; C[i] = rand() & 3;
              T[j] = TIP; S[j] = tick;
              A[j] = drank ? Math.min(e + 3, 120) : e - 1;
              C[j] = tj === MUD ? 3 : pace;
              if (e > 6 && rand() % 100 < 8) {       // fork
                const f = i + (rand() & 1 ? 1 : -1);
                if (T[f] === EMPTY) { T[f] = TIP; A[f] = e >> 1; C[f] = pace; S[f] = tick; }
              }
              break;
            }

            case EMBER: {
              const a = A[i];
              if (a === 0) {
                if (rand() % 5 === 0) { T[i] = ASH; C[i] = rand() & 3; } else T[i] = EMPTY;
                dirty = true;
                break;
              }
              A[i] = a - 1;
              if ((rand() & 7) === 0) C[i] = rand() & 3;        // flicker
              const n = i + NB8[rand() & 7], tn = T[n];
              if (tn === EMPTY) {
                if ((rand() & 3) === 0) put(n, FIRE);
              } else if (tn === WATER || tn === MUD) {
                T[i] = WOOD; C[i] = 4 | (rand() & 3);           // doused, and left charred
                T[n] = STEAM; A[n] = 50 + rand() % 70; C[n] = rand() & 3; S[n] = tick;
              } else if (tn === WOOD) {
                if (rand() % 100 < 34) { T[n] = EMBER; A[n] = 50 + rand() % 70; C[n] = rand() & 3; S[n] = tick; }
              } else lick(n, i);
              break;
            }

            case ANT: {
              let grip = false;
              for (let n = 0; n < 8; n++) if (D[T[i + NB8[n]]] >= 5) { grip = true; break; }
              if (!grip) {
                const b = i + W;
                if (D[T[b]] === 0) swap(i, b);
                else if ((rand() & 3) === 0) {                  // afloat: paddle
                  const j = i + (rand() & 1 ? 1 : -1);
                  if (T[j] === EMPTY) swap(i, j);
                }
                break;
              }
              const n = i + NB8[rand() & 7], tn = T[n];
              if (tn === PLANT || tn === FLOWER || tn === TIP || tn === SEED) {
                if ((rand() & 3) === 0) {
                  let a = A[i] + 1;
                  if (a >= 8) { a = 0; T[n] = ANT; A[n] = 0; C[n] = rand() & 3; S[n] = tick; }   // fed enough for another
                  else T[n] = EMPTY;
                  A[i] = a;
                  dirty = true;
                }
                break;
              }
              if (tn !== EMPTY) break;
              if ((rand() & 3) === 0) {
                for (let k = 0; k < 8; k++) {
                  const q = n + NB8[k];
                  if (q !== i && D[T[q]] >= 5) { swap(i, n); break; }   // only step where there is something to hold
                }
              }
              break;
            }

            case FUSE:
              if (A[i] <= 1) explode(i, C[i] || SMALL); else A[i]--;
              break;

            case ROCKET: case FLARE: {
              // Two cells a tick, straight up with a little weave, until the
              // fuel is gone, something is in the way, or it nears the top
              // (it bursts with room to spare so the burst is not cut off).
              let a = A[i], j = i, gone = false;
              for (let s = 0; s < 2; s++) {
                const u = j - W;
                if (a === 0 || j < 22 * W || D[T[u]] !== 0) { burst(j, t === FLARE); gone = true; break; }
                swap(j, u); j = u; a--;
              }
              if (gone) break;
              if ((rand() & 7) === 0) {
                const side = j + (rand() & 1 ? 1 : -1);
                if (T[side] === EMPTY) { swap(j, side); j = side; }
              }
              A[j] = a;
              emit(j % W + 0.5, ((j / W) | 0) + 1.5, (unit() - 0.5) * 0.3, 0.15 + unit() * 0.3,
                7 + rand() % 8, COLD, 20 + (rand() & 31));
              break;
            }

            case DUST: {
              if (rand() & 1) break;                // drifts at half pace
              // A is how far it still has to float. When that runs out it
              // stays where it is, so stars end up at every height.
              const a = A[i];
              if (a <= 1) { T[i] = STAR; C[i] = rand() & 7; break; }
              A[i] = a - 1;
              C[i] = rand() & 3;                    // glitters on the way
              const u = i - W, dx = rand() % 3 - 1;
              if (T[u + dx] === EMPTY) swap(i, u + dx);
              else if (T[u] === EMPTY) swap(i, u);
              else if (D[T[u]] === 255) {           // under something that stays put: become a star
                if ((rand() & 7) === 0) { T[i] = STAR; C[i] = rand() & 7; }
              } else if (dx && T[i + dx] === EMPTY) swap(i, i + dx);
              break;
            }

            case STAR:
              if ((rand() & 63) === 0) C[i] = rand() & 7;
              break;

            case LOG: {
              // A is its heat. A stray drop only costs it some; it takes a
              // real soaking to put the fire out, and a flame relights it.
              let heat = A[i];
              if (heat === 0) break;
              if (heat < 40 && (rand() & 3) === 0) A[i] = ++heat;
              if ((rand() & 7) === 0) C[i] = rand() & 3;
              const n = i + NB8[rand() & 7], tn = T[n];
              if (tn === EMPTY) {
                if (n < i - 1) { T[n] = FIRE; A[n] = 12 + rand() % 20; C[n] = A[n]; S[n] = tick; }
              } else if (tn === WATER || tn === MUD) {
                T[n] = STEAM; A[n] = 50 + rand() % 70; C[n] = rand() & 3; S[n] = tick;
                heat = heat > 8 ? heat - 8 : 0;
                A[i] = heat;
                if (!heat) C[i] = 4 | (rand() & 3);
              } else lick(n, i);
              break;
            }

            case VENT:
              // A chimney pot: lets a little smoke out now and then.
              if ((rand() & 15) === 0 && T[i - W] === EMPTY) {
                const u = i - W;
                T[u] = SMOKE; A[u] = 34 + (rand() & 31); C[u] = rand() & 3; S[u] = tick;
              }
              break;
          }
        }
      }
      if (nloose) crumbleStep();
      if (frame % (dirty ? 6 : 90) === 0) settle();
      stepParticles();
    }

    // What the fire pen does to a cell that is not air: sets it off.
    function ignite(j) {
      switch (T[j]) {
        case WOOD: T[j] = EMBER; A[j] = 50 + rand() % 70; C[j] = rand() & 3; break;
        case PLANT: case TIP: case FLOWER: case SEED: case ANT: case CLOTH: put(j, FIRE); break;
        case NITRO: arm(j, 2, SMALL); break;
        case BOMB: arm(j, 2, BLAST); break;
        case FWORK: launch(j); break;
        case LOG: if (A[j] === 0) { A[j] = 20; C[j] = rand() & 3; } break;
      }
    }

    // ---- drawing with the pen ----------------------------------------------
    // One press of a round pen of radius r at (cx, cy). EMPTY erases.
    function dab(cx, cy, r, t, hue) {
      if (t === BOMB) {                               // bombs come one at a time, however big the pen
        if ((rand() & 15) === 0) bomb(cx, cy);
        return;
      }
      const rate = RATE[t], r2 = r * r + r;
      for (let dy = -r; dy <= r; dy++) {
        const y = cy + dy;
        if (y < 1 || y >= H - 1) continue;
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx;
          if (x < 1 || x >= W - 1 || dx * dx + dy * dy > r2) continue;
          const j = y * W + x, cur = T[j];
          if (t === EMPTY) {
            if (cur !== EDGE && cur !== EMPTY) { if (HOLDS[cur]) dirty = true; T[j] = EMPTY; }
            continue;
          }
          if (D[cur] !== 0) {                         // only into air; but fire drawn onto a thing lights it
            if (t === FIRE && (rand() & 7) === 0) ignite(j);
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

    // ---- to pixels ----------------------------------------------------------
    // Writes W*H pixels into `out`. Air shows the backdrop; air that last
    // held light fades back to it.
    function render(out) {
      const bg = backdrop;
      let n = 0;
      for (let i = 0; i < N; i++) {
        const t = T[i];
        if (t !== EMPTY) {
          out[i] = PAL[t][C[i]];
          n += COUNTED[t];
          continue;
        }
        const p = out[i], b = bg[i];
        if (p === b) continue;
        if (p >>> 24 === GLOW) {
          const br = b & 255, bgn = b >> 8 & 255, bb = b >> 16 & 255;
          const dr = ((p & 255) - br) * 212 >> 8, dg = ((p >> 8 & 255) - bgn) * 196 >> 8, db = ((p >> 16 & 255) - bb) * 184 >> 8;
          out[i] = dr < 8 && dr > -8 && dg < 8 && dg > -8 && db < 8 && db > -8 ? b
            : (GLOW << 24 | (bb + db) << 16 | (bgn + dg) << 8 | (br + dr));
        } else out[i] = b;
      }
      for (let p = 0; p < np; p++) {
        const j = (qy[p] | 0) * W + (qx[p] | 0);
        if (D[T[j]] !== 0) continue;
        if (qk[p] && qk[p] !== COLD) out[j] = PAL[qk[p]][qc[p]];
        else {
          const l = ql[p];
          out[j] = SPARK[(qc[p] & 0xfc) | (l > 12 ? 3 : l >> 2)];
        }
      }
      dots = n + np;
    }

    clear();
    return {
      W, H, T, A, C, clear, step, render, put, drop, bomb, flare, solid, dab, stroke, emit, settle,
      set backdrop(pixels) { backdrop = pixels; },
      get dots() { return dots; },
      get particles() { return np; },
      get loose() { return nloose; },
    };
  };
})();
