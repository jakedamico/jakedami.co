// The city, built cell by cell into the sim, so every wall, window and sign
// is something the powder can land on, burn, blow up or bring down.
//
// What the old page said is all in here: "Jake D'Amico" is the sign on the
// roof of the long building, the three links are the neon signs on its
// front, and "building stuff." is the banner the crane is holding up.
//
// buildCity lays it out for the grid it is given: a long street on a wide
// screen, three buildings and a crane on a phone. The same grid always gets
// the same city.
(function () {
  'use strict';
  const P = window.Powder = window.Powder || {};
  const F = P.font, K = P.K, paint = P.paint;

  const NAME = "Jake D'Amico", NAME_LINES = ['Jake', "D'Amico"], TAGLINE = 'building stuff.';
  const WIDE = 560;                // grids at least this many cells wide get the long street

  // ---- small tools ----------------------------------------------------------
  function rng(seed) {             // mulberry32: the same numbers every time
    let a = seed >>> 0;
    return () => {
      a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hash(x, y) {            // a fixed scramble of a cell's position, for texture
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
    h = Math.imul(h ^ h >>> 13, 1274126177);
    return (h ^ h >>> 16) >>> 0;
  }
  const parse = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const fmt = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  function mix(a, b, t) {
    const x = parse(a), y = parse(b);
    return fmt([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
  }
  const lighten = (h, t) => mix(h, '#ffffff', t), darken = (h, t) => mix(h, '#000000', t);

  // ---- the sky behind it all ---------------------------------------------------
  // Not part of the sim: a picture the empty cells show. Dusk, the sun just
  // down on the left, the colour banded and dithered like the rest; a thin
  // moon, a few stars, long clouds lit from below, and two rows of far-off
  // buildings in silhouette.
  const SKY = [[0, '#05071a'], [0.26, '#0a0c2b'], [0.45, '#17123f'], [0.6, '#33194f'], [0.72, '#5e2256'],
    [0.82, '#96304f'], [0.9, '#cb5642'], [1, '#f0a04e']];
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const bayer = (x, y) => (BAYER[(x & 3) + (y & 3) * 4] + 0.5) / 16;
  function skyAt(t) {
    for (let k = 1; k < SKY.length; k++) {
      if (t <= SKY[k][0]) return mix(SKY[k - 1][1], SKY[k][1], (t - SKY[k - 1][0]) / (SKY[k][0] - SKY[k - 1][0]));
    }
    return SKY[SKY.length - 1][1];
  }
  function tint(px, hexc, t) {       // a sky pixel nudged towards a colour
    const c = parse(hexc), r = px & 255, g = px >> 8 & 255, b = px >> 16 & 255;
    return P.colors.rgb(Math.round(r + (c[0] - r) * t), Math.round(g + (c[1] - g) * t), Math.round(b + (c[2] - b) * t));
  }
  function paintSky(W, H, G) {
    const px = new Uint32Array(W * H).fill(P.colors.BLACK);
    const BANDS = 24, band = [];
    for (let k = 0; k <= BANDS; k++) band.push(P.colors.hex(skyAt(k / BANDS)));
    const sunX = W * 0.22, R = rng(77);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        // The warm band climbs a little higher over where the sun went down.
        const lift = 0.12 * Math.exp(-Math.pow((x - sunX) / (W * 0.3), 2));
        const t = Math.min(1, y / G * (1 + lift)) * BANDS;
        const k = Math.min(BANDS - 1, t | 0);
        px[y * W + x] = band[t - k > bayer(x, y) ? k + 1 : k];
      }
    }
    const stars = [P.colors.hex('#565a85'), P.colors.hex('#8d91bb'), P.colors.hex('#d5d8f2')];
    for (let n = Math.round(W * G / 1000); n > 0; n--) {
      const x = (R() * W) | 0, y = (Math.pow(R(), 1.8) * G * 0.55) | 0, v = R();
      px[y * W + x] = stars[v < 0.55 ? 0 : v < 0.9 ? 1 : 2];
    }
    // A thin moon, high and to the left of middle.
    {
      const mx = Math.round(W * 0.4), my = Math.round(G * 0.13), r = Math.max(5, Math.round(W / 110)), c = P.colors.hex('#f4ecd2');
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r * r && (dx - r * 0.45) * (dx - r * 0.45) + (dy + r * 0.2) * (dy + r * 0.2) > r * r * 0.86) px[(my + dy) * W + mx + dx] = c;
      }
    }
    // Clouds: long, flat underneath and lumpy on top, pink where the last light catches them.
    for (let n = Math.max(3, Math.round(W / 150)); n > 0; n--) {
      const cx = R() * W, cy = G * (0.16 + R() * 0.4), a = 34 + R() * W * 0.11, b = 2.5 + R() * 4.5;
      for (let y = Math.floor(cy - b - 2); y <= cy + b + 2; y++) {
        for (let x = Math.floor(cx - a); x <= cx + a; x++) {
          if (x < 0 || x >= W || y < 1 || y >= G) continue;
          const u = (x - cx) / a, v = (y - cy) / b;
          const d = u * u + v * v * (v < 0 ? 1 : 2.4) + (v < 0 ? 0.3 : 0.08) * Math.sin(x * 0.19 + n * 2.1) + 0.12 * Math.sin(x * 0.07 + n);
          if (d > 1 || (d > 0.6 && bayer(x, y) < (d - 0.6) / 0.4)) continue;
          px[y * W + x] = v > 0 ? tint(px[y * W + x], '#ff8468', 0.3) : tint(px[y * W + x], '#9c8fd0', 0.2);
        }
      }
    }
    // Far buildings: a hazy row, then a darker one in front of it with a few lit windows.
    const rows = [{ c: '#3d2053', lo: 0.26, hi: 0.5, wmin: 10, wmax: 30, lit: 0 },
      { c: '#1f1238', lo: 0.14, hi: 0.36, wmin: 12, wmax: 34, lit: 0.05 }];
    const glow = P.colors.hex('#c98f5a');
    for (const row of rows) {
      const c = P.colors.hex(row.c);
      for (let x = 0; x < W;) {
        const w = (row.wmin + R() * (row.wmax - row.wmin)) | 0, h = (G * (row.lo + R() * (row.hi - row.lo))) | 0;
        const step = R() < 0.3 ? (w / 4) | 0 : 0;        // some have a narrower top
        for (let yy = G - h; yy < G; yy++) {
          const inset = step && yy < G - h + step * 2 ? step : 0;
          for (let xx = x + inset; xx < Math.min(W, x + w - inset); xx++) {
            px[yy * W + xx] = row.lit && (xx - x) % 3 === 1 && (yy - G + h) % 4 === 2 && R() < row.lit ? glow : c;
          }
        }
        x += w + ((R() * 4) | 0);
      }
    }
    return px;
  }

  // ---- the city ------------------------------------------------------------------
  P.buildCity = function (sim, labels) {
    const W = sim.W, H = sim.H, wide = W >= WIDE;
    const R = rng(20261215);
    const depth = wide ? 12 : 8;                 // rows of ground under the street
    const G = H - 1 - depth;                     // the first row of ground; things stand on the row above
    const snug = !wide && G < 300;               // a short phone: everything on the hall packs closer
    const M = K.MASON, GL = K.GLASS, ST = K.STEEL, NE = K.NEON, CL = K.CLOTH, WD = K.WOOD;
    const city = { name: null, links: [], windows: [], roofs: [], sign: null };

    const put = (x, y, t, c) => sim.solid(x, y, t, c);
    // A filled rectangle. `c` is a paint, or a function of the cell that
    // returns one (or -1 to leave that cell alone).
    function box(x, y, w, h, t, c) {
      const f = typeof c === 'function';
      for (let yy = y; yy < y + h; yy++) {
        for (let xx = x; xx < x + w; xx++) {
          const v = f ? c(xx, yy) : c;
          if (v >= 0) put(xx, yy, t, v);
        }
      }
    }
    function line(x0, y0, x1, y1, t, c) {
      const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let e = dx - dy;
      for (;;) {
        put(x0, y0, t, c);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * e;
        if (e2 > -dy) { e -= dy; x0 += sx; }
        if (e2 < dx) { e += dx; y0 += sy; }
      }
    }
    // The highest thing standing in columns x0..x1 (a row number; G if nothing).
    function skyline(x0, x1) {
      let top = G;
      for (let x = Math.max(1, x0); x <= Math.min(W - 2, x1); x++) {
        for (let y = 1; y < top; y++) if (sim.T[y * W + x] !== K.EMPTY) { top = y; break; }
      }
      return top;
    }

    // ---- paints ----
    // A wall colour and the shades that go with it. Light comes from the
    // left, where the sun went down, so left edges are warm and right ones dark.
    const tone = (h) => ({
      base: paint(h), lite: paint(lighten(h, 0.14)), dim: paint(darken(h, 0.1)), deep: paint(darken(h, 0.34)),
      joint: paint(darken(h, 0.2)), rim: paint(mix(lighten(h, 0.2), '#ff9d6b', 0.3)),
    });
    const BRICK = tone('#8c4838'), UMBER = tone('#75503f'), SLATE = tone('#465570'), STONE = tone('#a48a6a'),
      CREAM = tone('#b9ab8e'), CONCRETE = tone('#666c7a');
    const STEEL_D = paint('#232732'), STEEL_M = paint('#4b5565'), STEEL_L = paint('#77839a'), CABLE = paint('#9aa3b5');
    const OXIDE = paint('#a4513a'), OXIDE_L = paint('#c66b4d'), OXIDE_D = paint('#7a3a2a');
    const CRANE = paint('#f0b322'), CRANE_D = paint('#b97f10'), CRANE_L = paint('#ffd45c');
    const SLATE_ROOF = paint('#2c3142'), BOARD = paint('#12141c'), ASPHALT = paint('#262a36'), PAVING = paint('#6c7180'),
      PAVING_D = paint('#555a68'), EARTH = paint('#3d302b'), EARTH_D = paint('#33282a'), PEBBLE = paint('#5a4a42');
    const SHEET = paint('#f1ecdf'), SHEET_D = paint('#cfc8b8'), INKED = paint('#1a1c26'), NET = paint('#ff7a2e');
    const HAZARD = paint('#f2c230'), HAZARD_D = paint('#1c1c22');
    // Lit windows, warm first; the list is drawn from its front most of the time.
    const LIT = ['#ffd98a', '#ffc56a', '#ffe7b3', '#ffb85c', '#a8d8ff', '#ff9ad0'].map((h) => paint(h, true));
    const BLIND = paint('#e3a65a', true);
    // Dark windows mirror the sky: mauve high up, deep blue near the street.
    const DUSK = ['#57406f', '#463964', '#35325a', '#27304f', '#1c2740'].map((h) => paint(h));
    const GLINT = paint('#7c86b0');
    const dusk = (y) => DUSK[Math.max(0, Math.min(4, (y / G * 5) | 0))];
    // The glass tower's curtain wall, top to bottom, plain and with a sheen across it.
    const TEAL = ['#79c4c4', '#62b0b8', '#4f9aab', '#3f859c', '#33708c', '#295d7c', '#214c6b', '#1b3e5b'];
    const CURTAIN = TEAL.map((h) => paint(h)), SHEEN = TEAL.map((h) => paint(mix(lighten(h, 0.2), '#ffb59a', 0.22)));
    const LAMP = paint('#ffe2a0', true), BEACON = paint('#ff3b3b', true), BULB = paint('#fff2d2', true);
    // Each link's sign has its own colours, letter by letter.
    const NEONS = [
      ['#59b4ff'],
      ['#f4efff', '#d9c9ff'],
      ['#ff4f9e', '#ff5f8c', '#ff7377', '#ff8a63', '#ffa152', '#ffb648', '#ffc646', '#ffb648', '#ffa152'],
    ].map((list) => list.map((h) => paint(h, true)));
    const AWNINGS = [['#2f6fd0', '#e9eef7'], ['#3a3f4e', '#c9ccd6'], ['#e0457f', '#ffd9a8']].map((p) => p.map((h) => paint(h)));

    // ---- parts of buildings ----
    function wall(x0, y0, w, h, tn, brick) {
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          let c;
          const lx = x - x0, ly = y - y0, n = hash(x, y) & 15;
          if (lx < 2) c = tn.rim;
          else if (w - lx <= 2) c = tn.deep;
          else if (brick && (ly % 3 === 2 || (lx + (((ly / 3) | 0) & 1) * 3) % 6 === 5)) c = tn.joint;
          else c = brick ? (n === 0 ? tn.lite : n < 3 ? tn.dim : tn.base) : n === 0 ? tn.dim : tn.base;
          put(x, y, M, c);
        }
      }
    }

    // One window. Lit ones glow; dark ones mirror the sky and catch a glint.
    function win(x, y, w, h, lit, rate) {
      if (lit === undefined) lit = R() < (rate === undefined ? 0.4 : rate);
      const c = lit ? LIT[(R() * R() * LIT.length) | 0] : 0;
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(xx, yy, GL, lit ? c : dusk(yy));
      if (lit) { if (h > 5 && R() < 0.4) box(x, y, w, 2, GL, BLIND); }
      else { put(x, y, GL, GLINT); if (w > 3) put(x + 1, y, GL, GLINT); }
      city.windows.push([x, y, w, h]);
    }

    function antenna(x, y, h) {                 // y: the roof's top row
      line(x, y - 1, x, y - h, ST, STEEL_M);
      box(x - 2, y - (h * 0.55 | 0), 5, 1, ST, STEEL_M);
      box(x - 1, y - (h * 0.8 | 0), 3, 1, ST, STEEL_M);
      put(x, y - h - 1, NE, BEACON);
    }

    function waterTower(cx, y) {
      line(cx - 4, y - 1, cx - 4, y - 8, ST, STEEL_D);
      line(cx + 4, y - 1, cx + 4, y - 8, ST, STEEL_D);
      line(cx - 4, y - 1, cx + 4, y - 8, ST, STEEL_D);
      line(cx + 4, y - 1, cx - 4, y - 8, ST, STEEL_D);
      box(cx - 6, y - 9, 13, 1, ST, STEEL_D);
      box(cx - 5, y - 19, 11, 10, WD, (xx) => ((xx - cx) & 1 ? 0 : 1) + (xx > cx + 2 ? 2 : 0));
      box(cx - 5, y - 17, 11, 1, ST, STEEL_D);
      box(cx - 5, y - 12, 11, 1, ST, STEEL_D);
      for (let k = 0; k < 5; k++) box(cx - 6 + k, y - 20 - k, 13 - 2 * k, 1, M, SLATE_ROOF);
    }

    function chimney(x, y, tn) {
      box(x, y - 9, 5, 9, M, (xx, yy) => ((yy - y) % 3 === 0 ? tn.joint : xx === x ? tn.rim : xx === x + 4 ? tn.deep : tn.base));
      box(x - 1, y - 10, 7, 1, M, tn.lite);
      sim.solid(x + 2, y - 11, K.VENT, STEEL_D);
    }

    function acUnit(x, y) {
      box(x, y - 5, 8, 5, ST, (xx, yy) => (yy === y - 5 ? STEEL_L : (xx - x) % 2 ? STEEL_M : STEEL_D));
    }

    // A tree: a trunk and a few overlapping rounds of leaves, lit from the
    // upper left. A blossom tree is the same in pink and white.
    function tree(cx, y, r, blossom) {
      const trunk = r + 3;
      box(cx - 1, y - trunk, 2, trunk, WD, (xx) => (xx < cx ? 2 : 3));
      const rounds = [[0, -trunk - r + 2, r], [-r + 2, -trunk - 1, r - 2], [r - 2, -trunk - 2, r - 2]];
      for (let dy = -trunk - 2 * r; dy <= -trunk + r; dy++) {
        for (let dx = -2 * r; dx <= 2 * r; dx++) {
          let inside = false, v = 9;
          for (const [ox, oy, rr] of rounds) {
            const ax = dx - ox, ay = dy - oy;
            if (ax * ax + ay * ay * 1.25 <= rr * rr) { inside = true; v = Math.min(v, (ax + ay) / rr); }
          }
          if (!inside) continue;
          const n = hash(cx + dx, y + dy) & 7;
          const shade = v < -0.7 ? 2 : v < 0.1 ? (n < 2 ? 2 : 0) : v < 0.7 ? (n < 2 ? 0 : 1) : 3;
          if (blossom) sim.solid(cx + dx, y + dy, K.FLOWER, n === 0 ? 6 : n === 1 ? 7 : shade === 3 ? 4 : shade === 2 ? 6 : 0);
          else sim.solid(cx + dx, y + dy, K.PLANT, shade);
        }
      }
    }

    function lamp(x, y) {
      box(x - 1, y - 2, 3, 2, ST, STEEL_D);
      line(x, y - 3, x, y - 22, ST, STEEL_D);
      box(x, y - 23, 5, 1, ST, STEEL_D);
      box(x + 3, y - 22, 3, 2, NE, LAMP);
    }

    // A neon sign: a dark board with the word in lit tube. Returns where it
    // is and which cells are its letters, so the real link can sit over it
    // and tell when the sign has been wrecked.
    function sign(x, y, w, h, label, s, n) {
      box(x, y, w, h, M, BOARD);
      box(x, y, w, 1, ST, STEEL_M); box(x, y + h - 1, w, 1, ST, STEEL_D);
      box(x, y, 1, h, ST, STEEL_M); box(x + w - 1, y, 1, h, ST, STEEL_D);
      const tw = F.measure(label) * s, tx = x + ((w - tw) >> 1), ty = y + ((h - 9 * s) >> 1) + (s > 1 ? 1 : 0);
      const cells = [], tubes = NEONS[n % NEONS.length];
      F.draw(label, tx, ty, s, (px, py, k) => {
        put(px, py, NE, tubes[k % tubes.length]);
        cells.push(py * W + px);
      });
      city.links.push({ x, y, w, h, cells });
    }

    // Letters standing on a rail. Any piece of a letter that does not reach
    // the rail (the dot of an i, the apostrophe) gets a thin pin down to
    // whatever is under it, so nothing in the sign hangs in the air.
    function letters(text, x, y, s, railY) {
      const w = F.measure(text) * s, h = railY - y;
      const bits = new Uint8Array(w * h);
      F.draw(text, 0, 0, s, (px, py) => { if (py < h && px < w) bits[py * w + px] = 1; });
      for (let i = 0; i < bits.length; i++) {
        if (bits[i]) put(x + i % w, y + ((i / w) | 0), NE, BULB);
      }
      const seen = new Uint8Array(w * h), todo = [];
      const flood = () => {
        while (todo.length) {
          const i = todo.pop(), cx = i % w, cy = (i / w) | 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const j = ny * w + nx;
            if (bits[j] && !seen[j]) { seen[j] = 1; todo.push(j); }
          }
        }
      };
      for (let cx = 0; cx < w; cx++) { const i = (h - 1) * w + cx; if (bits[i]) { seen[i] = 1; todo.push(i); } }
      flood();
      for (let i = bits.length - 1; i >= 0; i--) {       // from the bottom up, so each loose piece is met at its lowest cell
        if (!bits[i] || seen[i]) continue;
        let x0 = i % w, x1 = x0;
        const cy = (i / w) | 0;
        while (x0 > 0 && bits[cy * w + x0 - 1]) x0--;
        const px = (x0 + x1) >> 1;
        for (let py = cy + 1; py < h && !bits[py * w + px]; py++) put(x + px, y + py, ST, STEEL_M);
        seen[i] = 1; todo.push(i);
        flood();
      }
    }

    // The name, in lit letters on a steel frame on a roof. One line, or two
    // with the shorter centred over the longer.
    function nameSign(x, roofY, lines, s) {
      const legs = 8, rail = 2, wmax = Math.max.apply(null, lines.map((l) => F.measure(l) * s));
      let railY = roofY - legs - rail;
      const lowest = railY;
      const count = Math.max(2, Math.round(wmax / 26));
      for (let k = 0; k <= count; k++) {
        const lx = x + Math.round(k * (wmax - 2) / count);
        box(lx, railY + rail, 2, legs, ST, STEEL_M);
        if (k < count) {
          const nx = x + Math.round((k + 1) * (wmax - 2) / count);
          if (k & 1) line(lx + 2, roofY - 1, nx - 1, railY + rail, ST, STEEL_D);
          else line(lx + 2, railY + rail, nx - 1, roofY - 1, ST, STEEL_D);
        }
      }
      let top = railY;
      for (let n = lines.length - 1; n >= 0; n--) {
        box(x - 2, railY, wmax + 4, rail, ST, (xx, yy) => (yy === railY ? STEEL_L : STEEL_M));
        const lw = F.measure(lines[n]) * s, ly = railY - 7 * s;
        letters(lines[n], x + ((wmax - lw) >> 1), ly, s, railY);
        top = ly;
        railY = ly - s - rail;
      }
      if (lines.length > 1) {                         // posts at each end tie the rails together
        const upper = top + 7 * s;
        box(x - 2, upper, 2, lowest - upper, ST, STEEL_M);
        box(x + wmax, upper, 2, lowest - upper, ST, STEEL_M);
      }
      city.name = { x, y: top, w: wmax, h: roofY - top };
    }

    // A cloth banner with the tagline on it, hung by two cables from hangY.
    function banner(cx, y, text, s, hangY) {
      const w = F.measure(text) * s + 12, h = 9 * s + 6, x = cx - (w >> 1);
      box(x, y, w, h, CL, (xx, yy) => ((xx - x) % 29 === 14 || yy === y + h - 1 || xx === x + w - 1 ? SHEET_D : SHEET));
      box(x - 1, y - 1, w + 2, 1, ST, STEEL_M);
      box(x - 1, y + h, w + 2, 1, ST, STEEL_D);
      F.draw(text, x + 6, y + 3, s, (px, py) => put(px, py, CL, INKED));
      line(x + 5, y - 2, x + 5, hangY, ST, CABLE);
      line(x + w - 6, y - 2, x + w - 6, hangY, ST, CABLE);
      city.sign = { x, y, w, h };
      return { x, y, w, h };
    }

    // ---- kinds of building ----
    // Each takes its left edge, width and height, and stands on the street.

    // Brick walk-up: rows of sash windows, a cornice, a fire escape, and a
    // water tower or a chimney on the roof.
    function tenement(x, w, h, tn, o) {
      const top = G - h, gf = 17, fh = 13, ww = 5, wh = 8, gap = 4;
      wall(x, top, w, h, tn, true);
      const cols = Math.max(2, Math.floor((w - 8 + gap) / (ww + gap)));
      const x1 = x + ((w - (cols * (ww + gap) - gap)) >> 1);
      const floors = Math.max(1, Math.floor((h - gf - 7) / fh));
      const rowY = (f) => G - gf - (f + 1) * fh + 3;
      for (let f = 0; f < floors; f++) {
        for (let c = 0; c < cols; c++) {
          const wx = x1 + c * (ww + gap), wy = rowY(f);
          box(wx - 1, wy - 1, ww + 2, 1, M, tn.deep);
          win(wx, wy, ww, wh);
          box(wx - 1, wy + wh, ww + 2, 1, M, tn.lite);
        }
      }
      box(x - 1, top, w + 2, 2, M, tn.lite);
      for (let i = 0; i < w; i += 2) put(x + i, top + 2, M, tn.deep);
      box(x, G - 2, w, 2, M, tn.deep);
      // Street level: a door under a middle column, windows under the rest.
      const mid = cols >> 1;
      for (let c = 0; c < cols; c++) {
        const wx = x1 + c * (ww + gap);
        if (c === mid) {
          box(wx - 1, G - 13, ww + 2, 13, WD, (xx, yy) => ((xx + (yy >> 2)) & 1 ? 2 : 3));
          box(wx, G - 12, ww, 3, GL, LIT[0]);
          put(wx + ww - 1, G - 6, ST, STEEL_L);
        } else {
          box(wx - 1, G - 14, ww + 2, 1, M, tn.deep);
          win(wx, G - 13, ww, 8);
          box(wx - 1, G - 5, ww + 2, 1, M, tn.lite);
        }
      }
      if (o.escape && cols >= 3 && floors >= 2) {     // a zigzag of iron down the front
        const a = o.escape < 0 ? 0 : cols - 2, bx0 = x1 + a * (ww + gap) - 2, bx1 = bx0 + 2 * ww + gap + 3;
        for (let f = 0; f < floors; f++) {
          const by = rowY(f) + wh + 2;
          box(bx0, by, bx1 - bx0 + 1, 1, ST, STEEL_D);
          box(bx0, by - 4, bx1 - bx0 + 1, 1, ST, STEEL_D);
          for (let xx = bx0; xx <= bx1; xx += 3) box(xx, by - 3, 1, 3, ST, STEEL_D);
          if (f < floors - 1) line(f & 1 ? bx1 - 2 : bx0 + 2, by - 1, f & 1 ? bx0 + 2 : bx1 - 2, by - fh + 1, ST, STEEL_D);
        }
        for (let yy = rowY(0) + wh + 3; yy < G - 5; yy += 2) put(bx0 + 3, yy, ST, STEEL_D);
      }
      if (o.tower) waterTower(x + (w * 0.68 | 0), top);
      if (o.chimney) chimney(x + (w * 0.2 | 0), top, tn);
      city.roofs.push({ x: x + (w >> 1), y: top });
    }

    // Concrete office block: bands of glass, lit in runs, plant on the roof.
    function office(x, w, h, tn) {
      const top = G - h, gf = 18, fh = 10;
      wall(x, top, w, h, tn, false);
      const floors = Math.max(1, Math.floor((h - gf - 5) / fh));
      const panes = Math.max(2, Math.floor((w - 8) / 7)), x1 = x + ((w - panes * 7 + 1) >> 1);
      for (let f = 0; f < floors; f++) {
        const y = G - gf - (f + 1) * fh + 3;
        let run = 0, lit = false;
        for (let p = 0; p < panes; p++) {
          if (run-- <= 0) { lit = R() < 0.36; run = (R() * 3) | 0; }
          win(x1 + p * 7, y, 6, 5, lit);
          if (p) box(x1 + p * 7 - 1, y, 1, 5, ST, STEEL_D);
        }
        box(x1 - 1, y + 5, panes * 7 + 1, 1, M, tn.deep);
      }
      // A glazed lobby under a thin steel canopy.
      box(x + 4, G - 14, w - 8, 12, GL, LIT[2]);
      for (let xx = x + 4; xx < x + w - 4; xx += 8) box(xx, G - 14, 1, 12, ST, STEEL_D);
      box(x + 2, G - 16, w - 4, 2, ST, (xx, yy) => (yy === G - 16 ? STEEL_L : STEEL_D));
      box(x, G - 2, w, 2, M, tn.deep);
      box(x, top, w, 2, M, tn.lite);
      acUnit(x + 5, top);
      if (w > 50) tree(x + w - 14, top, 5, false);
      antenna(x + (w * 0.42 | 0), top, 18);
      city.roofs.push({ x: x + (w >> 1), y: top });
    }

    // Glass tower: a curtain wall that fades from pale at the top to deep
    // blue at the street, a sheen running across it, a stepped crown, a spire.
    function glassTower(x, w, h) {
      const top = G - h;
      const body = (bx, by, bw, bh) => {
        for (let y = by; y < by + bh; y++) {
          const k = Math.max(0, Math.min(7, ((y - top) / h * 8) | 0));
          for (let xx = bx; xx < bx + bw; xx++) {
            const lx = xx - bx, ly = y - top;
            if (lx === 0) put(xx, y, ST, STEEL_L);
            else if (lx === bw - 1) put(xx, y, ST, STEEL_D);
            else if (lx % 6 === 0 || ly % 9 === 0) put(xx, y, ST, STEEL_D);
            else {
              const hh = hash(((lx / 6) | 0) + bx * 7, (ly / 9) | 0);
              if ((hh & 15) < 2) put(xx, y, GL, LIT[hh >> 4 & 1]);
              else put(xx, y, GL, (lx + ly * 0.6) % 58 < 11 ? SHEEN[k] : CURTAIN[k]);
            }
          }
        }
      };
      const inset = Math.max(4, (w / 7) | 0);
      body(x + 2 * inset, top, w - 4 * inset, 9);
      body(x + inset, top + 9, w - 2 * inset, 9);
      body(x, top + 18, w, h - 18);
      box(x + 3, G - 13, w - 6, 11, GL, LIT[2]);
      for (let xx = x + 3; xx < x + w - 3; xx += 7) box(xx, G - 13, 1, 11, ST, STEEL_D);
      box(x, G - 2, w, 2, ST, STEEL_D);
      const cx = x + (w >> 1);
      line(cx, top - 1, cx, top - 26, ST, STEEL_M);
      box(cx - 1, top - 8, 3, 8, ST, STEEL_M);
      put(cx, top - 27, NE, BEACON);
      city.roofs.push({ x: x + inset + 2, y: top + 9 });
    }

    // Stone tower in three tiers, all upright piers and strips of window, a
    // stepped crown and a spire.
    function deco(x, w, h, tn) {
      const top = G - h;
      const tiers = [[0, Math.round(h * 0.4), h], [Math.max(3, (w / 9) | 0), Math.round(h * 0.18), Math.round(h * 0.4)],
        [Math.max(6, (w / 5) | 0), 0, Math.round(h * 0.18)]];
      for (const [inset, from, to] of tiers) {
        const tx = x + inset, tw = w - 2 * inset, ty = top + from, th = to - from;
        wall(tx, ty, tw, th, tn, false);
        for (let xx = tx + 3; xx + 2 <= tx + tw - 3; xx += 5) {
          for (let yy = ty + 5; yy + 7 < ty + th - (to === h ? 20 : 1); yy += 9) {
            const lit = R() < 0.3;
            for (let k = 0; k < 7; k++) { put(xx, yy + k, GL, lit ? LIT[0] : dusk(yy + k)); put(xx + 1, yy + k, GL, lit ? LIT[0] : dusk(yy + k)); }
            city.windows.push([xx, yy, 2, 7]);
          }
        }
        box(tx - 1, ty, tw + 2, 2, M, tn.lite);
        box(tx, ty + 2, tw, 1, M, tn.deep);
      }
      // A tall arched doorway, lit from inside.
      const cx = x + (w >> 1);
      box(cx - 5, G - 15, 10, 15, GL, LIT[2]);
      box(cx - 4, G - 17, 8, 2, GL, LIT[2]);
      box(cx - 2, G - 18, 4, 1, GL, LIT[2]);
      box(cx - 1, G - 15, 2, 15, M, tn.deep);
      box(x, G - 2, cx - 5 - x, 2, M, tn.deep); box(cx + 5, G - 2, x + w - cx - 5, 2, M, tn.deep);
      const crown = tiers[2][0];
      for (let k = 1; k <= 3; k++) box(x + crown + k * 3, top - k * 4, w - 2 * crown - k * 6, 4, M, (xx, yy) => (yy === top - k * 4 ? tn.lite : tn.base));
      line(cx, top - 13, cx, top - 30, ST, STEEL_M);
      put(cx, top - 31, NE, BEACON);
      city.roofs.push({ x: x + crown + 1, y: top });
    }

    // One shopfront: the link's neon sign, a striped awning, a lit window.
    function shop(x, w, y0, y1, label, n) {         // rows y0..y1-1 of the ground floor
      sign(x, y0, w, 24, label, 2, n);
      const [a, b] = AWNINGS[n % AWNINGS.length];
      box(x, y0 + 25, w, 4, CL, (xx) => (((xx - x) >> 2) & 1 ? b : a));
      for (let xx = x; xx < x + w; xx++) if ((xx - x) % 4 !== 3) put(xx, y0 + 29, CL, ((xx - x) >> 2) & 1 ? b : a);
      const wy = y0 + 31;
      box(x + 2, wy, w - 4, y1 - wy, GL, LIT[n === 1 ? 2 : 0]);
      for (let xx = x + 2; xx < x + w - 2; xx += 11) box(xx, wy, 1, y1 - wy, ST, STEEL_D);
      box(x + 2, wy, w - 4, 1, ST, STEEL_D);
    }

    // The long building on a wide screen: three shops with doors between
    // them, a row of tall arched windows above, and the name on the roof.
    function hall(x, w) {
      const tn = CREAM, gf = 48, uf = 34, cap = 10, h = gf + uf + cap, top = G - h;
      wall(x, top, w, h, tn, false);
      box(x, G - 3, w, 3, M, tn.deep);
      const sw = labels.map((l) => F.measure(l) * 2 + 10);
      const doorW = Math.max(14, Math.floor((w - 12 - sw.reduce((a, b) => a + b, 0)) / Math.max(1, labels.length - 1)));
      let cx = x + ((w - sw.reduce((a, b) => a + b, 0) - doorW * (labels.length - 1)) >> 1);
      labels.forEach((label, n) => {
        shop(cx, sw[n], G - gf + 2, G - 3, label, n);
        cx += sw[n];
        if (n < labels.length - 1) {              // a doorway between this shop and the next
          const dx = cx + ((doorW - 10) >> 1);
          box(cx + 1, G - gf + 2, doorW - 2, gf - 5, M, tn.lite);
          box(dx, G - 21, 10, 18, WD, (xx, yy) => (xx === dx + 4 || xx === dx + 5 ? 3 : (yy & 7) === 0 ? 1 : 2));
          box(dx, G - 26, 10, 4, GL, LIT[0]);
          box(dx + 3, G - 32, 4, 2, NE, LAMP);
          cx += doorW;
        }
      });
      // Belt course, then the arched windows of the upper floor.
      box(x, G - gf - 1, w, 2, M, tn.lite);
      box(x, G - gf + 1, w, 1, M, tn.deep);
      const count = Math.max(3, Math.floor((w - 14) / 21)), pitch = (w - 14) / count;
      for (let k = 0; k < count; k++) {
        const ax = x + 7 + Math.round(k * pitch + (pitch - 9) / 2), ay = G - gf - uf + 6, lit = R() < 0.55;
        const c = lit ? LIT[k % 3] : 0;
        const pane = (xx, yy) => put(xx, yy, GL, lit ? c : dusk(yy));
        for (let yy = ay + 3; yy < ay + 23; yy++) for (let xx = ax; xx < ax + 9; xx++) pane(xx, yy);
        for (let xx = ax + 1; xx < ax + 8; xx++) pane(xx, ay + 2);
        for (let xx = ax + 2; xx < ax + 7; xx++) pane(xx, ay + 1);
        for (let xx = ax + 3; xx < ax + 6; xx++) pane(xx, ay);
        box(ax + 4, ay, 1, 23, M, tn.deep);
        box(ax, ay + 11, 9, 1, M, tn.deep);
        box(ax - 1, ay + 23, 11, 1, M, tn.lite);
        put(ax + 4, ay - 1, M, tn.lite);
        city.windows.push([ax, ay + 3, 4, 8], [ax + 5, ay + 3, 4, 8], [ax, ay + 12, 4, 11], [ax + 5, ay + 12, 4, 11]);
      }
      // Cornice and parapet.
      box(x - 1, top + 4, w + 2, 2, M, tn.lite);
      for (let i = 0; i < w; i += 3) put(x + i, top + 6, M, tn.deep);
      box(x, top, w, 1, M, tn.lite);
      for (const px of [x, x + w - 5]) box(px, top + 6, 5, h - 9, M, (xx) => (xx === px ? tn.rim : xx === px + 4 ? tn.deep : tn.lite));
      nameSign(x + ((w - F.measure(NAME) * 5) >> 1), top, [NAME], 5);
      city.roofs.push({ x: x + 4, y: top }, { x: x + w - 5, y: top });
    }

    // The same building on a phone: narrower and taller, the three signs
    // stacked up its front, the name in two lines on the roof.
    function hallTall(x, w) {
      const tn = CREAM, gf = snug ? 24 : 30, sh = snug ? 21 : 24, gap = snug ? 2 : 4, cap = 9;
      const h = gf + labels.length * (sh + gap) + gap + cap, top = G - h;
      wall(x, top, w, h, tn, false);
      box(x, G - 3, w, 3, M, tn.deep);
      labels.forEach((label, n) => sign(x + 7, G - gf - (labels.length - n) * (sh + gap), w - 14, sh, label, 2, n));
      // Street level: double doors with a lit window either side.
      const cx = x + (w >> 1);
      box(cx - 7, G - gf + 8, 14, gf - 11, WD, (xx, yy) => (xx === cx - 1 || xx === cx ? 3 : (yy & 7) === 0 ? 1 : 2));
      box(cx - 7, G - gf + 3, 14, 4, GL, LIT[0]);
      const ww = Math.max(12, cx - 7 - x - 14);
      for (const wx of [x + 8, x + w - 8 - ww]) {
        box(wx, G - gf + 5, ww, gf - 10, GL, LIT[2]);
        box(wx + (ww >> 1), G - gf + 5, 1, gf - 10, ST, STEEL_D);
        box(wx - 1, G - 5, ww + 2, 1, M, tn.lite);
      }
      box(x - 1, top + 4, w + 2, 2, M, tn.lite);
      for (let i = 0; i < w; i += 3) put(x + i, top + 6, M, tn.deep);
      box(x, top, w, 1, M, tn.lite);
      for (const px of [x, x + w - 5]) box(px, top + 6, 5, h - 9, M, (xx) => (xx === px ? tn.rim : xx === px + 4 ? tn.deep : tn.lite));
      const s = Math.max(2, Math.min(4, Math.floor((w - 6) / F.measure(NAME_LINES[1]))));
      const nw = Math.max.apply(null, NAME_LINES.map((l) => F.measure(l) * s));
      nameSign(x + ((w - nw) >> 1), top, NAME_LINES, s);
      city.roofs.push({ x: x + 3, y: top }, { x: x + w - 4, y: top });
    }

    // A building going up: finished floors at the bottom, bare floor slabs
    // above, open steel at the top, a hoarding round the base. Returns where
    // the crane's mast stands.
    function site(x, w, h) {
      const top = G - h, bays = Math.max(3, Math.round(w / 14)), fh = 12;
      const colX = (k) => x + Math.round(k * (w - 2) / bays);
      const floors = Math.floor(h / fh), done = Math.round(floors * 0.42), decked = Math.round(floors * 0.75);
      for (let f = 0; f < floors; f++) {
        const y = G - (f + 1) * fh;                // the beam at the top of this storey
        if (f < done) {
          wall(x, y, w, fh, CONCRETE, false);
          for (let k = 0; k < bays; k++) win(colX(k) + 4, y + 4, colX(k + 1) - colX(k) - 6, 5, undefined, 0.22);
        } else if (f < decked) {
          box(x, y, w, 3, M, (xx, yy) => (yy === y ? CONCRETE.lite : CONCRETE.dim));
          if ((f - done) % 2 === 0) {               // orange netting on the outer bay
            const nx = f & 1 ? colX(bays - 1) + 2 : colX(0) + 2, nw = colX(1) - colX(0) - 2;
            box(nx, y + 3, nw, fh - 3, CL, (xx, yy) => ((xx + yy) & 1 ? NET : -1));
          }
        }
      }
      for (let f = done; f <= floors; f++) box(x, G - f * fh, w, 2, ST, (xx, yy) => (yy === G - f * fh ? OXIDE_L : OXIDE));
      for (let k = 0; k <= bays; k++) box(colX(k), G - floors * fh, 2, (floors - done) * fh, ST, (xx) => (xx === colX(k) ? OXIDE_L : OXIDE_D));
      for (let f = decked; f < floors; f++) {       // a cross-brace here and there in the bare frame
        const k = (f * 2 + 1) % bays, y = G - (f + 1) * fh;
        line(colX(k) + 2, y + 2, colX(k + 1) - 1, y + fh - 1, ST, OXIDE_D);
        line(colX(k + 1) - 1, y + 2, colX(k) + 2, y + fh - 1, ST, OXIDE_D);
      }
      // Hoarding: boards with a hazard stripe along the top.
      box(x, G - 11, w, 11, WD, (xx, yy) => ((xx - x) % 9 === 0 ? 3 : (xx + yy) & 7 ? 0 : 1));
      box(x, G - 13, w, 2, M, (xx, yy) => (((xx - x + (yy & 1) * 2) >> 2) & 1 ? HAZARD : HAZARD_D));
      return { top: G - floors * fh, mast: colX(1) + 3 };
    }

    // The tower crane: a lattice mast up through the site, a long jib out
    // over the street, a short one behind with the counterweight, and the
    // ties from the cat-head that hold them up.
    function crane(mx, footY, jibY, tipX, backX) {
      const beam = (x, y, w, h, c0, c1) => box(x, y, w, h, ST, (xx, yy) => (yy === y ? c1 : c0));
      for (let y = jibY; y < footY; y++) {
        put(mx, y, ST, CRANE_L); put(mx + 5, y, ST, CRANE_D);
        const k = (y - jibY) % 10;
        if (k < 5) { put(mx + 1 + k, y, ST, CRANE); } else { put(mx + 9 - k, y, ST, CRANE); }
        if (k === 0) box(mx + 1, y, 4, 1, ST, CRANE);
      }
      // Jib: two chords and a zigzag between them.
      beam(tipX, jibY, mx - tipX, 1, CRANE, CRANE_L);
      beam(tipX, jibY + 5, mx - tipX, 1, CRANE_D, CRANE_D);
      for (let x = tipX; x < mx; x++) { const k = (mx - x) % 8; put(x, jibY + 1 + (k < 4 ? k : 8 - k), ST, CRANE); }
      box(tipX, jibY, 1, 6, ST, CRANE);
      // Counter-jib and its weights.
      beam(mx + 6, jibY + 2, backX - mx - 6, 1, CRANE, CRANE_L);
      beam(mx + 6, jibY + 5, backX - mx - 6, 1, CRANE_D, CRANE_D);
      for (let x = mx + 6; x < backX; x += 4) box(x, jibY + 2, 1, 4, ST, CRANE);
      box(backX - 13, jibY + 6, 12, 8, M, (xx, yy) => ((xx - backX) % 4 === 0 ? CONCRETE.deep : yy === jibY + 6 ? CONCRETE.lite : CONCRETE.base));
      // Cab, slung under the jib beside the mast.
      box(mx + 6, jibY + 6, 9, 7, ST, (xx, yy) => (yy === jibY + 6 ? CRANE_L : xx === mx + 14 ? CRANE_D : CRANE));
      box(mx + 8, jibY + 8, 5, 3, GL, LIT[0]);
      // Cat-head and ties.
      const ax = mx + 2, ay = jibY - 16;
      line(mx, jibY - 1, ax, ay, ST, CRANE); line(mx + 5, jibY - 1, ax + 1, ay, ST, CRANE_D);
      line(ax, ay, tipX + Math.round((mx - tipX) * 0.18), jibY - 1, ST, CABLE);
      line(ax, ay, tipX + Math.round((mx - tipX) * 0.56), jibY - 1, ST, CABLE);
      line(ax + 1, ay, backX - 3, jibY + 1, ST, CABLE);
      put(ax, ay - 1, NE, BEACON); put(tipX, jibY - 1, NE, BEACON);
    }

    // ---- the ground ----
    for (let y = G; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const n = hash(x, y) & 31;
        let c;
        if (y === G) c = x % 9 === 0 ? PAVING_D : PAVING;
        else if (y === G + 1) c = PAVING_D;
        else if (y < G + 4) c = ASPHALT;
        else c = n === 0 ? PEBBLE : n < 9 ? EARTH_D : EARTH;
        put(x, y, M, c);
      }
    }

    // ---- laying the street out ----
    // Each part has a least width; `drop` says which to leave out first when
    // the grid is too narrow, and `grow` which take up the slack. There is
    // always clear air between one building and the next (cornices overhang
    // by a cell at most), so each stands or falls on its own: nothing is
    // held up by leaning on a neighbour.
    const tall = Math.max(0.72, Math.min(1.4, (G - 30) / 375));   // how much sky there is to build into
    const slim = !wide && W < 290;                // a small phone: a narrower hall, the name a size down
    const nameW = F.measure(NAME) * 5;
    const parts = wide ? [
      { key: 'glass', w: 54, grow: 2, max: 76, drop: 4 },
      { key: 'gap', w: 3, drop: 4 },
      { key: 'alley', w: 12, drop: 2 },
      { key: 'tenement', w: 70, grow: 3, max: 96, drop: 5 },
      { key: 'gap', w: 3, drop: 5 },
      { key: 'park', w: 46, grow: 1, max: 70, drop: 1 },
      { key: 'hall', w: nameW + 14 },
      { key: 'gap', w: 3 },
      { key: 'office', w: 58, grow: 2, max: 84, drop: 3 },
      { key: 'gap', w: 3, drop: 3 },
      { key: 'site', w: 74, grow: 1, max: 92 },
      { key: 'gap', w: 3, drop: 6 },
      { key: 'deco', w: 40, grow: 1, max: 54, drop: 6 },
    ] : [
      { key: 'glass', w: slim ? 40 : 46, grow: 2, max: 64 },
      { key: 'gap', w: 3 },
      { key: 'tenement', w: 62, grow: 2, max: 80, drop: 2 },
      { key: 'gap', w: 3, drop: 2 },
      { key: 'hallTall', w: slim ? 118 : 150, grow: 1, max: slim ? 130 : 164 },
      { key: 'gap', w: 3 },
      { key: 'site', w: slim ? 54 : 62, grow: 2, max: 84 },
      { key: 'gap', w: 3, drop: 3 },
      { key: 'deco', w: 38, grow: 1, max: 50, drop: 3 },
    ];
    const room = W - 10;
    const total = () => parts.reduce((a, p) => a + p.w, 0);
    while (total() > room) {
      let worst = 0;
      for (const p of parts) if (p.drop && p.drop < (worst || 99)) worst = p.drop;
      if (!worst) break;
      for (let k = parts.length - 1; k >= 0; k--) if (parts[k].drop === worst) parts.splice(k, 1);
    }
    for (let pass = 0; pass < 3; pass++) {           // hand the slack to whatever can still grow
      const growers = parts.filter((p) => p.grow && p.w < p.max);
      const slack = room - total(), share = growers.reduce((a, p) => a + p.grow, 0);
      if (slack <= 0 || !share) break;
      for (const p of growers) p.w = Math.min(p.max, p.w + Math.floor(slack * p.grow / share));
    }
    let x = Math.max(4, (W - total()) >> 1);
    for (const p of parts) { p.x = x; x += p.w; }
    const part = (key) => parts.find((p) => p.key === key);

    // ---- building it ----
    let yard = null, home = null;
    for (const p of parts) {
      if (p.key === 'glass') glassTower(p.x, p.w, Math.round((wide ? 285 : 205) * tall));
      else if (p.key === 'tenement') tenement(p.x, p.w, Math.round((wide ? 150 : 150) * Math.min(tall, 1.15)), wide ? BRICK : UMBER, { escape: 1, tower: true, chimney: true });
      else if (p.key === 'office') office(p.x, p.w, Math.round(172 * Math.min(tall, 1.15)), SLATE);
      else if (p.key === 'deco') deco(p.x, p.w, Math.round((wide ? 232 : 190) * tall), STONE);
      else if (p.key === 'hall') { hall(p.x, p.w); home = p; }
      else if (p.key === 'hallTall') { hallTall(p.x, p.w); home = p; }
      else if (p.key === 'site') yard = Object.assign({ x: p.x, w: p.w }, site(p.x, p.w, Math.round((wide ? 212 : 204) * tall)));
    }

    // The crane goes up last, once it is known what its banner has to clear.
    // On a wide screen the banner hangs out to the left of the site, past
    // the end of the name; on a phone it hangs over the name.
    {
      // The banner's lettering drops a size if the full one would not fit under the sky.
      const fits = (s) => skyline(4, W - 5) - 9 - (9 * s + 6) - 22 - 18 >= 4;
      const s = wide || fits(2) ? 2 : 1, bw = F.measure(TAGLINE) * s + 12, bh = 9 * s + 6;
      const cx = wide ? Math.min(yard.mast - 24 - (bw >> 1), home.x + home.w - 18) : Math.max(8 + (bw >> 1), Math.min(home.x + (home.w >> 1), yard.mast - 14 - (bw >> 1)));
      const clear = skyline(cx - (bw >> 1) - 2, cx + (bw >> 1) + 2);
      const by = clear - 9 - bh;                    // banner's top row
      const jibY = Math.max(20, Math.min(yard.top - 26, by - (snug ? 14 : 22)));
      const tipX = Math.max(5, cx - (bw >> 1) - 14);
      crane(yard.mast, G, jibY, tipX, Math.min(W - 5, yard.mast + 6 + Math.round((yard.mast - tipX) * 0.2) + 14));
      banner(cx, Math.max(by, jibY + 16), TAGLINE, s, jibY + 6);
    }

    // ---- the street ----
    const park = part('park');
    if (park) {
      const c = park.x + (park.w >> 1);
      // A sandpit someone has already been at: a heap in layers of colour.
      for (let k = 0; k < 8; k++) {
        for (let dx = -(8 - k); dx <= 8 - k; dx++) sim.solid(c + dx, G - 1 - k, K.SAND, ((150 + k * 24) & 0xfc) | (hash(dx, k) & 3));
      }
      box(c - 10, G - 2, 1, 2, WD, 3); box(c + 10, G - 2, 1, 2, WD, 3);
      tree(park.x + 9, G, 8, true);
      tree(park.x + park.w - 8, G, 7, false);
    }
    const alley = part('alley');
    if (alley) {
      // A fire in an oil drum, between two walls that will not catch.
      const c = alley.x + (alley.w >> 1);
      box(c - 3, G - 8, 7, 8, ST, (xx, yy) => (yy === G - 6 || yy === G - 3 ? OXIDE_D : xx === c - 3 ? OXIDE_L : OXIDE));
      for (let dx = -2; dx <= 2; dx++) sim.solid(c + dx, G - 9, K.LOG, dx & 3, 40);
    }
    lamp(home.x - 3, G);
    if (!park && !wide) tree(parts[0].x + parts[0].w - 9, G, 6, true);

    // Switches one window on or off, if it is still in one piece. `pick`
    // and `tint` are numbers from 0 to 1: which window, and which light.
    const lights = new Set(LIT.concat(BLIND));
    city.flick = function (pick, tint) {
      const w = city.windows[(pick * city.windows.length) | 0];
      if (!w) return;
      const [wx, wy, ww, wh] = w, first = (wy + wh - 1) * W + wx;
      if (sim.T[first] !== GL) return;
      const off = lights.has(sim.C[first]), c = LIT[(tint * tint * LIT.length) | 0];
      for (let yy = wy; yy < wy + wh; yy++) {
        for (let xx = wx; xx < wx + ww; xx++) {
          const i = yy * W + xx;
          if (sim.T[i] === GL) sim.C[i] = off ? (yy === wy && xx < wx + 2 ? GLINT : dusk(yy)) : c;
        }
      }
    };

    sim.backdrop = paintSky(W, H, G);
    city.ground = G;
    return city;
  };
})();
