// A small rigid-body world: boxes and balls that fall, tip, slide, roll and
// push each other, and pins that hold one point of a body in place.
//
// The solver follows Erin Catto's Box2D-Lite: contacts found by clipping one
// box's edge against the other's face, kept from step to step so the pushes
// they needed last time can be applied again at once (that is what lets a
// row of thin dominoes stand still), then worked over a few times per step.
//
// Every step uses only + - * / and sqrt, never sin, cos or hypot, whose last
// digit differs between browsers. Turning is a unit vector (c, s) nudged
// round and rescaled. So the same start gives the same run, to the last bit,
// in Chrome, Safari and Node.
(function (root) {
  'use strict';

  const SLOP = 0.008;       // overlap allowed before it is pushed apart
  const BIAS = 0.2;         // how much of the overlap to push out per step
  const BOUNCE_V = 1.0;     // slower hits than this do not bounce
  const MAXV = 40, MAXW = 30;

  function World(o) {
    this.gx = o.gx || 0;
    this.gy = o.gy === undefined ? 30 : o.gy;
    this.dt = o.dt || 1 / 120;
    this.iterations = o.iterations || 10;
    this.bodies = [];
    this.joints = [];
    this.arbiters = new Map();
    this.steps = 0;
    this.listeners = [];
  }

  // ---- bodies -----------------------------------------------------------------
  // o: {shape: 'box'|'ball'|'none', hw, hh | r, x, y, c, s (rotation as a unit
  // vector; c=1, s=0 upright), density (0 = fixed in place), mu, e, group,
  // damp (velocity lost per second), spin (spin lost per second), plus
  // anything else the drawing needs.}
  World.prototype.add = function (o) {
    const b = o;
    b.id = this.bodies.length ? this.bodies[this.bodies.length - 1].id + 1 : 0;
    b.c = o.c === undefined ? 1 : o.c;
    b.s = o.s || 0;
    b.vx = o.vx || 0; b.vy = o.vy || 0; b.w = o.w || 0;
    b.mu = o.mu === undefined ? 0.5 : o.mu;
    b.e = o.e || 0;
    b.group = o.group || 0;
    b.damp = o.damp || 0;
    b.spin = o.spin || 0;
    const d = o.density || 0;
    if (o.shape === 'box') {
      const m = d * 4 * o.hw * o.hh;
      b.m = m;
      b.invM = m > 0 ? 1 / m : 0;
      const I = m * (4 * o.hw * o.hw + 4 * o.hh * o.hh) / 12;
      b.invI = I > 0 ? 1 / I : 0;
    } else if (o.shape === 'ball') {
      const m = d * 3.14159265 * o.r * o.r;
      b.m = m;
      b.invM = m > 0 ? 1 / m : 0;
      const I = m * o.r * o.r / 2;
      b.invI = I > 0 ? 1 / I : 0;
    } else {
      b.m = 0; b.invM = 0; b.invI = 0;
    }
    b.px = b.x; b.py = b.y; b.pc = b.c; b.ps = b.s;     // where it was a step ago, for drawing between steps
    this.bodies.push(b);
    return b;
  };

  // Turns a body to face along (dx, dy), using only sqrt.
  World.aim = function (dx, dy) {
    const l = Math.sqrt(dx * dx + dy * dy);
    return { c: dx / l, s: dy / l };
  };

  // ---- pins ---------------------------------------------------------------------
  // Holds point (ax, ay) of body b1 to the same point of body b2 (b2 can be
  // a fixed body), as they stand now.
  World.prototype.pin = function (b1, b2, ax, ay) {
    const j = {
      b1, b2,
      l1x: b1.c * (ax - b1.x) + b1.s * (ay - b1.y), l1y: -b1.s * (ax - b1.x) + b1.c * (ay - b1.y),
      l2x: b2.c * (ax - b2.x) + b2.s * (ay - b2.y), l2y: -b2.s * (ax - b2.x) + b2.c * (ay - b2.y),
      Px: 0, Py: 0, r1x: 0, r1y: 0, r2x: 0, r2y: 0, m11: 0, m12: 0, m21: 0, m22: 0, bx: 0, by: 0,
    };
    this.joints.push(j);
    return j;
  };
  World.prototype.unpin = function (j) {
    const k = this.joints.indexOf(j);
    if (k >= 0) this.joints.splice(k, 1);
  };

  // ---- finding contacts -----------------------------------------------------------
  // A contact: where, the direction from the first body to the second, how
  // far they overlap (negative), and which edges made it (to match it with
  // last step's).
  function Contact() {
    this.x = 0; this.y = 0; this.nx = 0; this.ny = 0; this.sep = 0; this.f = 0;
    this.Pn = 0; this.Pt = 0; this.mn = 0; this.mt = 0; this.bias = 0;
    this.r1x = 0; this.r1y = 0; this.r2x = 0; this.r2y = 0;
  }

  function CV() { this.x = 0; this.y = 0; this.i1 = 0; this.o1 = 0; this.i2 = 0; this.o2 = 0; }
  const inc = [new CV(), new CV()], cp1 = [new CV(), new CV()], cp2 = [new CV(), new CV()];

  function copyCV(d, s) { d.x = s.x; d.y = s.y; d.i1 = s.i1; d.o1 = s.o1; d.i2 = s.i2; d.o2 = s.o2; }

  function clip(out, inp, nx, ny, off, edge) {
    let n = 0;
    const a = inp[0], b = inp[1];
    const d0 = nx * a.x + ny * a.y - off, d1 = nx * b.x + ny * b.y - off;
    if (d0 <= 0) copyCV(out[n++], a);
    if (d1 <= 0) copyCV(out[n++], b);
    if (d0 * d1 < 0) {
      const t = d0 / (d0 - d1), o = out[n];
      if (d0 > 0) { copyCV(o, a); o.i1 = edge; o.i2 = 0; }
      else { copyCV(o, b); o.o1 = edge; o.o2 = 0; }
      o.x = a.x + t * (b.x - a.x);
      o.y = a.y + t * (b.y - a.y);
      n++;
    }
    return n;
  }

  // The edge of box B (half sizes hx, hy) that faces most against normal n.
  function incident(B, nx, ny) {
    const c = B.c, s = B.s, hx = B.hw, hy = B.hh;
    const lx = -(c * nx + s * ny), ly = -(-s * nx + c * ny);
    const a = inc[0], b = inc[1];
    a.i1 = a.o1 = b.i1 = b.o1 = 0;
    if (Math.abs(lx) > Math.abs(ly)) {
      if (lx > 0) { a.x = hx; a.y = -hy; a.i2 = 3; a.o2 = 4; b.x = hx; b.y = hy; b.i2 = 4; b.o2 = 1; }
      else { a.x = -hx; a.y = hy; a.i2 = 1; a.o2 = 2; b.x = -hx; b.y = -hy; b.i2 = 2; b.o2 = 3; }
    } else {
      if (ly > 0) { a.x = hx; a.y = hy; a.i2 = 4; a.o2 = 1; b.x = -hx; b.y = hy; b.i2 = 1; b.o2 = 2; }
      else { a.x = -hx; a.y = -hy; a.i2 = 2; a.o2 = 3; b.x = hx; b.y = -hy; b.i2 = 3; b.o2 = 4; }
    }
    for (const v of inc) {
      const x = v.x, y = v.y;
      v.x = B.x + c * x - s * y;
      v.y = B.y + s * x + c * y;
    }
  }

  function boxBox(A, B, out) {
    const hAx = A.hw, hAy = A.hh, hBx = B.hw, hBy = B.hh;
    const cA = A.c, sA = A.s, cB = B.c, sB = B.s;
    const dpx = B.x - A.x, dpy = B.y - A.y;
    const dAx = cA * dpx + sA * dpy, dAy = -sA * dpx + cA * dpy;
    const dBx = cB * dpx + sB * dpy, dBy = -sB * dpx + cB * dpy;
    const c11 = cA * cB + sA * sB, c21 = -sA * cB + cA * sB;
    const c12 = -cA * sB + sA * cB, c22 = sA * sB + cA * cB;
    const a11 = Math.abs(c11), a21 = Math.abs(c21), a12 = Math.abs(c12), a22 = Math.abs(c22);
    const fAx = Math.abs(dAx) - hAx - (a11 * hBx + a12 * hBy);
    const fAy = Math.abs(dAy) - hAy - (a21 * hBx + a22 * hBy);
    if (fAx > 0 || fAy > 0) return 0;
    const fBx = Math.abs(dBx) - (a11 * hAx + a21 * hAy) - hBx;
    const fBy = Math.abs(dBy) - (a12 * hAx + a22 * hAy) - hBy;
    if (fBx > 0 || fBy > 0) return 0;

    let axis = 0, sep = fAx;
    let nx = dAx > 0 ? cA : -cA, ny = dAx > 0 ? sA : -sA;
    if (fAy > 0.95 * sep + 0.01 * hAy) { axis = 1; sep = fAy; nx = dAy > 0 ? -sA : sA; ny = dAy > 0 ? cA : -cA; }
    if (fBx > 0.95 * sep + 0.01 * hBx) { axis = 2; sep = fBx; nx = dBx > 0 ? cB : -cB; ny = dBx > 0 ? sB : -sB; }
    if (fBy > 0.95 * sep + 0.01 * hBy) { axis = 3; sep = fBy; nx = dBy > 0 ? -sB : sB; ny = dBy > 0 ? cB : -cB; }

    let fnx, fny, front, snx, sny, side, neg, pos, negE, posE;
    if (axis === 0) {
      fnx = nx; fny = ny; front = A.x * fnx + A.y * fny + hAx;
      snx = -sA; sny = cA; side = A.x * snx + A.y * sny;
      neg = -side + hAy; pos = side + hAy; negE = 3; posE = 1;
      incident(B, fnx, fny);
    } else if (axis === 1) {
      fnx = nx; fny = ny; front = A.x * fnx + A.y * fny + hAy;
      snx = cA; sny = sA; side = A.x * snx + A.y * sny;
      neg = -side + hAx; pos = side + hAx; negE = 2; posE = 4;
      incident(B, fnx, fny);
    } else if (axis === 2) {
      fnx = -nx; fny = -ny; front = B.x * fnx + B.y * fny + hBx;
      snx = -sB; sny = cB; side = B.x * snx + B.y * sny;
      neg = -side + hBy; pos = side + hBy; negE = 3; posE = 1;
      incident(A, fnx, fny);
    } else {
      fnx = -nx; fny = -ny; front = B.x * fnx + B.y * fny + hBy;
      snx = cB; sny = sB; side = B.x * snx + B.y * sny;
      neg = -side + hBx; pos = side + hBx; negE = 2; posE = 4;
      incident(A, fnx, fny);
    }
    if (clip(cp1, inc, -snx, -sny, neg, negE) < 2) return 0;
    if (clip(cp2, cp1, snx, sny, pos, posE) < 2) return 0;
    let n = 0;
    for (let k = 0; k < 2; k++) {
      const v = cp2[k];
      const s = fnx * v.x + fny * v.y - front;
      if (s > 0) continue;
      const c = out[n++];
      c.sep = s; c.nx = nx; c.ny = ny;
      c.x = v.x - s * fnx; c.y = v.y - s * fny;
      c.f = axis >= 2 ? (v.i2 | v.o2 << 3 | v.i1 << 6 | v.o1 << 9) : (v.i1 | v.o1 << 3 | v.i2 << 6 | v.o2 << 9);
    }
    return n;
  }

  // A ball against a box. The normal points from the box to the ball; flip
  // it when the ball is the first body.
  function boxBall(A, B, out, flip) {
    const c = A.c, s = A.s, hx = A.hw, hy = A.hh, r = B.r;
    const dx = B.x - A.x, dy = B.y - A.y;
    const lx = c * dx + s * dy, ly = -s * dx + c * dy;
    let qx = lx < -hx ? -hx : lx > hx ? hx : lx;
    let qy = ly < -hy ? -hy : ly > hy ? hy : ly;
    let nlx, nly, sep, f;
    if (qx === lx && qy === ly) {                  // the ball's middle is inside the box
      const ex = hx - Math.abs(lx), ey = hy - Math.abs(ly);
      if (ex < ey) { nlx = lx < 0 ? -1 : 1; nly = 0; sep = -ex - r; qx = nlx * hx; f = 1; }
      else { nlx = 0; nly = ly < 0 ? -1 : 1; sep = -ey - r; qy = nly * hy; f = 2; }
    } else {
      const ex = lx - qx, ey = ly - qy, d2 = ex * ex + ey * ey;
      if (d2 > r * r) return 0;
      const d = Math.sqrt(d2);
      nlx = ex / d; nly = ey / d; sep = d - r;
      f = 3 + (qx === hx ? 1 : qx === -hx ? 2 : 0) + (qy === hy ? 3 : qy === -hy ? 6 : 0);
    }
    const k = out[0];
    let nx = c * nlx - s * nly, ny = s * nlx + c * nly;
    k.x = A.x + c * qx - s * qy; k.y = A.y + s * qx + c * qy;
    if (flip) { nx = -nx; ny = -ny; }
    k.nx = nx; k.ny = ny; k.sep = sep; k.f = f;
    return 1;
  }

  function ballBall(A, B, out) {
    const dx = B.x - A.x, dy = B.y - A.y, d2 = dx * dx + dy * dy, R = A.r + B.r;
    if (d2 > R * R) return 0;
    const d = Math.sqrt(d2);
    const k = out[0];
    if (d > 1e-9) { k.nx = dx / d; k.ny = dy / d; } else { k.nx = 0; k.ny = 1; }
    k.sep = d - R;
    k.x = A.x + k.nx * (A.r + k.sep / 2); k.y = A.y + k.ny * (A.r + k.sep / 2);
    k.f = 0;
    return 1;
  }

  const fresh = [new Contact(), new Contact()];
  function collide(a, b) {
    if (a.shape === 'box') return b.shape === 'box' ? boxBox(a, b, fresh) : boxBall(a, b, fresh, false);
    return b.shape === 'box' ? boxBall(b, a, fresh, true) : ballBall(a, b, fresh);
  }

  // ---- one step -----------------------------------------------------------------
  function bounds(b) {
    if (b.shape === 'ball') { b.x0 = b.x - b.r; b.x1 = b.x + b.r; b.y0 = b.y - b.r; b.y1 = b.y + b.r; return; }
    const ex = Math.abs(b.c) * b.hw + Math.abs(b.s) * b.hh, ey = Math.abs(b.s) * b.hw + Math.abs(b.c) * b.hh;
    b.x0 = b.x - ex; b.x1 = b.x + ex; b.y0 = b.y - ey; b.y1 = b.y + ey;
  }

  World.prototype.broad = function () {
    const L = this.bodies, arbs = this.arbiters, n = L.length;
    for (let i = 0; i < n; i++) bounds(L[i]);
    for (let i = 0; i < n; i++) {
      const a = L[i];
      if (a.shape === 'none' || a.gone) continue;
      for (let j = i + 1; j < n; j++) {
        const b = L[j];
        if (b.shape === 'none' || b.gone) continue;
        if (a.invM === 0 && b.invM === 0) continue;
        if (a.group && a.group === b.group) continue;
        const key = a.id * 4096 + b.id;
        if (a.x1 + 0.05 < b.x0 || b.x1 + 0.05 < a.x0 || a.y1 + 0.05 < b.y0 || b.y1 + 0.05 < a.y0) {
          if (arbs.size && arbs.has(key)) arbs.delete(key);
          continue;
        }
        const k = collide(a, b);
        if (!k) { if (arbs.has(key)) arbs.delete(key); continue; }
        let arb = arbs.get(key);
        if (!arb) {
          arb = { b1: a, b2: b, n: 0, c: [new Contact(), new Contact()], mu: Math.sqrt(a.mu * b.mu), e: a.e > b.e ? a.e : b.e, fresh: true };
          arbs.set(key, arb);
        }
        // Keep last step's pushes for contacts made by the same edges.
        const old0 = arb.n > 0 ? arb.c[0] : null, old1 = arb.n > 1 ? arb.c[1] : null;
        let p0n = 0, p0t = 0, p1n = 0, p1t = 0;
        for (let q = 0; q < k; q++) {
          const f = fresh[q].f;
          let pn = 0, pt = 0;
          if (old0 && old0.f === f) { pn = old0.Pn; pt = old0.Pt; }
          else if (old1 && old1.f === f) { pn = old1.Pn; pt = old1.Pt; }
          if (q === 0) { p0n = pn; p0t = pt; } else { p1n = pn; p1t = pt; }
        }
        for (let q = 0; q < k; q++) {
          const d = arb.c[q], s = fresh[q];
          d.x = s.x; d.y = s.y; d.nx = s.nx; d.ny = s.ny; d.sep = s.sep; d.f = s.f;
          d.Pn = q === 0 ? p0n : p1n; d.Pt = q === 0 ? p0t : p1t;
        }
        arb.n = k;
      }
    }
  };

  World.prototype.step = function () {
    const dt = this.dt, inv = 1 / dt, L = this.bodies;
    for (const b of L) { b.px = b.x; b.py = b.y; b.pc = b.c; b.ps = b.s; }
    this.broad();
    for (const b of L) {
      if (b.invM === 0 || b.gone) continue;
      b.vx += dt * this.gx; b.vy += dt * this.gy;
      if (b.damp) { const k = 1 - b.damp * dt; b.vx *= k; b.vy *= k; }
      if (b.spin) b.w *= 1 - b.spin * dt;
    }
    for (const arb of this.arbiters.values()) preArb(arb, inv);
    for (const j of this.joints) preJoint(j, inv);
    for (let it = 0; it < this.iterations; it++) {
      for (const arb of this.arbiters.values()) solveArb(arb);
      for (const j of this.joints) solveJoint(j);
    }
    for (const b of L) {
      if (b.invM === 0 || b.gone) continue;
      // A last guard: nothing in this world should ever move this fast, and
      // if a jam ever squeezes something, it should not fly off the page.
      const v2 = b.vx * b.vx + b.vy * b.vy;
      if (v2 > MAXV * MAXV) { const k = MAXV / Math.sqrt(v2); b.vx *= k; b.vy *= k; }
      if (b.w > MAXW) b.w = MAXW; else if (b.w < -MAXW) b.w = -MAXW;
      b.x += dt * b.vx; b.y += dt * b.vy;
      const a = dt * b.w;
      if (a !== 0) {
        const c = b.c - b.s * a, s = b.s + b.c * a, l = Math.sqrt(c * c + s * s);
        b.c = c / l; b.s = s / l;
      }
    }
    this.steps++;
    for (const f of this.listeners) f(this);
  };

  function preArb(arb, inv) {
    const b1 = arb.b1, b2 = arb.b2;
    arb.impact = 0;
    for (let q = 0; q < arb.n; q++) {
      const c = arb.c[q];
      const r1x = c.x - b1.x, r1y = c.y - b1.y, r2x = c.x - b2.x, r2y = c.y - b2.y;
      const nx = c.nx, ny = c.ny, tx = ny, ty = -nx;
      const rn1 = r1x * nx + r1y * ny, rn2 = r2x * nx + r2y * ny;
      const rr1 = r1x * r1x + r1y * r1y, rr2 = r2x * r2x + r2y * r2y;
      c.mn = 1 / (b1.invM + b2.invM + b1.invI * (rr1 - rn1 * rn1) + b2.invI * (rr2 - rn2 * rn2));
      const rt1 = r1x * tx + r1y * ty, rt2 = r2x * tx + r2y * ty;
      c.mt = 1 / (b1.invM + b2.invM + b1.invI * (rr1 - rt1 * rt1) + b2.invI * (rr2 - rt2 * rt2));
      const pen = c.sep + SLOP;
      c.bias = pen < 0 ? -BIAS * inv * pen : 0;
      const dvx = b2.vx - b2.w * r2y - b1.vx + b1.w * r1y;
      const dvy = b2.vy + b2.w * r2x - b1.vy - b1.w * r1x;
      const vn = dvx * nx + dvy * ny;
      if (-vn > arb.impact) arb.impact = -vn;               // how hard they met, for the drawing (dust, wobble)
      if (arb.e > 0 && vn < -BOUNCE_V) { const v = -arb.e * vn; if (v > c.bias) c.bias = v; }
      c.r1x = r1x; c.r1y = r1y; c.r2x = r2x; c.r2y = r2y;
      const Px = c.Pn * nx + c.Pt * tx, Py = c.Pn * ny + c.Pt * ty;
      b1.vx -= b1.invM * Px; b1.vy -= b1.invM * Py; b1.w -= b1.invI * (r1x * Py - r1y * Px);
      b2.vx += b2.invM * Px; b2.vy += b2.invM * Py; b2.w += b2.invI * (r2x * Py - r2y * Px);
    }
  }

  function solveArb(arb) {
    const b1 = arb.b1, b2 = arb.b2, mu = arb.mu;
    for (let q = 0; q < arb.n; q++) {
      const c = arb.c[q];
      const r1x = c.r1x, r1y = c.r1y, r2x = c.r2x, r2y = c.r2y, nx = c.nx, ny = c.ny;
      let dvx = b2.vx - b2.w * r2y - b1.vx + b1.w * r1y;
      let dvy = b2.vy + b2.w * r2x - b1.vy - b1.w * r1x;
      const vn = dvx * nx + dvy * ny;
      let dPn = c.mn * (-vn + c.bias);
      const P0 = c.Pn;
      c.Pn = P0 + dPn > 0 ? P0 + dPn : 0;
      dPn = c.Pn - P0;
      let Px = dPn * nx, Py = dPn * ny;
      b1.vx -= b1.invM * Px; b1.vy -= b1.invM * Py; b1.w -= b1.invI * (r1x * Py - r1y * Px);
      b2.vx += b2.invM * Px; b2.vy += b2.invM * Py; b2.w += b2.invI * (r2x * Py - r2y * Px);

      dvx = b2.vx - b2.w * r2y - b1.vx + b1.w * r1y;
      dvy = b2.vy + b2.w * r2x - b1.vy - b1.w * r1x;
      const tx = ny, ty = -nx;
      const vt = dvx * tx + dvy * ty;
      let dPt = c.mt * -vt;
      const max = mu * c.Pn, T0 = c.Pt;
      let T = T0 + dPt;
      if (T > max) T = max; else if (T < -max) T = -max;
      c.Pt = T;
      dPt = T - T0;
      Px = dPt * tx; Py = dPt * ty;
      b1.vx -= b1.invM * Px; b1.vy -= b1.invM * Py; b1.w -= b1.invI * (r1x * Py - r1y * Px);
      b2.vx += b2.invM * Px; b2.vy += b2.invM * Py; b2.w += b2.invI * (r2x * Py - r2y * Px);
    }
  }

  function preJoint(j, inv) {
    const b1 = j.b1, b2 = j.b2;
    const r1x = b1.c * j.l1x - b1.s * j.l1y, r1y = b1.s * j.l1x + b1.c * j.l1y;
    const r2x = b2.c * j.l2x - b2.s * j.l2y, r2y = b2.s * j.l2x + b2.c * j.l2y;
    const im = b1.invM + b2.invM, i1 = b1.invI, i2 = b2.invI;
    const k11 = im + i1 * r1y * r1y + i2 * r2y * r2y;
    const k12 = -i1 * r1x * r1y - i2 * r2x * r2y;
    const k22 = im + i1 * r1x * r1x + i2 * r2x * r2x;
    const det = k11 * k22 - k12 * k12, id = det !== 0 ? 1 / det : 0;
    j.m11 = id * k22; j.m12 = -id * k12; j.m22 = id * k11;
    const dx = b2.x + r2x - b1.x - r1x, dy = b2.y + r2y - b1.y - r1y;
    j.bx = -BIAS * inv * dx; j.by = -BIAS * inv * dy;
    j.r1x = r1x; j.r1y = r1y; j.r2x = r2x; j.r2y = r2y;
    const Px = j.Px, Py = j.Py;
    b1.vx -= b1.invM * Px; b1.vy -= b1.invM * Py; b1.w -= i1 * (r1x * Py - r1y * Px);
    b2.vx += b2.invM * Px; b2.vy += b2.invM * Py; b2.w += i2 * (r2x * Py - r2y * Px);
  }

  function solveJoint(j) {
    const b1 = j.b1, b2 = j.b2, r1x = j.r1x, r1y = j.r1y, r2x = j.r2x, r2y = j.r2y;
    const dvx = b2.vx - b2.w * r2y - b1.vx + b1.w * r1y;
    const dvy = b2.vy + b2.w * r2x - b1.vy - b1.w * r1x;
    const ex = j.bx - dvx, ey = j.by - dvy;
    const Px = j.m11 * ex + j.m12 * ey, Py = j.m12 * ex + j.m22 * ey;
    b1.vx -= b1.invM * Px; b1.vy -= b1.invM * Py; b1.w -= b1.invI * (r1x * Py - r1y * Px);
    b2.vx += b2.invM * Px; b2.vy += b2.invM * Py; b2.w += b2.invI * (r2x * Py - r2y * Px);
    j.Px += Px; j.Py += Py;
  }

  // The four corners of a box as it stands (x, y pairs), at blend t between
  // the last step and this one.
  World.pose = function (b, t) {
    const x = b.px + (b.x - b.px) * t, y = b.py + (b.y - b.py) * t;
    let c = b.pc + (b.c - b.pc) * t, s = b.ps + (b.s - b.ps) * t;
    const l = Math.sqrt(c * c + s * s) || 1;
    c /= l; s /= l;
    return { x, y, c, s };
  };

  root.Chain = root.Chain || {};
  root.Chain.World = World;
})(typeof window !== 'undefined' ? window : globalThis);
