// The street: a row of small buildings, open at the front like doll's
// houses, so you see into every floor: the rooms and what is in them, the
// stairs between floors, and the people.
//
// Everything here is built out of cells, so all of it can burn, fall and
// be blown apart. The wallpaper and back-wall windows are the back layer (B)
// behind the cells: you see them through the empty rooms, and they go when
// the building round them goes.
//
// The same seed and grid size always give the same street.
(function () {
  'use strict';
  const P = window.Powder;
  const K = P.K, paint = P.paint, mix = P.colors.mix;
  const { GROUND, BRICK, CONCRETE, WOOD, STEEL, GLASS, FURN, METAL, DOOR, STAIR, WATER } = K;

  const FH = 10;           // floor to floor, in cells: a slab, then nine rows of room
  const RUN = 10;          // a stair climbs one floor in ten steps, one across for each one up

  function rng(seed) {     // mulberry32
    let a = seed >>> 0;
    return () => {
      a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hash(x, y) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
    h = Math.imul(h ^ h >>> 13, 1274126177);
    return (h ^ h >>> 16) >>> 0;
  }
  const lighten = (h, t) => mix(h, '#ffffff', t);
  const darken = (h, t) => mix(h, '#000000', t);
  // Sun from the left: left faces warm, right faces cool and dark.
  const sunlit = (h) => mix(lighten(h, 0.16), '#ff9a6a', 0.22);
  const shaded = (h) => mix(darken(h, 0.3), '#2a2850', 0.18);

  // ---- colours -------------------------------------------------------------------
  const FABRIC = ['#d9534f', '#3f8fd2', '#4fb069', '#e8a33d', '#9b6bd1', '#e06c9f', '#2fb3a6', '#f0d264', '#ff7a45'];
  const TIMBER = ['#8a5a36', '#a06a40', '#6e4528', '#b98a5a'];
  const BOOKS = ['#d9534f', '#3f8fd2', '#4fb069', '#e8a33d', '#9b6bd1', '#f2efe8', '#2fb3a6', '#f0d264'];
  const LEAVES = ['#3f9f4f', '#2f8a45', '#5cbf5a'];
  // Rooms are lit: wallpapers warm and fairly bright, so the people stand out against them.
  const PAPERS = ['#d8b26a', '#8fbf9f', '#d99a8a', '#9fb0d8', '#d8a0c0', '#c4cf8a', '#e8cf9f', '#8fc4d4',
    '#b9a0d4', '#e0b48a', '#a8c8b0', '#d4a8a8'];
  const OFFICE_PAPERS = ['#d6dae4', '#c4d4e4', '#dcd8cc', '#b8cfd8', '#e4d4c4'];
  const HALL = '#7a6f78';

  const STYLES = {
    walkup: { wall: BRICK, walls: ['#8e3b2e', '#9a4a35', '#7d3a30', '#a65a3c', '#874232'], floor: WOOD,
      floors: ['#7a4b30', '#865636', '#6e4429'], brick: true, rooms: 'home', roof: ['tank', 'chimney', 'tank'] },
    stucco: { wall: CONCRETE, walls: ['#6fb39c', '#e09a78', '#9a8cc8', '#e0bf62', '#dc8898', '#7ea8cf', '#c9d47a'],
      floor: WOOD, floors: ['#8a5a36', '#7a4b30'], rooms: 'home', roof: ['garden', 'dish', 'garden'] },
    tower: { wall: CONCRETE, walls: ['#b3aa9e', '#9aa2ae', '#c4a88a', '#a89a8e'], floor: CONCRETE,
      floors: ['#8d8b8f', '#9a979a'], bands: true, rooms: 'home', roof: ['antenna', 'tank', 'ac'] },
    office: { glass: true, wall: STEEL, walls: ['#5d8fa8', '#6a9cb4', '#4f7e9c', '#6e8fb8'], floor: CONCRETE,
      floors: ['#8a8e98', '#9599a3'], rooms: 'work', roof: ['ac', 'antenna', 'ac'] },
  };

  // ---- furniture ----------------------------------------------------------------------
  // Each piece is drawn in rows, top first, standing on the floor. Letters
  // are looked up in what `keys` returns: [kind, colour, lit]. A dot is air.
  const P2 = {
    sofa: { art: ['.bbbbb.', 'asssssa', 'addddda'], keys: (R) => { const f = pick(R, FABRIC); return {
      b: [FURN, f], s: [FURN, lighten(f, 0.18)], a: [FURN, darken(f, 0.18)], d: [FURN, darken(f, 0.45)] }; } },
    table: { art: ['ttttt', '.l.l.', '.l.l.'], keys: (R) => { const w = pick(R, TIMBER); return {
      t: [FURN, lighten(w, 0.1)], l: [FURN, darken(w, 0.2)] }; } },
    chair: { art: ['b..', 'b..', 'bss', 'l.l'], keys: (R) => { const w = pick(R, TIMBER); return {
      b: [FURN, w], s: [FURN, lighten(w, 0.15)], l: [FURN, darken(w, 0.25)] }; } },
    lamp: { art: ['sss', '.p.', '.p.', '.p.', '.p.', 'ppp'], keys: () => ({
      s: [FURN, '#ffd98a', true], p: [METAL, '#3a3640'] }) },
    shelf: { art: ['wwww', 'w12w', 'wwww', 'w34w', 'wwww', 'w56w', 'wwww'], keys: (R) => { const w = pick(R, TIMBER), k = {
      w: [FURN, w] }; for (let n = 1; n <= 6; n++) k[n] = [FURN, pick(R, BOOKS)]; return k; } },
    bed: { art: ['h.......f', 'hppbbbbbf', 'hwwwwwwwf'], keys: (R) => { const w = pick(R, TIMBER), f = pick(R, FABRIC); return {
      h: [FURN, w], f: [FURN, w], p: [FURN, '#f4f1ea'], b: [FURN, f], w: [FURN, darken(w, 0.25)] }; } },
    tv: { art: ['sssss', 'sssss', '..k..', 'ccccc'], keys: (R) => ({
      s: [FURN, pick(R, ['#8fd0ff', '#b4f0d0', '#ffd0f0']), true], k: [METAL, '#2a2830'], c: [FURN, pick(R, TIMBER)] }) },
    fridge: { art: ['www', 'wwh', 'www', 'ggg', 'wwh', 'www', 'www'], keys: () => ({
      w: [METAL, '#eef0f2'], h: [METAL, '#9aa0a8'], g: [METAL, '#b8bcc4'] }) },
    counter: { art: ['ttttrrtt', 'cchcchcc', 'cccccccc'], keys: (R) => { const c = pick(R, ['#e8e2d4', '#7fb8c8', '#e8a87c', '#9fc49a']); return {
      t: [FURN, '#d8d4cc'], r: [FURN, '#ff5a30', true], c: [FURN, c], h: [METAL, '#6a6670'] }; } },
    plant: { art: ['.l.', 'lLl', '.l.', 'ppp'], keys: (R) => ({
      l: [FURN, pick(R, LEAVES)], L: [FURN, pick(R, ['#ff6f9c', '#ffd23f', '#5cbf5a'])], p: [FURN, '#c0623e'] }) },
    desk: { art: ['..mm..', '..k...', 'dddddd', 'd....d'], keys: (R) => ({
      m: [FURN, pick(R, ['#a8d8ff', '#c8f0ff', '#b0ffd8']), true], k: [METAL, '#3a3a44'], d: [FURN, pick(R, ['#d8d0c0', '#a07850', '#e8e8ec'])] }) },
    seat: { art: ['b..', 'bss', '.k.'], keys: (R) => { const f = pick(R, ['#3a3a48', '#3f8fd2', '#d9534f', '#2fb3a6']); return {
      b: [FURN, f], s: [FURN, lighten(f, 0.15)], k: [METAL, '#2a2a30'] }; } },
    tub: { art: ['m.....m', 'mwwwwwm', 'mmmmmmm'], keys: () => ({ m: [METAL, '#f2f2f4'], w: [WATER] }) },
    cooler: { art: ['bb', 'bb', 'ww', 'ww', 'ww'], keys: () => ({ b: [FURN, '#7fc8ff', true], w: [METAL, '#e8eaee'] }) },
    filing: { art: ['fff', 'fhf', 'fff', 'fhf', 'fff'], keys: () => ({ f: [METAL, '#8a909a'], h: [METAL, '#c8ccd4'] }) },
    meeting: { art: ['ttttttttt', '.l.....l.', '.l.....l.'], keys: (R) => { const w = pick(R, ['#6e4528', '#d8d0c0']); return {
      t: [FURN, w], l: [FURN, darken(w, 0.3)] }; } },
    goods: { art: ['ssssss', 's1234s', 'ssssss', 's5678s', 'ssssss', 's9abcs', 'ssssss'], keys: (R) => { const k = {
      s: [FURN, pick(R, ['#e8e2d4', '#8a5a36', '#7a8a9a'])] }; for (const n of '123456789abc') k[n] = [FURN, pick(R, BOOKS.concat(FABRIC))]; return k; } },
    till: { art: ['....rr', 'tttttt', 'cccccc'], keys: (R) => { const c = pick(R, FABRIC); return {
      r: [FURN, '#8affb0', true], t: [FURN, '#e8e2d4'], c: [FURN, c] }; } },
    stool: { art: ['ss', '.l', '.l'], keys: (R) => ({ s: [FURN, pick(R, FABRIC)], l: [METAL, '#4a4650'] }) },
    cafe: { art: ['ttt', '.l.', '.l.'], keys: () => ({ t: [FURN, '#f2efe8'], l: [METAL, '#4a4650'] }) },
    desk2: { art: ['tttttttt', 'cccccccc', 'cccccccc'], keys: (R) => { const c = pick(R, ['#3a6a8a', '#8a3a4a', '#2f6a5a']); return {
      t: [FURN, '#e8e2d4'], c: [FURN, c] }; } },
  };
  const ROOMS = {
    living: ['sofa', 'lamp', 'tv', 'plant', 'shelf', 'table'],
    kitchen: ['fridge', 'counter', 'table', 'chair', 'plant'],
    bedroom: ['bed', 'lamp', 'shelf', 'plant'],
    bath: ['tub', 'plant'],
    office: ['desk', 'seat', 'desk', 'seat', 'plant', 'cooler', 'filing'],
    meeting: ['chair', 'meeting', 'chair', 'tv'],
    shop: ['goods', 'till', 'plant', 'goods'],
    cafe: ['cafe', 'stool', 'cafe', 'counter', 'plant'],
    lobby: ['plant', 'desk2', 'sofa', 'plant'],
  };
  function pick(R, list) { return list[(R() * list.length) | 0]; }

  P.buildTown = function (world, opts) {
    opts = opts || {};
    const sim = world.sim, W = sim.W, H = sim.H, T = sim.T, C = sim.C, A = sim.A, B = sim.B;
    const people = world.people;
    const R = rng(opts.seed || 20261215);
    const ri = (a, b) => a + ((R() * (b - a + 1)) | 0);
    const chance = (p) => R() < p;

    const depth = Math.max(12, Math.round(H * 0.065));
    const G = H - 1 - depth;                     // the street: the first row of ground
    const town = { G, buildings: [] };

    function put(x, y, t, c) {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return;
      const i = y * W + x;
      T[i] = t; C[i] = c; A[i] = 0;
    }
    function back(x, y, c) {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return;
      B[y * W + x] = c;
    }

    // ---- the ground ----
    {
      const PAVE = paint('#938a93'), PAVE_D = paint('#7a727f'), KERB = paint('#5d5664');
      const SOIL = ['#4a3328', '#43302a', '#523a2d', '#3d2b24'].map((h) => paint(h));
      const DEEP = ['#33241e', '#2c201b'].map((h) => paint(h)), STONE = paint('#6e5a4c');
      for (let y = G; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const d = y - G, n = hash(x, y) & 31;
          let c;
          if (d === 0) c = x % 7 === 0 ? PAVE_D : PAVE;
          else if (d === 1) c = PAVE_D;
          else if (d === 2) c = KERB;
          else if (n === 0) c = STONE;
          else c = d > depth * 0.6 ? DEEP[n & 1] : SOIL[(n + (y >> 2)) & 3];
          put(x, y, GROUND, c);
        }
      }
    }

    // ---- laying out the street ----
    // Buildings of 34 to 46 cells, with alleys of 4 to 9 between them; any
    // space left over is shared out between the alleys.
    const plan = [];
    {
      let x = 5;
      for (;;) {
        const w = ri(34, 46);
        if (x + w > W - 6) break;
        plan.push({ x, w });
        x += w + ri(4, 8);
      }
      if (!plan.length) plan.push({ x: 3, w: W - 6 });
      const last = plan[plan.length - 1], slack = W - 5 - (last.x + last.w);
      plan.forEach((b, k) => { b.x += Math.round(slack * (k + 0.5) / plan.length); });
    }
    // How tall: mostly low on a wide screen, with the odd tower; on a tall
    // narrow one (a phone held upright) taller all round, so the street
    // reaches about halfway up instead of hugging the bottom.
    const room = G - 26;                         // sky to build into
    const upright = H > W * 1.1;
    const tallest = Math.max(4, Math.min(24, Math.floor(room * (upright ? 0.62 : 0.5) / FH)));
    for (const b of plan) {
      const r = R();
      const lo = Math.max(3, Math.round(tallest * (upright ? 0.45 : 0.3)));
      const mid = Math.max(lo + 1, Math.round(tallest * (upright ? 0.75 : 0.6)));
      b.floors = r < 0.5 ? ri(upright ? lo - 2 : 3, lo) : r < 0.85 ? ri(lo, mid) : ri(mid, tallest);
      b.style = b.floors >= 12 ? (chance(0.5) ? 'office' : 'tower')
        : b.floors >= 8 ? pick(R, ['office', 'tower', 'walkup', 'stucco'])
          : pick(R, ['walkup', 'stucco', 'walkup', 'stucco', 'office']);
      if (STYLES[b.style].floor === WOOD && b.w > 44) b.w = 44;      // a wooden floor reaches 20-odd cells from each wall
    }

    // ---- the parts of a building ----
    const slabY = (f) => G - 1 - f * FH;

    function building(b) {
      const S = STYLES[b.style], F = b.floors;
      const x0 = b.x, x1 = b.x + b.w - 1, xl = x0 + 2, xr = x1 - 2;
      const top = slabY(F);
      const base = pick(R, S.walls);
      const wallC = {
        lo: paint(sunlit(base)), li: paint(base), ri: paint(darken(base, 0.12)), ro: paint(shaded(base)),
        mortarL: paint(darken(sunlit(base), 0.16)), mortar: paint(darken(base, 0.2)), speck: paint(lighten(base, 0.1)),
      };
      const floorBase = pick(R, S.floors);
      const floorC = [paint(lighten(floorBase, 0.08)), paint(floorBase), paint(darken(floorBase, 0.12))];
      town.buildings.push({ x: x0, w: b.w, top, floors: F, style: b.style });

      // Walls, from the parapet to the street, with a door at street level.
      const doorTop = G - 8;
      for (let y = top - 2; y <= G - 1; y++) {
        const mortar = S.brick && y % 3 === 0;
        const band = S.bands && (G - 1 - y) % FH === 0;
        const door = y >= doorTop && y <= G - 2;
        for (const [x, side] of [[x0, 'lo'], [x0 + 1, 'li'], [x1 - 1, 'ri'], [x1, 'ro']]) {
          if (door) {
            const knob = y === G - 5 && (x === x0 + 1 || x === x1 - 1);
            put(x, y, DOOR, paint(knob ? '#e8c060' : S.glass ? '#8fc8d8' : (x === x0 || x === x1 ? '#6e4528' : '#865636')));
            continue;
          }
          if (S.glass) {
            const outer = x === x0 || x === x1;
            if (outer && (G - 1 - y) % FH !== 0) {
              const k = (y - top) / (G - top);
              put(x, y, GLASS, paint(mix(side === 'lo' ? '#bfe4ee' : '#6f9fb8', '#3a5f88', k * 0.6)));
            } else put(x, y, STEEL, paint(side === 'lo' || side === 'li' ? '#4a5262' : '#353b48'));
            continue;
          }
          let c = wallC[side];
          if (mortar) c = side === 'lo' ? wallC.mortarL : wallC.mortar;
          else if (band) c = paint(darken(base, 0.18));
          else if ((hash(x, y) & 15) === 0 && side !== 'ro') c = wallC.speck;
          put(x, y, S.wall, c);
        }
      }
      // Floors and the roof, wall to wall. The roof overhangs a cell each side.
      for (let f = 0; f <= F; f++) {
        const y = slabY(f);
        for (let x = xl; x <= xr; x++) put(x, y, S.floor, floorC[f === F ? 0 : (hash(x, y) % 5 === 0 ? 2 : 1)]);
      }
      // A cornice: the roof sticks out a cell each side, and the parapets get a lighter cap.
      const cap = paint(lighten(S.glass ? '#4a5262' : base, 0.2)), capKind = S.glass ? STEEL : S.wall;
      put(x0 - 1, top, capKind, cap); put(x1 + 1, top, capKind, cap);
      for (const x of [x0 - 1, x0, x0 + 1, x0 + 2, x1 - 2, x1 - 1, x1, x1 + 1]) put(x, top - 2, capKind, cap);

      // Stairs, at alternate ends, each going up through a hole in the floor above.
      let side = chance(0.5) ? 1 : -1;
      const holeOn = [];                           // which end of each floor has the hole from the stair below
      for (let f = 0; f < F - 1; f++) {
        stair(f, side, xl, xr, S);
        holeOn[f + 1] = side;
        side = -side;
      }

      // Rooms: the whole floor papered as one room, or two on a wide floor,
      // with a thin wall line between them. Furniture and people go where
      // there is floor and no stair in the way.
      for (let f = 0; f < F; f++) {
        const floorY = slabY(f), ceil = slabY(f + 1);
        const types = roomsFor(S, f, F);
        const split = xr - xl >= 30 && chance(0.75);
        const cut = split ? xl + ((xr - xl) >> 1) + ri(-4, 4) : xr + 1;
        paper(xl, cut - 1, ceil, floorY, S);
        if (split) {
          paper(cut + 1, xr, ceil, floorY, S);
          const line = paint(darken(HALL, 0.1));
          for (let y = ceil + 1; y <= floorY - 1; y++) back(cut, y, line);
        }
        let a = xl, z = xr;                                     // not over the hole from the stair below
        if (holeOn[f] === 1) a = xl + RUN; else if (holeOn[f] === -1) z = xr - RUN;
        const up = f < F - 1 ? holeOn[f + 1] : 0;             // this floor's own stair
        if (up === 1) a = Math.max(a, xl + RUN + 1); else if (up === -1) z = Math.min(z, xr - RUN - 1);
        if (z - a < 4) continue;
        if (split && cut > a + 3 && cut < z - 3) {
          furnishRoom(a, cut - 1, floorY, types[0]);
          furnishRoom(cut + 1, z, floorY, types[1]);
        } else furnishRoom(a, z, floorY, types[cut <= a + 3 ? 1 : 0]);
        const n = ri(0, z - a > 14 ? 2 : 1);
        for (let k = 0; k < n; k++) people.add(ri(a + 1, z - 1), floorY - 1);
      }

      roof(S, xl, xr, top);
    }

    function roomsFor(S, f, F) {
      if (S.rooms === 'work') return f === 0 ? ['lobby', 'lobby'] : [pick(R, ['office', 'office', 'meeting']), pick(R, ['office', 'meeting'])];
      if (f === 0) return [pick(R, ['shop', 'cafe', 'living']), pick(R, ['shop', 'cafe'])];
      return [pick(R, ['living', 'kitchen', 'bedroom', 'living']), pick(R, ['bedroom', 'bath', 'kitchen', 'living'])];
    }

    // A stair up from floor f, starting by the wall on `side` (1 the left,
    // -1 the right) and climbing away from it. Its treads are 2 cells thick,
    // each step overlapping the last so they hold together.
    function stair(f, side, xl, xr, S) {
      const s = slabY(f), wood = S.floor === WOOD;
      const sx = side === 1 ? xl : xr, dir = side;
      const tread = paint(wood ? '#a87a50' : '#b4b0ac'), riser = paint(wood ? '#6e4a30' : '#7a7680');
      for (let k = 1; k < RUN; k++) {
        put(sx + dir * k, s - k, STAIR, tread);
        put(sx + dir * k, s - k + 1, STAIR, riser);
      }
      put(sx + dir * RUN, s - RUN + 1, STAIR, riser);     // ties the top step to the floor above
      for (let k = 0; k < RUN; k++) put(sx + dir * k, s - FH, K.EMPTY, 0);    // the hole it climbs through
      people.addStair(sx, s - 1, dir, RUN);
    }

    // A room's back wall, between columns a and z: wallpaper, a window or
    // two onto the evening, maybe a picture, and a light from the ceiling.
    function paper(a, z, ceil, floorY, S) {
      const work = S.rooms === 'work';
      const paperBase = work ? pick(R, OFFICE_PAPERS) : pick(R, PAPERS);
      const pattern = ri(0, 3);
      const plain = paint(paperBase), paper2 = paint(darken(paperBase, 0.08)), skirting = paint(darken(paperBase, 0.3)),
        shadow = paint(darken(paperBase, 0.14));
      for (let y = ceil + 1; y <= floorY - 1; y++) {
        for (let x = a; x <= z; x++) {
          let c = plain;
          if (y === floorY - 1) c = skirting;
          else if (y === ceil + 1) c = shadow;
          else if (pattern === 1 && x % 4 === 0) c = paper2;
          else if (pattern === 2 && (x + y * 2) % 6 === 0) c = paper2;
          back(x, y, c);
        }
      }
      const wide = z - a + 1;
      const windows = wide >= 22 ? 3 : wide >= 14 ? 2 : wide >= 7 ? 1 : 0;
      // Windows: a pale frame round panes of evening sky, with a glint.
      const frame = paint(work ? '#eef0f4' : pick(R, ['#f4efe4', '#fff6e8', lighten(paperBase, 0.45)])), pane = [];
      for (const h of ['#a9b8f0', '#c0a9e4', '#f2aaa0', '#ffc98e', '#eef2ff']) {
        const p = paint(h);
        P.WINDOW[p] = 1;
        pane.push(p);
      }
      for (let n = 0; n < windows; n++) {
        const wx = a + Math.round((n + 1) * wide / (windows + 1)) - 2, wy = ceil + 2;
        for (let y = 0; y < 5; y++) {
          for (let x = 0; x < 4; x++) {
            const edge = x === 0 || x === 3 || y === 0 || y === 4;
            back(wx + x, wy + y, edge ? frame : x === 1 && y === 1 ? pane[4] : pane[y - 1]);
          }
        }
      }
      if (wide >= 10 && chance(0.6)) {
        const px = windows === 1 ? (chance(0.5) ? a + 1 : z - 3) : a + ((wide >> 1) - 1);
        const art = paint(pick(R, FABRIC)), fr = paint(pick(R, ['#3a2a20', '#c8a050', '#f2efe8']));
        for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) back(px + x, ceil + 3 + y, x === 1 && y === 1 ? art : fr);
      }
      let lx = a + (wide >> 1);
      while (lx <= z && !P.KIND.STRUCT[T[ceil * W + lx]]) lx++;       // not under the hole a stair goes through
      if (wide >= 6 && lx <= z) {
        put(lx, ceil + 1, METAL, paint('#3a3640'));
        put(lx, ceil + 2, FURN, paint(work ? '#e8f4ff' : '#ffe2a0', true));
      }
    }

    // Furniture along the floor between columns a and z, left to right, whatever fits.
    function furnishRoom(a, z, floorY, type) {
      const list = ROOMS[type].slice();
      if (chance(0.5)) list.reverse();
      let x = a + ri(0, 2);
      for (const name of list) {
        const piece = P2[name], w = piece.art[0].length;
        if (x + w - 1 > z) continue;
        furnish(piece, x, floorY, chance(0.5));
        x += w + ri(1, 3);
      }
    }

    function furnish(piece, x, floorY, flip) {
      const art = piece.art, keys = piece.keys(R), h = art.length, w = art[0].length;
      for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
          const ch = art[r][flip ? w - 1 - c : c];
          if (ch === '.') continue;
          const [kind, colour, lit] = keys[ch];
          const px = x + c, py = floorY - h + r;
          if (kind === WATER) { sim.put(py * W + px, WATER); continue; }
          put(px, py, kind, paint(colour, lit));
        }
      }
    }

    // ---- roofs ----
    function roof(S, xl, xr, top) {
      const kind = pick(R, S.roof);
      const y = top - 1;                           // standing on the roof
      const w = xr - xl + 1;
      if (kind === 'tank' && w >= 14) {
        // A water tank on steel legs, with a pointed lid.
        const cx = xl + ri(3, w - 11), leg = paint('#3a3640'), staves = paint('#8a5a36'), hoop = paint('#4a4650'), lid = paint('#5a3a28');
        for (let k = 0; k < 5; k++) { put(cx + 1, y - k, STEEL, leg); put(cx + 6, y - k, STEEL, leg); }
        for (let r = 0; r < 6; r++) for (let x = 0; x < 8; x++) put(cx + x, y - 5 - r, WOOD, r === 1 || r === 4 ? hoop : staves);
        for (let r = 0; r < 3; r++) for (let x = r; x < 8 - r; x++) put(cx + x, y - 11 - r, WOOD, lid);
      } else if (kind === 'chimney') {
        const cx = xl + ri(1, Math.max(1, w - 5)), c = paint('#7d3a30'), cap = paint('#5a2a22');
        for (let r = 0; r < 6; r++) for (let x = 0; x < 3; x++) put(cx + x, y - r, BRICK, c);
        for (let x = -1; x < 4; x++) put(cx + x, y - 6, BRICK, cap);
      } else if (kind === 'garden') {
        for (let n = 0, x = xl + 1; n < 3 && x + 4 < xr; n++, x += ri(6, 9)) {
          const box = paint('#8a5a36');
          for (let k = 0; k < 4; k++) put(x + k, y, WOOD, box);
          for (let k = 0; k < 4; k++) for (let r = 1; r <= ri(1, 3); r++) put(x + k, y - r, FURN, paint(pick(R, LEAVES.concat(['#ff6f9c', '#ffd23f']))));
        }
      } else if (kind === 'ac') {
        for (let n = 0, x = xl + ri(1, 4); n < 2 && x + 5 < xr; n++, x += ri(8, 12)) {
          for (let r = 0; r < 3; r++) for (let k = 0; k < 5; k++) put(x + k, y - r, METAL, paint(r === 2 ? '#c8ccd4' : (k & 1 ? '#8a909a' : '#a8acb4')));
        }
      } else if (kind === 'dish') {
        const x = xl + ri(2, Math.max(2, w - 6));
        put(x + 2, y, METAL, paint('#6a6670')); put(x + 2, y - 1, METAL, paint('#6a6670'));
        for (let k = 0; k < 5; k++) put(x + k, y - 2, METAL, paint('#e8eaee'));
        put(x, y - 3, METAL, paint('#e8eaee')); put(x + 4, y - 3, METAL, paint('#e8eaee'));
      }
      if (kind === 'antenna' || chance(0.3)) {
        const x = xl + ri(2, Math.max(2, w - 3)), h = ri(8, 14), c = paint('#4a4650');
        for (let k = 0; k < h; k++) put(x, y - k, STEEL, c);
        put(x - 1, y - (h >> 1), STEEL, c); put(x + 1, y - (h >> 1), STEEL, c);
        put(x, y - h, FURN, paint('#ff3b3b', true));
      }
    }

    // ---- the street between buildings ----
    function lamp(x) {
      const pole = paint('#2e2c36');
      for (let k = 0; k < 15; k++) put(x, G - 1 - k, STEEL, pole);
      put(x + 1, G - 15, STEEL, pole); put(x + 2, G - 15, STEEL, pole);
      put(x + 2, G - 14, FURN, paint('#ffe6a0', true));
      put(x + 3, G - 15, STEEL, pole);
    }
    function tree(x, r) {
      const trunk = paint('#5a3a28');
      for (let k = 0; k < 6; k++) put(x, G - 1 - k, WOOD, trunk);
      const cy = G - 7 - r;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy * 1.3 > r * r + 1) continue;
          const n = hash(x + dx, cy + dy) & 7;
          const c = dx + dy < -r * 0.5 ? '#5cbf5a' : n < 3 ? '#2f8a45' : '#3f9f4f';
          put(x + dx, cy + dy, FURN, paint(c));
        }
      }
      for (let k = 0; k <= r; k++) put(x, cy + k, WOOD, trunk);
    }

    plan.forEach((b) => building(b));
    for (let k = 0; k + 1 < plan.length; k++) {
      const a = plan[k].x + plan[k].w, z = plan[k + 1].x - 1, gap = z - a + 1;
      if (gap >= 9 && chance(0.5)) tree(a + (gap >> 1), Math.min(4, (gap >> 1) - 1));
      else if (gap >= 5 && chance(0.7)) lamp(a + 1);
    }
    // People out on the street.
    for (let n = Math.max(3, Math.round(plan.length * 0.8)); n > 0; n--) {
      const x = ri(4, W - 5);
      if (!P.KIND.WALL[T[(G - 1) * W + x]]) people.add(x, G - 1);
    }

    sim.changed.any = true;
    return town;
  };

})();
