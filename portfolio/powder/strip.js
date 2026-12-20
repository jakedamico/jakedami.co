// The strip under the street: the note for whatever is picked, the element
// table, and the pen. layoutStrip decides where everything goes and how tall
// the strip is; paintStrip draws it into the canvas below the sim. main.js
// lays real buttons over the drawn words.
(function () {
  'use strict';
  const P = window.Powder = window.Powder || {};
  const F = P.font, col = P.colors;

  const NARROW = 560;              // grids under this many cells wide get the phone layout

  const PEN_BOX = 11;
  const PEN_SIDES = [1, 3, 5, 9];

  // Decides where everything in the strip goes, in cells from the strip's top
  // left, and how tall the strip is. `tools` is the element table plus the
  // eraser (last). Returns hit boxes for main.js to lay real buttons over.
  //
  //   wide     note ................................... 1234 dots
  //            draw with  sand water fire seed ...   pen . : # #  erase reset
  //                       iron nitro firework ...
  //
  //   narrow   note, wrapped
  //            sand water fire seed mud ant wood brick
  //            iron nitro acid bomb firework stars block
  //            . : # #  erase reset              1234 dots
  P.layoutStrip = function (W, tools, safeRows) {
    const narrow = W < NARROW;
    const m = narrow ? 7 : 12, pitch = narrow ? 24 : 16, gap = narrow ? 7 : 9;
    const usable = W - 2 * m, drop = (pitch - 7) >> 1;
    const eraser = tools.length - 1;
    const hits = [];

    // A phone has no room for the words "draw with"; the row of coloured names says it.
    const leadText = narrow ? '' : 'draw with', leadW = narrow ? 0 : F.measure(leadText) + gap + 2;
    const widths = tools.slice(0, eraser).map((t) => F.measure(t.name));
    const penLabel = narrow ? 0 : F.measure('pen') + 4;      // a phone has no room for the word; the squares say it
    const penPitch = narrow ? PEN_BOX + 9 : PEN_BOX + 1;     // spaced out under a thumb
    const penW = penLabel + 4 * penPitch;
    const eraseW = F.measure('erase'), resetW = F.measure('reset'), dotsW = F.measure('00000 dots');
    const clusterW = penW + 10 + eraseW + 10 + resetW;

    // The table wraps like a sentence. On a wide page later rows hang under
    // the first word; on a phone they go back to the margin to save room.
    const first = leadW, rest = narrow ? 0 : leadW;
    const flow = (limit) => {
      const out = [[]];
      let x = first;
      widths.forEach((w, n) => {
        const row = out[out.length - 1];
        if (row.length && x + w > limit) { out.push([n]); x = rest + w + gap; }
        else { row.push(n); x += w + gap; }
      });
      return out;
    };
    // The pen sits to the right of the table if that costs no more than two rows.
    const beside = !narrow && flow(usable - clusterW - 24).length <= 2;
    const room = beside ? usable - clusterW - 24 : usable;
    // Then the rows are evened out: the narrowest wrap that needs no extra row.
    let table = flow(room);
    for (let limit = first + Math.max.apply(null, widths); limit < room; limit++) {
      const tighter = flow(limit);
      if (tighter.length <= table.length) { table = tighter; break; }
    }

    const noteW = narrow ? usable : usable - dotsW - 14;
    let lines = 1;
    for (const t of tools) lines = Math.max(lines, F.wrap(t.name + ' ' + t.note, noteW).length);

    let y = 5;
    const note = { x: m, y, w: noteW };
    y += lines * F.LINE + 3;

    const lead = { text: leadText, x: m, y: y + drop };
    const tableY = y;
    table.forEach((row, r) => {
      let x = m + (r ? rest : first);
      for (const n of row) {
        const w = widths[n];
        hits.push({ kind: 'tool', n, x: x - (gap >> 1), y, w: w + gap, h: pitch, tx: x, ty: y + drop, tw: w });
        x += w + gap;
      }
      y += pitch;
    });

    const cluster = beside ? { x: W - m - clusterW, y: tableY } : { x: m, y };
    if (!beside) y += pitch;
    {
      let cx = cluster.x;
      const cy = cluster.y, ty = cy + drop;
      cluster.pen = penLabel ? { x: cx, y: ty } : null;
      cx += penLabel;
      for (let p = 0; p < 4; p++) {
        hits.push({ kind: 'pen', n: p, x: cx, y: cy, w: penPitch, h: pitch, bx: cx + ((penPitch - PEN_BOX) >> 1), by: ty - 2 });
        cx += penPitch;
      }
      cx += 10;
      hits.push({ kind: 'tool', n: eraser, x: cx - 5, y: cy, w: eraseW + 10, h: pitch, tx: cx, ty, tw: eraseW });
      cx += eraseW + 10;
      hits.push({ kind: 'reset', x: cx - 5, y: cy, w: resetW + 10, h: pitch, tx: cx, ty, tw: resetW });
      cluster.dots = { right: W - m, y: narrow ? ty : note.y };
    }

    y += 3 + safeRows;
    return { U: y, hits, note, lead, cluster, lines };
  };

  // Paints the strip into `buf` (the whole canvas, W wide) starting at row H.
  // state: { tool, pen, dots }.
  P.paintStrip = function (buf, W, H, lay, tools, state) {
    const base = H * W, U = lay.U;
    buf.fill(col.BLACK, base, base + U * W);
    const dot = (x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < U) buf[base + y * W + x] = c; };
    const text = (str, x, y, c) => F.draw(str, x, y, 1, (px, py) => dot(px, py, c));
    const white = col.ink[0], quiet = col.ink[1], faint = col.hex('#5f5c56');
    // Sand's word runs through the wheel like the sand does.
    const colour = (t) => (t.color === 'rainbow'
      ? (dx) => col.sand[((dx * 11) & 0xfc) | 1]
      : ((c) => () => c)(col.hex(t.color)));

    // The note: the picked thing's name in its colour, then why it is here.
    const tool = tools[state.tool], tint = colour(tool);
    const noteLines = F.wrap(tool.name + ' ' + tool.note, lay.note.w);
    noteLines.forEach((line, n) => {
      const named = n === 0 ? tool.name.length : 0;
      F.draw(line, lay.note.x, lay.note.y + n * F.LINE, 1,
        (px, py, k) => dot(px, py, k < named ? tint(px - lay.note.x) : white));
    });

    if (lay.lead.text) text(lay.lead.text, lay.lead.x, lay.lead.y, quiet);

    for (const h of lay.hits) {
      if (h.kind === 'pen') {
        const side = PEN_SIDES[h.n], c = state.pen === h.n ? white : faint;
        const x0 = h.bx + ((PEN_BOX - side) >> 1), y0 = h.by + ((PEN_BOX - side) >> 1);
        for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) dot(x0 + i, y0 + j, c);
        continue;
      }
      if (h.kind === 'reset') { text('reset', h.tx, h.ty, quiet); continue; }
      const t = tools[h.n], c = colour(t);
      if (state.tool === h.n) {
        // Picked: a filled plate in its colour, the word knocked out of it.
        for (let j = -3; j < 10; j++) for (let i = -3; i < h.tw + 3; i++) dot(h.tx + i, h.ty + j, c(i + 3));
        text(t.name, h.tx, h.ty, col.BLACK);
      } else F.draw(t.name, h.tx, h.ty, 1, (px, py) => dot(px, py, c(px - h.tx)));
    }

    if (lay.cluster.pen) text('pen', lay.cluster.pen.x, lay.cluster.pen.y, quiet);
    const count = state.dots + ' dots';
    text(count, lay.cluster.dots.right - F.measure(count), lay.cluster.dots.y, faint);
  };
})();
