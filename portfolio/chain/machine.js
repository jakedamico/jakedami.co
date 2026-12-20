// The run itself: where every shelf, domino, ball, sign and letter starts,
// and what happens when the dominoes reach the letters.
//
// The world is 40 units across and 63 down (y grows downwards), one layout
// for every screen, scaled to fit. One layout means one run: it plays out
// the same on every phone and computer.
//
// The order of events:
//   1. a tap tips the smallest of five growing dominoes on the top shelf;
//   2. the biggest knocks the beach ball down the slope and off the end;
//   3. it bounces off the right-hand wall and rolls down the long ramp,
//      nudging the three hanging signs (the links) as it passes under them;
//   4. it drops off the left end, down the short ramp and onto the first
//      rail, where it tips a row of dominoes that runs over "Jake";
//   5. as the domino over each letter tips, the letter's hook lets go and it
//      drops onto the shelf below;
//   6. the last domino on that rail knocks a second ball down the right-hand
//      chute; it lands on the second rail and tips a row that runs right to
//      left over "D'Amico", dropping those letters the same way.
(function (root) {
  'use strict';
  const World = root.Chain.World;

  const W = 40, H = 63;
  const G = 34;

  // Dominoes, letters and signs, in colours that sit on a sunset.
  const CANDY = ['#ff6b5a', '#ff9f43', '#ffc93c', '#3ccf9e', '#4aa8ff', '#8a7dff', '#ff7eb6'];

  root.Chain.buildMachine = function () {
    const world = new World({ gy: G, dt: 1 / 120, iterations: 10 });
    const anchor = world.add({ shape: 'none', x: 0, y: 0, kind: 'anchor' });
    const statics = [], dominoes = [], balls = [], letters = [], signs = [], decor = [];
    let tint = 0;

    // A fixed plank whose top face runs from (x0, y0) to (x1, y1).
    function plank(x0, y0, x1, y1, t, look) {
      if (x0 > x1) { let q = x0; x0 = x1; x1 = q; q = y0; y0 = y1; y1 = q; }
      const dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy);
      const ux = dx / len, uy = dy / len;
      const b = world.add({
        shape: 'box', hw: len / 2, hh: t / 2, c: ux, s: uy,
        x: (x0 + x1) / 2 - uy * t / 2, y: (y0 + y1) / 2 + ux * t / 2,
        mu: 0.7, kind: 'plank', look: look || 'shelf',
      });
      statics.push(b);
      return b;
    }
    // A fixed upright post, from y0 down to y1.
    function post(x, y0, y1, w, look) {
      const b = world.add({ shape: 'box', hw: w / 2, hh: (y1 - y0) / 2, x, y: (y0 + y1) / 2, mu: 0.6, kind: 'plank', look: look || 'post' });
      statics.push(b);
      return b;
    }
    // A domino standing on the line y = base. dir: which way it is meant to fall.
    function domino(x, base, w, h, dir, mass) {
      const b = world.add({
        shape: 'box', hw: w / 2, hh: h / 2, x, y: base - h / 2,
        density: mass ? mass / (w * h) : 1, mu: 0.4, kind: 'domino', color: CANDY[tint++ % CANDY.length], dir: dir || 1,
        pips: [1 + (tint * 5) % 3, 1 + (tint * 3) % 3],
      });
      dominoes.push(b);
      return b;
    }
    function ball(x, base, r, look) {
      const b = world.add({ shape: 'ball', r, x, y: base - r, density: 0.3, mu: 0.8, e: 0.2, spin: 0.25, kind: 'ball', look });
      balls.push(b);
      return b;
    }
    // A letter block hanging by a short string from a hook under a rail.
    function letter(ch, x, hookY, w, h, drop, color, trigger) {
      const top = hookY + drop;
      const b = world.add({
        shape: 'box', hw: w / 2, hh: h / 2, x, y: top + h / 2,
        density: 0.6, mu: 0.7, e: 0.05, kind: 'letter', glyph: ch, color, hookX: x, hookY,
      });
      b.joint = world.pin(b, anchor, x, hookY);
      b.trigger = trigger;
      letters.push(b);
      return b;
    }
    // A sign hanging from two strings that meet at a pivot, with a little
    // bell on a short rod under its middle. The ball rings the bell rather
    // than hitting the board: a wide board's corner dips as it starts to
    // swing, and would pin the ball under it.
    function sign(label, href, x, pivotY, drop, w, h, rod, br) {
      const top = pivotY + drop, group = 10 + signs.length;
      const b = world.add({
        shape: 'box', hw: w / 2, hh: h / 2, x, y: top + h / 2,
        density: 0.03, mu: 0.3, kind: 'sign', label, href, pivotX: x, pivotY, spin: 1.2, damp: 1.2, group,
      });
      b.joint = world.pin(b, anchor, x, pivotY);
      const bell = world.add({ shape: 'ball', r: br, x, y: top + h + rod + br, density: 0.12, mu: 0.3, kind: 'bell', group, spin: 1.0, damp: 1.6 });
      world.pin(bell, b, x, top + h);
      b.bell = bell;
      signs.push(b);
      return b;
    }

    // ---- 1, 2: the top shelf, the growing dominoes and the beach ball ----------
    plank(1.2, 7.0, 16.5, 7.0, 0.8);
    plank(16.5, 7.0, 21.0, 7.75, 0.8);       // a short steep start, to get the ball going
    plank(21.0, 7.75, 34.6, 8.6, 0.8);
    // Each a third taller than the one before, but only a quarter heavier
    // (the big ones are hollow), so a small one can still tip the next.
    const heights = [1.5, 2.0, 2.7, 3.6, 4.8];
    let x = 3.0, pw = 0, ph = 0, mass = 0.45;
    for (let k = 0; k < heights.length; k++) {
      const h = heights[k], w = 0.19 * h;
      if (k) { x += pw / 2 + ph * 0.62 + w / 2; mass *= 1.25; }
      domino(x, 7.0, w, h, 1, mass);
      pw = w; ph = h;
    }
    const first = dominoes[0];
    ball(16.45, 7.0, 1.25, 'beach');          // just short of where the shelf starts to slope

    // ---- 3: the right-hand wall, the long ramp and the signs -----------------------
    post(40.2, 3.0, 18.0, 0.8, 'wall');
    const rampB = { x0: 3.4, y0: 21.36, x1: 39.2, y1: 14.8 };   // open at the left end, for the ball to drop through
    plank(rampB.x0, rampB.y0, rampB.x1, rampB.y1, 0.8);
    const rampY = (x) => rampB.y0 + (x - rampB.x0) * (rampB.y1 - rampB.y0) / (rampB.x1 - rampB.x0);
    const shelfBottom = (x) => (x < 16.5 ? 7.0 : x < 21 ? 7.0 + (x - 16.5) * 0.75 / 4.5 : 7.75 + (x - 21) * 0.85 / 13.6) + 0.85;
    const SW = 9.4, SH = 3.0, R = 1.25, ROD = 0.7, BR = 0.5;
    const slope = (rampB.y1 - rampB.y0) / (rampB.x1 - rampB.x0), cosB = 1 / Math.sqrt(1 + slope * slope);
    [['linkedin', 'https://www.linkedin.com/in/jacobdamico/', 9.0],
      ['github', 'https://github.com/jakedamico', 19.6],
      ['instagram', 'https://www.instagram.com/jaked.amico/', 30.2]].forEach(([label, href, sx]) => {
      const ballTop = rampY(sx) - R / cosB - R;
      const bellBottom = ballTop + 0.5;          // the ball catches the bell's lower half
      const bottom = bellBottom - 2 * BR - ROD;
      const pivot = shelfBottom(sx) + 0.1;
      if (bottom - SH < shelfBottom(sx + SW / 2) + 0.15) throw new Error('the ' + label + ' sign hits the shelf');
      sign(label, href, sx, pivot, bottom - SH - pivot, SW, SH, ROD, BR);
    });

    // ---- 4: the left wall, the short ramp and the first rail ---------------------
    const DY = 1.0;                              // everything below the long ramp, moved down this far
    post(-0.2, 17.0, 27.0, 0.8, 'wall');
    plank(0.2, 25.0 + DY, 6.0, 29.0 + DY, 0.8);
    const RAIL1 = 29.0 + DY, RAIL2 = 43.0 + DY, RT = 0.8, LH = 4.6, LW = 4.0, GAP = 0.3, DROP = 1.5;
    plank(6.0, RAIL1, 36.0, RAIL1, RT, 'rail');
    const row1 = [];
    [[9.0, 0.5, 2.0], [10.4, 0.6, 2.7], [12.1, 0.7, 3.4]].forEach(([dx, w, h]) => row1.push(domino(dx, RAIL1, w, h, 1)));
    for (let k = 0; k < 9; k++) row1.push(domino(14.2 + k * 2.15, RAIL1, 0.75, 3.6, 1));
    ball(35.92, RAIL1, 1.1, 'marble');         // on the very end of the rail: a touch sends it down the chute

    // "Jake", hanging under the first rail, and the shelf it lands on.
    const hook1 = RAIL1 + RT;
    const jake = 'Jake', w1 = jake.length * LW + (jake.length - 1) * GAP;
    let lx = W / 2 - w1 / 2;
    for (let k = 0; k < jake.length; k++) {
      const cx = lx + LW / 2;
      letter(jake[k], cx, hook1, LW, LH, 0.5, CANDY[k % CANDY.length], nearest(row1, cx, 1));
      lx += LW + GAP;
    }
    plank(W / 2 - w1 / 2 - 1.2, hook1 + 0.5 + LH + DROP, W / 2 + w1 / 2 + 1.2, hook1 + 0.5 + LH + DROP, 0.9, 'ledge');

    // ---- 6: the chute down the right side and the second rail ---------------------
    post(40.6, 22.0 + DY, 41.0 + DY, 0.8, 'wall');
    plank(35.5, RAIL2, 40.4, RAIL2 - 3.4, RT, 'rail');
    plank(3.0, RAIL2, 35.5, RAIL2, RT, 'rail');
    post(3.4, RAIL2 - 1.4, RAIL2, 0.5, 'stop');
    const row2 = [];
    [[32.2, 0.5, 2.0], [30.8, 0.6, 2.7], [29.1, 0.7, 3.4]].forEach(([dx, w, h]) => row2.push(domino(dx, RAIL2, w, h, -1)));
    for (let k = 0; k < 11; k++) row2.push(domino(27.0 - k * 2.15, RAIL2, 0.75, 3.6, -1));

    // "D'Amico", and the nameplate it lands on, which carries the tagline.
    const hook2 = RAIL2 + RT;
    const name2 = "D'Amico", AW = 1.6;
    const w2 = (name2.length - 1) * LW + AW + (name2.length - 1) * GAP;
    lx = W / 2 - w2 / 2;
    for (let k = 0; k < name2.length; k++) {
      const ch = name2[k], lw = ch === "'" ? AW : LW, cx = lx + lw / 2;
      letter(ch, cx, hook2, lw, LH, 0.5, CANDY[(k + 4) % CANDY.length], nearest(row2, cx, -1));
      lx += lw + GAP;
    }
    const plate = plank(W / 2 - w2 / 2 - 1.2, hook2 + 0.5 + LH + DROP, W / 2 + w2 / 2 + 1.2, hook2 + 0.5 + LH + DROP, 2.6, 'plate');
    plate.text = 'building stuff.';

    // The dock along the bottom.
    const DOCK = 59.6;

    // The domino in a row that tips over a letter: the first one at or past
    // its middle, in the way the row falls.
    function nearest(row, cx, dir) {
      let best = null, bd = 1e9;
      for (const d of row) {
        const off = (d.x - cx) * dir;
        if (off < -0.8) continue;
        if (off < bd) { bd = off; best = d; }
      }
      return best;
    }

    // ---- what happens each step ---------------------------------------------------------
    const events = [];
    let landed = 0;
    world.listeners.push(() => {
      const t = world.steps;
      for (const L of letters) {
        if (!L.released && L.trigger && Math.abs(L.trigger.s) > 0.45) {
          world.unpin(L.joint);
          L.released = t;
          events.push({ t, type: 'release', body: L });
        }
        if (L.released && !L.landed) {
          if (L.vy > 3) L.falling = true;
          if (L.falling && L.vy < 0.6 && t - L.released > 6) {
            L.landed = t;
            landed++;
            events.push({ t, type: 'land', body: L });
            if (landed === letters.length) events.push({ t, type: 'done' });
          }
        }
      }
      // A bell rings when a ball meets it.
      for (const S of signs) {
        const B = S.bell;
        let touch = false;
        for (const b of balls) {
          const dx = b.x - B.x, dy = b.y - B.y, r = b.r + B.r + 0.05;
          if (dx * dx + dy * dy < r * r) touch = true;
        }
        if (touch && !B.touching) { S.hits = (S.hits || 0) + 1; events.push({ t, type: 'ring', body: B }); }
        B.touching = touch;
      }
    });

    // The tap: the smallest domino set turning about its front foot, as a
    // fingertip on its top would.
    function kick() {
      const w = 2.4;
      first.w = w;
      first.vx = w * first.hh;
      first.vy = -w * first.hw;
    }

    // Is anything still moving?
    function moving() {
      for (const b of world.bodies) {
        if (b.invM === 0 || b.gone) continue;
        if (b.vx * b.vx + b.vy * b.vy > 0.01 || Math.abs(b.w) > 0.05) return true;
      }
      return false;
    }

    return {
      W, H, DOCK, HORIZON: 57.5, SUN: { x: 28.2, r: 2.9 }, world, bodies: world.bodies, anchor, statics, dominoes, balls, letters, signs, decor, first, events,
      kick, moving, get landed() { return landed; },
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
