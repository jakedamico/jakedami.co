// The element table: what the menu at the bottom of the page offers. `name`
// is the word in the menu, `note` is what shows when it is picked, `color` is
// the word's colour, and `is` picks how it behaves (the materials live in
// sim.js):
//
//   SAND   rainbow powder        WATER  liquid, grows seeds, puts out fire
//   FIRE   burns what can burn   SEED   sprouts into a plant when it gets wet
//   MUD    thick liquid, grows seeds and plants taller
//   ANT    crawls, eats plants   WOOD   solid, burns slowly
//   MASON  brick: solid, will not burn
//   IRON   heavy powder, sinks through everything
//   NITRO  liquid, explodes when lit
//   ACID   liquid, eats what it touches and is used up doing it
//   BOMB   falls, and blows a hole where it lands
//   FWORK  powder, launches and bursts when lit
//   DUST   drifts up, stops, and stays as a twinkling star
//   BLOCK  solid, nothing moves it or brings it down
//
// Wood and brick are built things, like the city: they stand while they are
// joined to the ground (or to a block) and crumble when they are not.
//
// Plain powder-game names, and notes that only say what a thing does. A first
// pass named them after Jake and his work (idea, coffee, bug, "the gym"); he
// did not want them themed on him or on coding, for now (Jake, Dec 15 2026).
(function () {
  'use strict';
  const P = window.Powder = window.Powder || {};

  P.table = [
    { name: 'sand', is: 'SAND', color: 'rainbow',
      note: 'falls and piles up. changes colour as you pour.' },
    { name: 'water', is: 'WATER', color: '#4a97ff',
      note: 'runs downhill and pools. puts out fire, wakes up seeds.' },
    { name: 'fire', is: 'FIRE', color: '#ff7a1f',
      note: 'burns wood, plants and ants. water puts it out.' },
    { name: 'seed', is: 'SEED', color: '#fff0a8',
      note: 'does nothing until it gets wet. then it grows and flowers.' },
    { name: 'mud', is: 'MUD', color: '#b0703f',
      note: 'thick water. seeds grow taller in it.' },
    { name: 'ant', is: 'ANT', color: '#ff6f9c',
      note: 'crawls over anything, eats plants, and multiplies.' },
    { name: 'wood', is: 'WOOD', color: '#d59b5a',
      note: 'burns. stands only while it is fixed to something.' },
    { name: 'brick', is: 'MASON', color: '#c2634a',
      note: 'will not burn. stands only while it is fixed to something.' },
    { name: 'iron', is: 'IRON', color: '#a9bccd',
      note: 'heavy. sinks through sand and water, will not burn.' },
    { name: 'nitro', is: 'NITRO', color: '#ffd21f',
      note: 'a liquid that explodes when fire touches it.' },
    { name: 'acid', is: 'ACID', color: '#8dff3a',
      note: 'eats through nearly anything, and is used up doing it.' },
    { name: 'bomb', is: 'BOMB', color: '#ff4a4a',
      note: 'falls, and blows a hole where it lands.' },
    { name: 'firework', is: 'FWORK', color: '#c58cff',
      note: 'a powder. light it and it flies up and bursts.' },
    { name: 'stars', is: 'DUST', color: '#dfe9ff',
      note: 'float up, stop somewhere, and twinkle.' },
    { name: 'block', is: 'BLOCK', color: '#8a8e96',
      note: 'solid. nothing burns it, moves it or brings it down.' },
  ];

  // Not an element, but picked the same way.
  P.eraser = { name: 'erase', is: 'EMPTY', color: '#f3f0e7',
    note: 'rubs out anything, city included. reset brings it back.' };
})();
