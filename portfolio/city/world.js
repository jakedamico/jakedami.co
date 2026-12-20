// The world: the grid and everything that lives on it, stepped in order.
//
// Each tick: the cells move and react (a bomb going off happens here), the
// shock waves spread, what holds what up is worked out again if anything
// built has changed (at once after a blast, every few ticks otherwise),
// the falling pieces move, and the people move.
(function () {
  'use strict';
  const P = window.Powder;

  P.World = function (W, H, seed) {
    const sim = P.Sim(W, H, seed);
    const world = { sim, W, H, shake: 0 };
    world.chunks = P.Chunks(world);
    world.people = P.People(world);
    world.struct = P.Struct(world);
    world.blast = P.Blast(world);
    sim.hooks.explode = (x, y, r, power) => world.blast.explode(x, y, r, power);
    world.kick = (amount) => { world.shake = Math.min(12, world.shake + amount * 0.45); };

    let since = 0;
    world.step = function () {
      sim.step();
      world.blast.step();
      since++;
      if (sim.changed.any && (world.struct.now || since >= 4)) {
        world.struct.analyze();
        world.struct.now = false;
        since = 0;
      }
      world.chunks.step();
      world.people.step();
    };

    world.render = function (out, sky) {
      sim.render(out, sky);
      world.chunks.render(out);
      sim.renderParticles(out);
      world.people.render(out);
      world.blast.overlay(out);
    };

    world.clear = function () {
      sim.clear();
      world.chunks.clear();
      world.people.clear();
      world.blast.clear();
      world.shake = 0;
    };

    return world;
  };
})();
