// Drawing: the sunset, the sea and the dock behind everything (painted once
// per screen size), then each frame the pieces that move, as chunky toys:
// every box shows a little of its top and its right side, lit warm where it
// faces the sun, and turns smoothly between physics steps.
(function (root) {
  'use strict';
  const World = root.Chain.World;

  const FONT = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", "Varela Round", system-ui, -apple-system, "Segoe UI", sans-serif';
  const DEPTH = 0.3;                       // how much of a box's top and side shows, in world units
  const EX = 0.5, EY = -0.866;             // and which way: up and to the right
  const SUNX = 0.96, SUNY = -0.28;         // where the light comes from: low, from the right

  // ---- colour ---------------------------------------------------------------------
  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function css(c, a) {
    return a === undefined ? 'rgb(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ')'
      : 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')';
  }
  const WARM = rgb('#ffcf8f'), DUSK = rgb('#1c1f45'), CREAM = rgb('#fff6e6');

  // A face of a toy, lit: the colour of its front, turned towards the sun
  // (warmer and brighter) or away (cooler and darker), by how much it faces
  // it. Cached, since there are only a few dozen colours and angles in play.
  const tones = new Map();
  function tone(hex, lit) {
    const q = Math.round(lit * 8);
    const key = hex + q;
    let v = tones.get(key);
    if (!v) {
      const base = rgb(hex), l = q / 8;
      v = css(l >= 0 ? mix(base, WARM, l * 0.45) : mix(base, DUSK, -l * 0.5));
      tones.set(key, v);
    }
    return v;
  }

  // ---- shapes -------------------------------------------------------------------------
  const P = new Float64Array(8);
  // The corners of a box in screen pixels, clockwise from top left.
  function corners(v, x, y, c, s, hw, hh) {
    const k = v.k, X = v.ox + x * k, Y = v.oy + y * k;
    const ax = c * hw * k, ay = s * hw * k, bx = -s * hh * k, by = c * hh * k;
    P[0] = X - ax - bx; P[1] = Y - ay - by;
    P[2] = X + ax - bx; P[3] = Y + ay - by;
    P[4] = X + ax + bx; P[5] = Y + ay + by;
    P[6] = X - ax + bx; P[7] = Y - ay + by;
  }

  // A box as a toy block: the sides that face up and right first, then the
  // front. opts: {side (colour of the sides), edge (outline), rim}.
  function block(ctx, v, x, y, c, s, hw, hh, front, opts) {
    corners(v, x, y, c, s, hw, hh);
    const dx = EX * DEPTH * v.k, dy = EY * DEPTH * v.k;
    const side = (opts && opts.side) || front;
    // Each edge's outward normal on screen: top (s, -c), right (c, s), bottom (-s, c), left (-c, -s).
    const nx = [s, c, -s, -c], ny = [-c, s, c, -s];
    for (let e = 0; e < 4; e++) {
      if (nx[e] * EX + ny[e] * EY <= 0.02) continue;
      const a = e * 2, b = ((e + 1) % 4) * 2;
      const lit = nx[e] * SUNX + ny[e] * SUNY;
      ctx.fillStyle = tone(side, lit * 0.9 - 0.15);
      ctx.beginPath();
      ctx.moveTo(P[a], P[a + 1]); ctx.lineTo(P[b], P[b + 1]);
      ctx.lineTo(P[b] + dx, P[b + 1] + dy); ctx.lineTo(P[a] + dx, P[a + 1] + dy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = typeof front === 'string' && front[0] === '#' ? tone(front, 0) : front;
    ctx.beginPath();
    ctx.moveTo(P[0], P[1]); ctx.lineTo(P[2], P[3]); ctx.lineTo(P[4], P[5]); ctx.lineTo(P[6], P[7]);
    ctx.closePath();
    ctx.fill();
    if (opts && opts.edge) {
      ctx.strokeStyle = opts.edge;
      ctx.lineWidth = Math.max(1, v.k * 0.06);
      ctx.stroke();
    }
    // A thin warm line along whichever edges face the sun.
    if (!opts || opts.rim !== false) {
      ctx.lineWidth = Math.max(1, v.k * 0.07);
      for (let e = 0; e < 4; e++) {
        const lit = nx[e] * SUNX + ny[e] * SUNY;
        if (lit < 0.35) continue;
        const a = e * 2, b = ((e + 1) % 4) * 2;
        ctx.strokeStyle = 'rgba(255,226,170,' + (0.55 * lit).toFixed(2) + ')';
        ctx.beginPath();
        ctx.moveTo(P[a], P[a + 1]); ctx.lineTo(P[b], P[b + 1]);
        ctx.stroke();
      }
    }
  }

  // Draws into the box's own frame: f(ctx) works in world units with (0, 0)
  // at the box's middle.
  function local(ctx, v, x, y, c, s, f) {
    ctx.save();
    const k = v.k;
    ctx.transform(c * k, s * k, -s * k, c * k, v.ox + x * k, v.oy + y * k);
    f(ctx);
    ctx.restore();
  }

  // A word on a board or block, at its real size in pixels (a tiny font
  // scaled up renders badly in some browsers), turned with the board, and
  // centred on its capital height, so it sits the same in every font.
  const caps = new Map();
  function capHeight(ctx, font) {
    let h = caps.get(font);
    if (h === undefined) {
      ctx.font = font;
      const m = ctx.measureText('H');
      h = m.actualBoundingBoxAscent || 0.7 * parseFloat(font.split(' ')[1]);
      caps.set(font, h);
    }
    return h;
  }
  function words(ctx, v, x, y, c, s, text, size, weight, color, dy) {
    const px = Math.max(6, size * v.k);
    const font = weight + ' ' + px.toFixed(1) + 'px ' + FONT;
    ctx.save();
    ctx.setTransform(v.dpr * c, v.dpr * s, -v.dpr * s, v.dpr * c, v.dpr * (v.ox + x * v.k), v.dpr * (v.oy + y * v.k));
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.fillText(text, 0, capHeight(ctx, font) / 2 + (dy || 0) * v.k);
    ctx.restore();
  }

  // ---- the backdrop ------------------------------------------------------------------
  function backdrop(ctx, v, M) {
    const vw = v.vw, vh = v.vh, k = v.k;
    const horizon = v.oy + M.HORIZON * k;

    // Sky: deep blue overhead, through dusky violet and rose, to apricot at the sea.
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#1d2556');
    sky.addColorStop(0.32, '#323f7c');
    sky.addColorStop(0.6, '#6a5b9c');
    sky.addColorStop(0.8, '#c36f8d');
    sky.addColorStop(0.93, '#f0906d');
    sky.addColorStop(1, '#ffbf7e');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, vw, horizon + 1);

    // A few long, low clouds, lit pink from beneath.
    const clouds = [[0.12, 0.30, 0.22, 0.012], [0.62, 0.22, 0.30, 0.010], [0.85, 0.42, 0.20, 0.009],
      [0.30, 0.55, 0.26, 0.008], [0.70, 0.66, 0.34, 0.007], [0.05, 0.72, 0.24, 0.006]];
    for (const [cx, cy, cw, ch] of clouds) {
      const X = cx * vw, Y = cy * horizon, w = cw * Math.max(vw, 500), h = Math.max(4, ch * vh * 1.6);
      const g = ctx.createLinearGradient(0, Y - h, 0, Y + h);
      g.addColorStop(0, 'rgba(126,110,176,0)');
      g.addColorStop(0.45, 'rgba(160,120,180,0.28)');
      g.addColorStop(0.8, 'rgba(255,170,160,0.42)');
      g.addColorStop(1, 'rgba(255,190,160,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(X, Y, w / 2, h, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // The sun, half set, with a wide soft glow.
    const sx = v.ox + M.SUN.x * k, sr = M.SUN.r * k;
    const glow = ctx.createRadialGradient(sx, horizon, sr * 0.5, sx, horizon, sr * 6);
    glow.addColorStop(0, 'rgba(255,200,120,0.55)');
    glow.addColorStop(0.35, 'rgba(255,160,110,0.22)');
    glow.addColorStop(1, 'rgba(255,140,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - sr * 6, horizon - sr * 6, sr * 12, sr * 6);
    const disc = ctx.createLinearGradient(0, horizon - sr, 0, horizon);
    disc.addColorStop(0, '#fff2c2');
    disc.addColorStop(1, '#ffb45c');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(sx, horizon, sr, Math.PI, 0);
    ctx.fill();

    // The sea: warm at the horizon, deep blue nearer, with the sun's path on it.
    const sea = ctx.createLinearGradient(0, horizon, 0, vh);
    sea.addColorStop(0, '#e98c72');
    sea.addColorStop(0.08, '#8e6a98');
    sea.addColorStop(0.35, '#3c4686');
    sea.addColorStop(1, '#1d2552');
    ctx.fillStyle = sea;
    ctx.fillRect(0, horizon, vw, vh - horizon);
    ctx.fillStyle = 'rgba(255,214,150,0.55)';
    for (let i = 0; i < 9; i++) {
      const y = horizon + (2 + i * i * 0.9) * k * 0.12 + i * 2;
      const w = sr * (1.6 - i * 0.13) * (0.8 + 0.4 * ((i * 7) % 3) / 2);
      ctx.globalAlpha = 0.75 - i * 0.07;
      ctx.fillRect(sx - w / 2, y, w, Math.max(1, k * 0.12));
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,230,190,0.6)';
    ctx.fillRect(0, horizon - 0.5, vw, 1);

    // The dock: boards across the whole screen, on posts.
    const top = v.oy + M.DOCK * k;
    ctx.fillStyle = '#3a2730';
    for (let x = ((v.ox % (6 * k)) + 6 * k) % (6 * k) - 3 * k; x < vw + 6 * k; x += 6 * k) ctx.fillRect(x, top + 0.8 * k, 0.9 * k, vh);
    const deck = ctx.createLinearGradient(0, top, 0, top + 2.2 * k);
    deck.addColorStop(0, '#c98d5e');
    deck.addColorStop(0.18, '#9c6443');
    deck.addColorStop(1, '#6f4532');
    ctx.fillStyle = deck;
    ctx.fillRect(0, top, vw, 2.2 * k);
    ctx.fillStyle = 'rgba(40,20,20,0.35)';
    for (let x = ((v.ox % (4.5 * k)) + 4.5 * k) % (4.5 * k); x < vw; x += 4.5 * k) ctx.fillRect(x, top + 0.3 * k, Math.max(1, 0.08 * k), 1.9 * k);
    ctx.fillStyle = 'rgba(255,220,170,0.5)';
    ctx.fillRect(0, top, vw, Math.max(1, 0.1 * k));

    // Everything fixed in the machine.
    for (const b of M.statics) plank(ctx, v, b);
  }

  const LOOK = {
    shelf: { front: '#a86d45', side: '#c58956' },
    rail: { front: '#2f3a70', side: '#4a5aa0' },
    ledge: { front: '#a86d45', side: '#c58956' },
    plate: { front: '#2b3468', side: '#4656a0' },
    wall: { front: '#8b5a3c', side: '#a8714b' },
    post: { front: '#8b5a3c', side: '#a8714b' },
    stop: { front: '#ff6b5a', side: '#ff9a7a' },
  };
  function plank(ctx, v, b) {
    const L = LOOK[b.look] || LOOK.shelf;
    block(ctx, v, b.x, b.y, b.c, b.s, b.hw, b.hh, L.front, { side: L.side, edge: 'rgba(30,18,30,0.35)' });
    if (b.look === 'shelf' || b.look === 'ledge' || b.look === 'wall') {
      // A couple of grain lines along the plank.
      local(ctx, v, b.x, b.y, b.c, b.s, (g) => {
        g.strokeStyle = 'rgba(60,30,20,0.22)';
        g.lineWidth = 0.06;
        const long = b.hw > b.hh;
        for (let i = -1; i <= 1; i += 2) {
          g.beginPath();
          if (long) { g.moveTo(-b.hw + 0.4, i * b.hh * 0.35); g.lineTo(b.hw - 0.4, i * b.hh * 0.3); }
          else { g.moveTo(i * b.hw * 0.35, -b.hh + 0.4); g.lineTo(i * b.hw * 0.3, b.hh - 0.4); }
          g.stroke();
        }
      });
    }
    if (b.text) words(ctx, v, b.x, b.y, b.c, b.s, b.text, b.hh * 1.0, 700, '#fff1d6');
  }

  // ---- the pieces -----------------------------------------------------------------------
  function scene(ctx, v, M, t, now, fx, override) {
    const pose = (b) => (override && override.get(b)) || World.pose(b, t);
    const k = v.k;
    ctx.lineCap = 'round';

    // Signs: two strings to a nail, the board, its word, and the bell under it.
    for (const S of M.signs) {
      const p = pose(S), B = pose(S.bell);
      const hx = S.hw - 0.7;
      const tlx = p.x + p.c * -hx - p.s * -S.hh, tly = p.y + p.s * -hx + p.c * -S.hh;
      const trx = p.x + p.c * hx - p.s * -S.hh, try_ = p.y + p.s * hx + p.c * -S.hh;
      const nx = v.ox + S.pivotX * k, ny = v.oy + S.pivotY * k;
      ctx.strokeStyle = 'rgba(40,26,40,0.85)';
      ctx.lineWidth = Math.max(1, k * 0.09);
      ctx.beginPath();
      ctx.moveTo(v.ox + tlx * k, v.oy + tly * k); ctx.lineTo(nx, ny); ctx.lineTo(v.ox + trx * k, v.oy + try_ * k);
      ctx.stroke();
      ctx.fillStyle = '#2a2030';
      ctx.beginPath(); ctx.arc(nx, ny, Math.max(1.5, k * 0.22), 0, Math.PI * 2); ctx.fill();
      // the rod and bell
      const bx = p.x - p.s * S.hh, by = p.y + p.c * S.hh;
      ctx.beginPath(); ctx.moveTo(v.ox + bx * k, v.oy + by * k); ctx.lineTo(v.ox + B.x * k, v.oy + B.y * k); ctx.stroke();
      bell(ctx, v, S.bell, B, now);
      block(ctx, v, p.x, p.y, p.c, p.s, S.hw, S.hh, '#f6e2b8', { side: '#d4a46c', edge: 'rgba(70,40,30,0.55)' });
      words(ctx, v, p.x, p.y, p.c, p.s, S.label, S.hh * 1.0, 700, '#3d2618');
    }

    // Letters, and the strings of those still hanging.
    for (const L of M.letters) {
      const p = pose(L);
      const hangs = !L.released || (override && override.get(L));
      if (hangs) {
        const tx = p.x - p.s * -L.hh, ty = p.y + p.c * -L.hh;
        ctx.strokeStyle = 'rgba(40,26,40,0.8)';
        ctx.lineWidth = Math.max(1, k * 0.07);
        ctx.beginPath(); ctx.moveTo(v.ox + L.hookX * k, v.oy + L.hookY * k); ctx.lineTo(v.ox + tx * k, v.oy + ty * k); ctx.stroke();
      } else {
        // the cut string springs up into the rail
        const age = (now - (L.cutAt || now)) / 220;
        if (age < 1) {
          const len = (0.5 + L.hh * 0) * (1 - age);
          ctx.strokeStyle = 'rgba(40,26,40,' + (0.8 * (1 - age)).toFixed(2) + ')';
          ctx.lineWidth = Math.max(1, k * 0.07);
          ctx.beginPath(); ctx.moveTo(v.ox + L.hookX * k, v.oy + L.hookY * k); ctx.lineTo(v.ox + L.hookX * k, v.oy + (L.hookY + len) * k); ctx.stroke();
        }
      }
      ctx.fillStyle = '#2a2030';
      ctx.beginPath(); ctx.arc(v.ox + L.hookX * k, v.oy + L.hookY * k, Math.max(1.2, k * 0.14), 0, Math.PI * 2); ctx.fill();
      letter(ctx, v, L, p, now);
    }

    // Before the first tap: a soft ring that swells out from the first domino.
    if (fx.ring) {
      const f = M.first, a = (now % 1800) / 1800;
      const X = v.ox + f.x * k, Y = v.oy + (f.y - f.hh * 0.3) * k;
      ctx.strokeStyle = 'rgba(255,241,214,' + (0.7 * (1 - a) * (1 - a)).toFixed(3) + ')';
      ctx.lineWidth = Math.max(1.5, k * 0.16);
      ctx.beginPath(); ctx.arc(X, Y, (0.9 + a * 2.6) * k, 0, Math.PI * 2); ctx.stroke();
    }
    for (const D of M.dominoes) domino(ctx, v, D, pose(D), D === M.first && fx.hint ? fx.hint : 0);
    for (const B of M.balls) ball(ctx, v, B, pose(B));

    fx.draw(ctx, v, now);
  }

  function letter(ctx, v, L, p, now) {
    // A small squash when it lands.
    let sy = 1;
    if (L.landedAt) {
      const a = (now - L.landedAt) / 260;
      if (a < 1) sy = 1 - 0.07 * Math.sin(a * Math.PI) * (1 - a);
    }
    const hh = L.hh * sy, y = p.y + (L.hh - hh) * p.c;
    block(ctx, v, p.x, y, p.c, p.s, L.hw, hh, '#fbefd6', { side: '#e3bf8a', edge: 'rgba(80,50,40,0.45)' });
    local(ctx, v, p.x, y, p.c, p.s, (g) => {
      const ins = 0.32;
      g.strokeStyle = L.color;
      g.globalAlpha = 0.75;
      g.lineWidth = 0.14;
      roundRect(g, -L.hw + ins, -hh + ins, 2 * (L.hw - ins), 2 * (hh - ins), 0.35);
      g.stroke();
      g.globalAlpha = 1;
    });
    // The letter, on a baseline shared by every block (capitals and small
    // letters sit on the same line), at its real size in pixels.
    const k = v.k, px = L.hh * 1.3 * k;
    const ch = L.glyph === "'" ? '\u2019' : L.glyph;
    const base = L.hh * 0.47 * sy * k;
    ctx.save();
    ctx.setTransform(v.dpr * p.c, v.dpr * p.s, -v.dpr * p.s, v.dpr * p.c, v.dpr * (v.ox + p.x * k), v.dpr * (v.oy + y * k));
    ctx.font = '800 ' + px.toFixed(1) + 'px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(60,30,40,0.25)';
    ctx.fillText(ch, 0.07 * k, base + 0.1 * k);
    ctx.fillStyle = L.color;
    ctx.fillText(ch, 0, base);
    ctx.restore();
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
  }

  function domino(ctx, v, D, p, rock) {
    let { x, y, c, s } = p;
    if (rock) {
      // Rock about the front foot, inviting a push.
      const a = rock, ca = 1 - a * a / 2, sa = a;
      const fx = x + c * D.hw - s * D.hh, fy = y + s * D.hw + c * D.hh;
      const rx = x - fx, ry = y - fy;
      x = fx + ca * rx - sa * ry; y = fy + sa * rx + ca * ry;
      const nc = c * ca - s * sa, ns = s * ca + c * sa;
      c = nc; s = ns;
    }
    block(ctx, v, x, y, c, s, D.hw, D.hh, D.color, { edge: 'rgba(40,20,40,0.35)' });
    if (D.hw * 2 * v.k < 6) return;
    local(ctx, v, x, y, c, s, (g) => {
      g.fillStyle = 'rgba(255,248,235,0.9)';
      g.fillRect(-D.hw * 0.7, -0.03, D.hw * 1.4, 0.06);
      const r = Math.min(0.11, D.hw * 0.28);
      const pip = (n, sign) => {
        for (let i = 0; i < n; i++) {
          const yy = sign * D.hh * (0.25 + 0.5 * (i + 1) / (n + 1));
          g.beginPath(); g.arc(0, yy, r, 0, Math.PI * 2); g.fill();
        }
      };
      pip(D.pips[0], -1); pip(D.pips[1], 1);
    });
  }

  const BEACH = ['#ff5a5f', '#fff6e8', '#3fa7ff', '#fff6e8', '#ffc93c', '#fff6e8'];
  function ball(ctx, v, B, p) {
    const k = v.k, X = v.ox + p.x * k, Y = v.oy + p.y * k, R = B.r * k;
    const a = Math.atan2(p.s, p.c);
    ctx.save();
    ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.clip();
    if (B.look === 'beach') {
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = BEACH[i];
        ctx.beginPath(); ctx.moveTo(X, Y);
        ctx.arc(X, Y, R + 1, a + i * Math.PI / 3, a + (i + 1) * Math.PI / 3);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#fff6e8';
      ctx.beginPath(); ctx.arc(X, Y, R * 0.18, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#2bb8a6';
      ctx.fillRect(X - R, Y - R, 2 * R, 2 * R);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = R * 0.28;
      ctx.beginPath(); ctx.arc(X, Y, R * 0.55, a, a + 2.2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,214,90,0.9)';
      ctx.beginPath(); ctx.arc(X, Y, R * 0.55, a + Math.PI, a + Math.PI + 1.6); ctx.stroke();
    }
    // light from the right, shade on the left, fixed while it turns
    const g = ctx.createRadialGradient(X + R * 0.4, Y - R * 0.45, R * 0.05, X, Y, R * 1.05);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.25, 'rgba(255,240,220,0.12)');
    g.addColorStop(0.7, 'rgba(40,20,60,0.05)');
    g.addColorStop(1, 'rgba(40,20,60,0.4)');
    ctx.fillStyle = g;
    ctx.fillRect(X - R, Y - R, 2 * R, 2 * R);
    ctx.restore();
    ctx.strokeStyle = 'rgba(40,20,40,0.45)';
    ctx.lineWidth = Math.max(1, k * 0.06);
    ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.stroke();
  }

  function bell(ctx, v, B, p, now) {
    const k = v.k, X = v.ox + p.x * k, Y = v.oy + p.y * k, R = B.r * k;
    const g = ctx.createRadialGradient(X + R * 0.35, Y - R * 0.4, R * 0.1, X, Y, R);
    g.addColorStop(0, '#fff3b0');
    g.addColorStop(0.5, '#ffc93c');
    g.addColorStop(1, '#d98a1c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.fill();
    // rings when it has just been struck
    if (B.rangAt) {
      const a = (now - B.rangAt) / 500;
      if (a < 1) {
        ctx.strokeStyle = 'rgba(255,240,200,' + (0.9 * (1 - a)).toFixed(2) + ')';
        ctx.lineWidth = Math.max(1, k * 0.1);
        for (let i = 0; i < 2; i++) {
          const rr = R * (1.6 + a * 2.2 + i * 0.8);
          ctx.beginPath(); ctx.arc(X, Y, rr, -2.4, -0.7); ctx.stroke();
          ctx.beginPath(); ctx.arc(X, Y, rr, Math.PI - 0.7 + 0.0, Math.PI + 0.7 + 0.0, false); ctx.stroke();
        }
      }
    }
  }

  // ---- little effects -----------------------------------------------------------------
  // Dust where a letter lands, and confetti when the name is complete. These
  // are for the eye only: they do not touch the physics.
  function Fx() {
    this.dust = [];
    this.bits = [];
    this.hint = 0;
  }
  Fx.prototype.clear = function () { this.dust.length = 0; this.bits.length = 0; };
  Fx.prototype.puff = function (x, y, w, now) {
    for (let i = 0; i < 10; i++) {
      const side = i % 2 ? 1 : -1, f = (i >> 1) / 5;
      this.dust.push({ x: x + side * w * (0.6 + f * 0.5), y, vx: side * (1.2 + f * 2.2), vy: -0.6 - f * 0.8, r: 0.35 + f * 0.25, t0: now, life: 520 + f * 260 });
    }
  };
  // Two bursts from the dock, either side of the nameplate, thrown up and
  // inwards over the name. In world units, so it scales with the machine.
  Fx.prototype.confetti = function (M, now) {
    const cols = ['#ff6b5a', '#ff9f43', '#ffc93c', '#3ccf9e', '#4aa8ff', '#8a7dff', '#ff7eb6', '#fff6e6'];
    const n = 160;
    for (let i = 0; i < n; i++) {
      const left = i % 2 === 0, j = i >> 1;
      const ang = (left ? 1 : -1) * (0.12 + ((j * 37) % 23) / 23 * 0.42);   // radians from straight up, tilted inwards
      const sp = 38 + ((j * 53) % 17) / 17 * 20;
      this.bits.push({
        x: left ? 2.5 : M.W - 2.5, y: M.DOCK,
        vx: Math.sin(ang) * sp, vy: -Math.cos(ang) * sp,
        rot: j * 0.7, vr: ((j * 13) % 9 - 4) * 2.2, flip: j * 1.3, vf: 6 + (j % 5) * 2, sway: (j % 7) * 0.9,
        w: 0.3 + (j % 3) * 0.06, h: 0.6 + (j % 4) * 0.08,
        col: cols[j % cols.length], t0: now + (j % 12) * 16, life: 4200 + (j % 7) * 260,
      });
    }
  };
  Fx.prototype.busy = function () { return this.dust.length > 0 || this.bits.length > 0; };
  Fx.prototype.step = function (dt) {
    for (const d of this.dust) { d.x += d.vx * dt; d.y += d.vy * dt; d.vx *= 1 - 2.5 * dt; d.vy *= 1 - 2.5 * dt; }
    for (const b of this.bits) {
      b.vy += 22 * dt;                                      // world units a second
      const drag = 1 - 1.1 * dt;
      b.vx *= drag; b.vy *= drag;
      if (b.vy > 4) b.vy = 4 + (b.vy - 4) * 0.85;            // paper drifts down slowly
      b.x += (b.vx + Math.sin(b.flip * 0.4 + b.sway) * 1.6) * dt; b.y += b.vy * dt;
      b.rot += b.vr * dt; b.flip += b.vf * dt;
    }
  };
  Fx.prototype.draw = function (ctx, v, now) {
    const k = v.k;
    this.dust = this.dust.filter((d) => now - d.t0 < d.life);
    for (const d of this.dust) {
      const a = (now - d.t0) / d.life;
      ctx.fillStyle = 'rgba(255,236,206,' + (0.55 * (1 - a)).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(v.ox + d.x * k, v.oy + d.y * k, (d.r + a * 0.7) * k, 0, Math.PI * 2); ctx.fill();
    }
    this.bits = this.bits.filter((b) => now - b.t0 < b.life);
    for (const b of this.bits) {
      if (now < b.t0) continue;
      const a = (now - b.t0) / b.life;
      ctx.save();
      ctx.globalAlpha = a > 0.8 ? (1 - a) / 0.2 : 1;
      ctx.translate(v.ox + b.x * k, v.oy + b.y * k);
      ctx.rotate(b.rot);
      ctx.scale(1, Math.cos(b.flip));
      ctx.fillStyle = b.col;
      ctx.fillRect(-b.w * k / 2, -b.h * k / 2, b.w * k, b.h * k);
      ctx.restore();
    }
  };

  root.Chain.paint = { backdrop, scene, Fx, FONT };
})(typeof window !== 'undefined' ? window : globalThis);
