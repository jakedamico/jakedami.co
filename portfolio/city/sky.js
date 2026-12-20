// The sky behind it all. Not part of the sim: a picture the empty cells
// show. Sunset, the sun low on the left, deep blue overhead going through
// violet and rose to gold at the horizon, banded and dithered like the
// rest; a few long clouds lit from underneath, and a hazy far-off skyline.
(function () {
  'use strict';
  const P = window.Powder;
  const { rgb, parse, mix } = P.colors;

  const SKY = [[0, '#0d1338'], [0.26, '#1a2561'], [0.46, '#36306f'], [0.6, '#5d3a7c'], [0.72, '#93466f'],
    [0.82, '#c65b58'], [0.91, '#e8874f'], [1, '#f3b766']];
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const bayer = (x, y) => (BAYER[(x & 3) + (y & 3) * 4] + 0.5) / 16;

  function rng(seed) {             // mulberry32
    let a = seed >>> 0;
    return () => {
      a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function skyAt(t) {
    for (let k = 1; k < SKY.length; k++) {
      if (t <= SKY[k][0]) return mix(SKY[k - 1][1], SKY[k][1], (t - SKY[k - 1][0]) / (SKY[k][0] - SKY[k - 1][0]));
    }
    return SKY[SKY.length - 1][1];
  }
  const px = (h) => { const c = parse(h); return rgb(c[0], c[1], c[2]); };
  function toward(p, h, t) {
    const c = parse(h), r = p & 255, g = p >> 8 & 255, b = p >> 16 & 255;
    return rgb(Math.round(r + (c[0] - r) * t), Math.round(g + (c[1] - g) * t), Math.round(b + (c[2] - b) * t));
  }

  // W x H pixels; G is the first row of ground.
  P.paintSky = function (W, H, G, seed) {
    const out = new Uint32Array(W * H);
    const R = rng(seed || 7);
    const BANDS = 26, band = [];
    for (let k = 0; k <= BANDS; k++) band.push(px(skyAt(k / BANDS)));
    const sunX = W * 0.16, sunY = G - Math.max(10, G * 0.06), sunR = Math.max(6, Math.min(W, G) / 26);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        // The warm band climbs a little higher over the sun.
        const lift = 0.1 * Math.exp(-Math.pow((x - sunX) / (W * 0.28), 2));
        const t = Math.min(1, y / G * (1 + lift)) * BANDS;
        const k = Math.min(BANDS - 1, t | 0);
        out[y * W + x] = band[t - k > bayer(x, y) ? k + 1 : k];
      }
    }
    // A few stars, high up where it is already dark.
    const stars = [px('#4d5288'), px('#8a8fc0'), px('#d8dbf5')];
    for (let n = Math.round(W * G / 1400); n > 0; n--) {
      const x = (R() * W) | 0, y = (Math.pow(R(), 2) * G * 0.4) | 0, v = R();
      out[y * W + x] = stars[v < 0.6 ? 0 : v < 0.92 ? 1 : 2];
    }
    // The sun, low and soft-edged, with a dithered glow round it.
    for (let y = Math.floor(sunY - sunR * 3); y <= sunY + sunR * 3; y++) {
      for (let x = Math.floor(sunX - sunR * 3); x <= sunX + sunR * 3; x++) {
        if (x < 0 || y < 0 || x >= W || y >= G) continue;
        const d = Math.hypot(x + 0.5 - sunX, (y + 0.5 - sunY) * 1.05) / sunR;
        const i = y * W + x;
        if (d < 1) out[i] = px(d < 0.75 ? '#fff1c4' : '#ffdf9a');
        else if (d < 3 && bayer(x, y) < (3 - d) / 2 * 0.55) out[i] = toward(out[i], '#ffc77c', 0.45);
      }
    }
    // Clouds: long, flat underneath and lumpy on top, lit warm from below.
    for (let n = Math.max(3, Math.round(W / 170)); n > 0; n--) {
      const cx = R() * W, cy = G * (0.18 + R() * 0.42), a = 30 + R() * W * 0.12, b = 2 + R() * 4;
      for (let y = Math.floor(cy - b - 2); y <= cy + b + 2; y++) {
        for (let x = Math.floor(cx - a); x <= cx + a; x++) {
          if (x < 0 || x >= W || y < 1 || y >= G) continue;
          const u = (x - cx) / a, v = (y - cy) / b;
          const d = u * u + v * v * (v < 0 ? 1 : 2.4) + (v < 0 ? 0.3 : 0.08) * Math.sin(x * 0.19 + n * 2.1) + 0.12 * Math.sin(x * 0.07 + n);
          if (d > 1 || (d > 0.6 && bayer(x, y) < (d - 0.6) / 0.4)) continue;
          const i = y * W + x;
          out[i] = v > 0 ? toward(out[i], '#ff9470', 0.34) : toward(out[i], '#b4a2dc', 0.22);
        }
      }
    }
    // The far city: a hazy row, then a darker one in front with a few lit windows.
    const rows = [{ c: '#7a5288', lo: 0.04, hi: 0.15, wmin: 8, wmax: 26, lit: 0 },
      { c: '#54396f', lo: 0.02, hi: 0.09, wmin: 10, wmax: 30, lit: 0.05 }];
    const warm = px('#e6a46a');
    for (const row of rows) {
      const c = px(row.c);
      for (let x = 0; x < W;) {
        const w = (row.wmin + R() * (row.wmax - row.wmin)) | 0, h = (G * (row.lo + R() * (row.hi - row.lo))) | 0;
        const step = R() < 0.3 ? (w / 4) | 0 : 0;
        for (let yy = G - h; yy < G; yy++) {
          const inset = step && yy < G - h + step * 2 ? step : 0;
          for (let xx = x + inset; xx < Math.min(W, x + w - inset); xx++) {
            out[yy * W + xx] = row.lit && (xx - x) % 3 === 1 && (yy - G + h) % 4 === 2 && R() < row.lit ? warm : c;
          }
        }
        x += w + ((R() * 4) | 0);
      }
    }
    // Under the street, where a crater opens: dark earth.
    const deep = px('#160f0e');
    for (let i = G * W; i < W * H; i++) out[i] = deep;
    return out;
  };
})();
