// The page's one typeface: a hand-cut bitmap, 5 cells wide and 7 tall, with
// two more rows for the tails of g j p q y. Everything on the page is set in
// it, at 1x for small text and scaled up in whole cells for the name, so the
// letters are made of the same squares as the powder that lands on them.
(function () {
  'use strict';
  const P = window.Powder = window.Powder || {};

  // Rows top to bottom, '#' is a filled cell. Empty columns are trimmed, so
  // the face is proportional: i and l come out 3 wide, the apostrophe 2.
  const SRC = {
    A: '.###. #...# #...# ##### #...# #...# #...#',
    B: '####. #...# #...# ####. #...# #...# ####.',
    C: '.###. #...# #.... #.... #.... #...# .###.',
    D: '####. #...# #...# #...# #...# #...# ####.',
    E: '##### #.... #.... ####. #.... #.... #####',
    F: '##### #.... #.... ####. #.... #.... #....',
    G: '.###. #...# #.... #.### #...# #...# .###.',
    H: '#...# #...# #...# ##### #...# #...# #...#',
    I: '.###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.',
    J: '..### ...#. ...#. ...#. ...#. #..#. .##..',
    K: '#...# #..#. #.#.. ##... #.#.. #..#. #...#',
    L: '#.... #.... #.... #.... #.... #.... #####',
    M: '#...# ##.## #.#.# #.#.# #...# #...# #...#',
    N: '#...# ##..# #.#.# #..## #...# #...# #...#',
    O: '.###. #...# #...# #...# #...# #...# .###.',
    P: '####. #...# #...# ####. #.... #.... #....',
    Q: '.###. #...# #...# #...# #.#.# #..#. .##.#',
    R: '####. #...# #...# ####. #.#.. #..#. #...#',
    S: '.#### #.... #.... .###. ....# ....# ####.',
    T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
    U: '#...# #...# #...# #...# #...# #...# .###.',
    V: '#...# #...# #...# #...# #...# .#.#. ..#..',
    W: '#...# #...# #...# #.#.# #.#.# ##.## #...#',
    X: '#...# #...# .#.#. ..#.. .#.#. #...# #...#',
    Y: '#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..',
    Z: '##### ....# ...#. ..#.. .#... #.... #####',
    a: '..... ..... .###. ....# .#### #...# .####',
    b: '#.... #.... #.##. ##..# #...# #...# ####.',
    c: '..... ..... .###. #.... #.... #...# .###.',
    d: '....# ....# .##.# #..## #...# #...# .####',
    e: '..... ..... .###. #...# ##### #.... .###.',
    f: '..##. .#..# .#... ###.. .#... .#... .#...',
    g: '..... ..... .#### #...# #...# #...# .#### ....# .###.',
    h: '#.... #.... #.##. ##..# #...# #...# #...#',
    i: '..#.. ..... .##.. ..#.. ..#.. ..#.. .###.',
    j: '...#. ..... ..##. ...#. ...#. ...#. ...#. #..#. .##..',
    k: '#.... #.... #..#. #.#.. ##... #.#.. #..#.',
    l: '.##.. ..#.. ..#.. ..#.. ..#.. ..#.. .###.',
    m: '..... ..... ##.#. #.#.# #.#.# #...# #...#',
    n: '..... ..... #.##. ##..# #...# #...# #...#',
    o: '..... ..... .###. #...# #...# #...# .###.',
    p: '..... ..... #.##. ##..# #...# #...# ####. #.... #....',
    q: '..... ..... .##.# #..## #...# #...# .#### ....# ....#',
    r: '..... ..... #.##. ##..# #.... #.... #....',
    s: '..... ..... .###. #.... .###. ....# ####.',
    t: '.#... .#... ###.. .#... .#... .#..# ..##.',
    u: '..... ..... #...# #...# #...# #..## .##.#',
    v: '..... ..... #...# #...# #...# .#.#. ..#..',
    w: '..... ..... #...# #...# #.#.# #.#.# .#.#.',
    x: '..... ..... #...# .#.#. ..#.. .#.#. #...#',
    y: '..... ..... #...# #...# #...# #...# .#### ....# .###.',
    z: '..... ..... ##### ...#. ..#.. .#... #####',
    0: '.###. #...# #..## #.#.# ##..# #...# .###.',
    1: '..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.',
    2: '.###. #...# ....# ...#. ..#.. .#... #####',
    3: '##### ...#. ..#.. ...#. ....# #...# .###.',
    4: '...#. ..##. .#.#. #..#. ##### ...#. ...#.',
    5: '##### #.... ####. ....# ....# #...# .###.',
    6: '..##. .#... #.... ####. #...# #...# .###.',
    7: '##### ....# ...#. ..#.. .#... .#... .#...',
    8: '.###. #...# #...# .###. #...# #...# .###.',
    9: '.###. #...# #...# .#### ....# ...#. .##..',
    '.': '..... ..... ..... ..... ..... .##.. .##..',
    ',': '..... ..... ..... ..... ..... .##.. ..#.. .#...',
    "'": '..#.. ..#.. .#...',
    '!': '..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..',
    '?': '.###. #...# ....# ...#. ..#.. ..... ..#..',
    ':': '..... ..... .##.. .##.. ..... .##.. .##..',
    '-': '..... ..... ..... .###. ..... ..... .....',
    '+': '..... ..#.. ..#.. ##### ..#.. ..#.. .....',
    '/': '....# ....# ...#. ..#.. .#... #.... #....',
    '(': '...#. ..#.. .#... .#... .#... ..#.. ...#.',
    ')': '.#... ..#.. ...#. ...#. ...#. ..#.. .#...',
  };

  const glyphs = {};
  for (const ch in SRC) {
    const rows = SRC[ch].split(' ');
    let lo = 5, hi = -1;
    for (const r of rows) {
      for (let x = 0; x < r.length; x++) {
        if (r[x] !== '#') continue;
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      }
    }
    const bits = rows.map((r) => {
      let b = 0;
      for (let x = lo; x <= hi; x++) if (r[x] === '#') b |= 1 << (x - lo);
      return b;
    });
    glyphs[ch] = { w: hi - lo + 1, bits };
  }

  const SPACE = 3;       // cells; every glyph is followed by one more
  const CAP = 7;         // rows from the top of a capital to the baseline
  const LINE = 10;       // rows from one line of 1x text to the next

  function advance(ch) {
    return (ch === ' ' ? SPACE : (glyphs[ch] || glyphs['?']).w) + 1;
  }

  // Width of `text` in cells at `scale`, without the trailing gap.
  function measure(text, scale) {
    let w = 0;
    for (let n = 0; n < text.length; n++) w += advance(text[n]);
    return Math.max(0, w - 1) * (scale || 1);
  }

  // Calls plot(x, y, n) for every filled cell of `text`, top-left at (x, y);
  // n is the index of the character the cell belongs to.
  function draw(text, x, y, scale, plot) {
    scale = scale || 1;
    let cx = x;
    for (let n = 0; n < text.length; n++) {
      const ch = text[n];
      if (ch !== ' ') {
        const g = glyphs[ch] || glyphs['?'];
        for (let r = 0; r < g.bits.length; r++) {
          const b = g.bits[r];
          if (!b) continue;
          for (let c = 0; c < g.w; c++) {
            if (!(b >> c & 1)) continue;
            for (let sy = 0; sy < scale; sy++) {
              for (let sx = 0; sx < scale; sx++) plot(cx + c * scale + sx, y + r * scale + sy, n);
            }
          }
        }
      }
      cx += advance(ch) * scale;
    }
  }

  // Breaks `text` into lines no wider than `width` cells at 1x.
  function wrap(text, width) {
    const lines = [];
    let line = '';
    for (const word of text.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && measure(next) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  P.font = { glyphs, measure, draw, wrap, CAP, LINE };
})();
