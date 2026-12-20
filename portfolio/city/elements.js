// What the menu offers in this first slice: the bomb, and a few things to
// try against the street. `name` is the word in the menu, `note` shows when
// it is picked, `color` is the word's colour and `is` the kind it lays down
// (kinds.js). Plain powder-game names, and notes that only say what a thing
// does: Jake did not want them themed on him or on coding (Dec 15 2026).
(function () {
  'use strict';
  const P = window.Powder = window.Powder || {};

  P.table = [
    { name: 'bomb', is: 'BOMB', color: '#ff4a4a',
      note: 'drops, and goes off where it lands. the squares pick how big.' },
    { name: 'fire', is: 'FIRE', color: '#ff7a1f',
      note: 'burns wood, furniture and floors. water puts it out.' },
    { name: 'sand', is: 'SAND', color: 'rainbow',
      note: 'falls and piles up. changes colour as you pour.' },
    { name: 'water', is: 'WATER', color: '#4a97ff',
      note: 'runs downhill and pools. puts out fire.' },
  ];

  // Not an element, but picked the same way.
  P.eraser = { name: 'erase', is: 'EMPTY', color: '#f3f0e7',
    note: 'rubs out anything, the city included. reset puts it back.' };
})();
