// Every kind of cell the city and the powder are made of, and the paint
// they are drawn in.
//
// A cell has a kind, which says what it does, and a paint, which says what
// colour it is. Paint is an index into one shared palette, so a brick thrown
// out of a wall lands as rubble in that wall's colour, and anything whose
// paint is marked as giving off light (fire, lamps, lit screens) glows.
(function () {
  'use strict';
  const P = window.Powder = window.Powder || {};

  // Kinds before EMBER never do anything by themselves, so the step skips them.
  const NAMES = [
    'EMPTY', 'EDGE', 'GROUND',
    'BRICK', 'CONCRETE', 'WOOD', 'STEEL', 'GLASS', 'FURN', 'METAL', 'DOOR', 'PILLAR', 'SIGN', 'STAIR',
    'EMBER', 'SAND', 'RUBBLE', 'DIRT', 'ASH', 'SHARD', 'WATER',
    'FIRE', 'SMOKE', 'STEAM', 'DUST', 'BOMB', 'FUSE',
  ];
  const K = {};
  NAMES.forEach((n, i) => { K[n] = i; });
  K.ACTIVE = K.EMBER;
  const NT = NAMES.length;

  function table(Type, fill, values) {
    const a = new Type(NT).fill(fill);
    for (const name in values) a[K[name]] = values[name];
    return a;
  }
  const each = (names, v) => { const o = {}; for (const n of names) o[n] = v; return o; };
  const BUILT = ['BRICK', 'CONCRETE', 'WOOD', 'STEEL', 'GLASS', 'FURN', 'METAL', 'DOOR', 'PILLAR', 'SIGN', 'STAIR', 'EMBER'];

  const KIND = {
    // Weight, for things that move: a mover may swap into a cell lighter than
    // itself. 0 is air and gas. Anything at 4 or over is solid to thrown
    // debris, to falling pieces of building and to people's feet.
    D: table(Uint8Array, 255, { EMPTY: 0, FIRE: 0, SMOKE: 0, STEAM: 0, DUST: 0, WATER: 2, ASH: 4,
      SAND: 6, RUBBLE: 6, DIRT: 6, SHARD: 6, BOMB: 6 }),
    // Built: stands only while something holds it up (see struct.js).
    STRUCT: table(Uint8Array, 0, each(BUILT, 1)),
    // Loose grains. A pile passes its weight down to whatever it rests on.
    POWDER: table(Uint8Array, 0, each(['SAND', 'RUBBLE', 'DIRT', 'ASH', 'SHARD', 'BOMB'], 1)),
    MASS: table(Float32Array, 0, { BRICK: 2, CONCRETE: 2, WOOD: 1, STEEL: 3, GLASS: 1, FURN: 0.6, METAL: 1.5,
      DOOR: 1, PILLAR: 2, SIGN: 1, STAIR: 1, EMBER: 1, SAND: 1, RUBBLE: 1.2, DIRT: 1.2, ASH: 0.3, SHARD: 1, BOMB: 1 }),
    // How much weight one cell can carry straight down. Glass carries none.
    // A door is as strong as the wall it is in: seen side on, it stands in
    // for the whole wall at that height.
    BEAR: table(Float32Array, 0, { BRICK: 1200, CONCRETE: 1600, WOOD: 500, STEEL: 3000, FURN: 40, METAL: 300,
      DOOR: 1200, PILLAR: 900, SIGN: 150, STAIR: 500, EMBER: 120 }),
    // What one step sideways costs, out of the 80 a thing may reach out from
    // whatever holds it up: concrete reaches 40 cells, wood 26, brick 20.
    SPAN: table(Uint8Array, 255, { BRICK: 4, CONCRETE: 2, WOOD: 3, STEEL: 1, GLASS: 10, FURN: 4, METAL: 3,
      DOOR: 4, PILLAR: 2, SIGN: 3, STAIR: 3, EMBER: 6 }),
    // How hard a cell is to knock out. Debris and falling pieces have to hit harder than this.
    HARD: table(Uint8Array, 0, { EDGE: 255, GROUND: 150, BRICK: 90, CONCRETE: 110, WOOD: 45, STEEL: 220,
      GLASS: 4, FURN: 20, METAL: 120, DOOR: 40, PILLAR: 120, SIGN: 50, STAIR: 45, EMBER: 15 }),
    // People cannot walk through these. Furniture, appliances, doors, pillars
    // and stairs they pass in front of (they climb a stair by following it:
    // see people.js).
    WALL: table(Uint8Array, 0, each(['EDGE', 'GROUND', 'BRICK', 'CONCRETE', 'WOOD', 'STEEL', 'GLASS',
      'SIGN', 'EMBER', 'SAND', 'RUBBLE', 'DIRT', 'ASH', 'SHARD', 'BOMB'], 1)),
    // Out of 256: the chance that a flame licking it sets it alight.
    // Doors do not burn: one burnt through would take a side of the building with it.
    FLAM: table(Uint8Array, 0, { WOOD: 14, STAIR: 14, FURN: 50, SIGN: 6 }),
    // What a cell lands as after it has been thrown.
    LANDS: table(Uint8Array, 0, Object.assign(each(BUILT, K.RUBBLE), {
      GLASS: K.SHARD, GROUND: K.DIRT, SAND: K.SAND, RUBBLE: K.RUBBLE, DIRT: K.DIRT, ASH: K.ASH,
      SHARD: K.SHARD, WATER: K.WATER, BOMB: K.BOMB })),
  };

  // ---- paint ------------------------------------------------------------------
  // Pixels are 0xAABBGGRR. Anything that gives off light is written with
  // alpha 0xfe: it looks the same, but the glow layer picks it up, and the
  // renderer lets the pixel fade when the cell empties, so fire and sparks
  // leave an afterglow.
  const FLAT = 0xff, LIGHT = 0xfe;
  const PAINT = new Uint32Array(8192);
  PAINT[0] = 0xff000000;
  let used = 1;

  function rgb(r, g, b, a) {
    return (((a === undefined ? FLAT : a) << 24) | (b << 16) | (g << 8) | r) >>> 0;
  }
  function parse(h) {
    const n = parseInt(h.slice(1), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function fmt(c) {
    return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }
  function hex(h, a) { const c = parse(h); return rgb(c[0], c[1], c[2], a); }
  function mix(a, b, t) {
    const x = parse(a), y = parse(b);
    return fmt([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
  }
  function hsl(h, s, l, a) {
    const f = (n) => {
      const k = (n + h * 12) % 12;
      return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return rgb(f(0), f(8), f(4), a);
  }

  // A paint for a colour, the same index each time it is asked for. `lit`
  // marks it as giving off light.
  const seen = new Map();
  function paint(h, lit) {
    const key = lit ? h + '*' : h;
    let n = seen.get(key);
    if (n === undefined) {
      n = used++;
      PAINT[n] = hex(h, lit ? LIGHT : FLAT);
      seen.set(key, n);
    }
    return n;
  }
  // A run of slots for a palette that is filled in by hand below.
  function block(n) { const at = used; used += n; return at; }

  // A paint's colour pulled towards another, by t; the result never glows.
  function toward(c, r, g, b, t) {
    const p = PAINT[c];
    const pr = p & 255, pg = p >> 8 & 255, pb = p >> 16 & 255;
    const n = used++;
    PAINT[n] = rgb(Math.round(pr + (r - pr) * t), Math.round(pg + (g - pg) * t), Math.round(pb + (b - pb) * t));
    return n;
  }
  // Cracked (a wall a blast has shaken) and scorched (a wall a fire has
  // passed). Both are made the first time they are needed, then kept.
  const DARKER = new Uint16Array(8192), CHARRED = new Uint16Array(8192);
  const SPENT = new Uint8Array(8192);    // already darkened or scorched: no further
  function darker(c) {
    if (SPENT[c]) return c;
    let n = DARKER[c];
    if (!n) { n = DARKER[c] = toward(c, 20, 14, 24, 0.32); SPENT[n] = 1; }
    return n;
  }
  function charred(c) {
    if (SPENT[c] === 2) return c;
    let n = CHARRED[c];
    if (!n) { n = CHARRED[c] = toward(c, 34, 22, 20, 0.6); SPENT[n] = 2; DARKER[n] = n; }
    return n;
  }

  // ---- the fixed palettes --------------------------------------------------------
  const PAL = {};
  const fill = (name, list, lit) => {
    PAL[name] = block(list.length);
    list.forEach((h, k) => { PAINT[PAL[name] + k] = hex(h, lit ? LIGHT : FLAT); });
  };
  // Sand: the top six bits are the hue, the low two a grain-to-grain shade.
  PAL.SAND = block(256);
  for (let c = 0; c < 256; c++) PAINT[PAL.SAND + c] = hsl((c >> 2) / 64, 0.92, 0.57 + (c & 3) * 0.035);
  // Fire, by the life it has left: pale yellow down to a dull red.
  PAL.FIRE = block(64);
  for (let c = 0; c < 64; c++) {
    const k = Math.min(1, c / 30);
    PAINT[PAL.FIRE + c] = rgb(Math.round(255 * Math.min(1, 0.5 + k * 0.9)), Math.round(245 * Math.pow(k, 1.5)),
      Math.round(255 * Math.max(0, k - 0.72) * 1.7), LIGHT);
  }
  // Sparks: 64 hues by 4 brightnesses, dimming as they die.
  PAL.SPARK = block(256);
  for (let c = 0; c < 256; c++) PAINT[PAL.SPARK + c] = hsl((c >> 2) / 64, 1, [0.2, 0.36, 0.54, 0.7][c & 3], LIGHT);
  // A fireball's puffs, from just burst to burnt out: white, yellow, orange,
  // red, then smoky. All but the last few give off light.
  PAL.FLAME = block(16);
  ['#fffbe8', '#fff3b0', '#ffe27a', '#ffcf4a', '#ffb43a', '#ff9a2e', '#ff7f24', '#f8651e', '#e84e1c',
    '#cc3c1e', '#a8321f', '#86301f', '#6e3328', '#5c3a35', '#4d3a3d', '#3f3740'].forEach((h, k) => {
    PAINT[PAL.FLAME + k] = hex(h, k < 12 ? LIGHT : FLAT);
  });
  fill('WATER', ['#3b8cff', '#2f7ef2', '#4a97ff', '#2874e6']);
  fill('SMOKE', ['#5d5a72', '#514e65', '#69667f', '#474459']);
  fill('STEAM', ['#8296b0', '#7387a1', '#91a4bc', '#667a94']);
  fill('DUST', ['#8c7f74', '#7d7168', '#9a8d80', '#6f645c']);
  fill('ASH', ['#85817a', '#77736c', '#928e86', '#6a665f']);
  fill('EMBER', ['#ff7a1a', '#ff9d2e', '#e8500f', '#ffc04a'], true);
  fill('CHAR', ['#4a3324', '#3e2b1f', '#55392a', '#33241a']);
  fill('DIRT', ['#6b4a35', '#5e402e', '#7a553c', '#54392a']);
  fill('SHARD', ['#cfe8f2', '#a9d2e6', '#e6f6ff', '#8fc0d8']);
  fill('GLINT', ['#ffffff'], true);
  fill('BOMB', ['#ff3030'], true);
  fill('FUSE', ['#fff6d0'], true);
  fill('INK', ['#f3f0e7', '#96928a', '#4b4944', '#c9c5bb']);

  P.K = K;
  P.KIND = KIND;
  P.NT = NT;
  P.PAINT = PAINT;
  P.PAL = PAL;
  P.paint = paint;
  P.darker = darker;
  P.charred = charred;
  // Back-wall windows, and what each becomes when the glass is blown out:
  // 0 for paint that is not a window, 1 for a hole (the sky shows through),
  // or the paint of the broken window. town.js registers them; blast.js breaks them.
  P.WINDOW = new Uint16Array(8192);
  P.colors = { hex, rgb, hsl, mix, parse, fmt, BLACK: 0xff000000,
    sand: PAINT.subarray(PAL.SAND, PAL.SAND + 256), ink: PAINT.subarray(PAL.INK, PAL.INK + 4) };
})();
