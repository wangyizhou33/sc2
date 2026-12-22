/* world.js — static obstacles, terrain levels and example maps.
 * World units are grid cells; obstacle vertices are always whole numbers.
 *
 * Obstacle kinds:
 *   building, blocker   — placed / drawn by the user
 *   cliff               — the impassable band around a plateau (open at ramps)
 *   mineral, geyser     — resource fields
 *   hall                — a player's main town hall
 *   rocks, doodad, tower — other static blockers
 */
(function () {
  'use strict';
  const G = window.NAV.G;

  let nextId = 1;

  function normalize(poly) {
    const p = poly.map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) }));
    return G.polyArea(p) < 0 ? p.reverse() : p;
  }
  function rect(kind, x, y, w, h, extra) {
    return Object.assign({
      id: nextId++, kind, x, y, w, h, size: w,
      poly: normalize([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]),
    }, extra || {});
  }
  function building(x, y, size) { return rect('building', x, y, size, size); }
  function blocker(points, kind) {
    return { id: nextId++, kind: kind || 'blocker', poly: normalize(points) };
  }

  // Can this obstacle be added to the world? Returns an i18n error key or null.
  function validate(world, ob) {
    for (const p of ob.poly) {
      if (p.x < 0 || p.y < 0 || p.x > world.W || p.y > world.H) return 'err.outside';
    }
    if (!G.isSimple(ob.poly)) return 'err.selfcross';
    for (const o of world.obstacles) {
      if (G.polysOverlap(ob.poly, o.poly)) return 'err.overlap';
    }
    return null;
  }

  function obstacleAt(world, p) {
    for (let i = world.obstacles.length - 1; i >= 0; i--) {
      if (G.pointInPoly(p, world.obstacles[i].poly)) return world.obstacles[i];
    }
    return null;
  }

  // ---- plateaus: cliff bands with ramp openings ----------------------------
  // `poly` is the plateau top (integer points; edges horizontal, vertical or
  // 45°). Each ramp is { edge: i, a, b }: two grid points on edge i (from
  // vertex i to i+1), a nearer vertex i. The cliff is a band one step wide
  // just outside the plateau, split into pieces at the ramps.
  function plateau(poly, ramps, level) {
    const n = poly.length;
    const o = Math.sign(G.polyArea(poly));
    const sgn = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
    const normal = (a, b) => {
      const dx = sgn(b.x - a.x), dy = sgn(b.y - a.y);
      return o > 0 ? { x: dy, y: -dx } : { x: -dy, y: dx };
    };
    const edgeN = [];
    for (let i = 0; i < n; i++) edgeN.push(normal(poly[i], poly[(i + 1) % n]));
    // inner ring with ramp points inserted, each with its outward offset
    const ring = [];
    for (let i = 0; i < n; i++) {
      const np = edgeN[(i + n - 1) % n], nn = edgeN[i];
      ring.push({ p: poly[i], off: { x: sgn(np.x + nn.x), y: sgn(np.y + nn.y) } });
      for (const r of ramps.filter((q) => q.edge === i)) {
        ring.push({ p: r.a, off: nn, rampStart: true });
        ring.push({ p: r.b, off: nn, rampEnd: true });
      }
    }
    const pieces = [];
    const starts = ring.map((q, i) => (q.rampEnd ? i : -1)).filter((i) => i >= 0);
    for (const s of starts) {
      const inner = [];
      let i = s;
      for (;;) {
        inner.push(ring[i]);
        if (ring[i].rampStart && i !== s) break;
        i = (i + 1) % ring.length;
        if (i === s) break;
      }
      const outer = inner.map((q) => ({ x: q.p.x + q.off.x, y: q.p.y + q.off.y })).reverse();
      pieces.push(blocker([...inner.map((q) => q.p), ...outer], 'cliff'));
    }
    const rampPolys = ramps.map((r) => {
      const nn = edgeN[r.edge];
      return [r.a, r.b, { x: r.b.x + nn.x * 3, y: r.b.y + nn.y * 3 }, { x: r.a.x + nn.x * 3, y: r.a.y + nn.y * 3 }];
    });
    return { pieces, level: { poly, level }, rampPolys };
  }

  // ---- maps ----------------------------------------------------------------
  const P = (x, y) => ({ x, y });

  function chokeMap() {
    return {
      W: 64, H: 40,
      obstacles: [
        blocker([P(0, 17), P(25, 17), P(28, 19), P(28, 21), P(25, 23), P(0, 23)]),
        blocker([P(37, 17), P(64, 17), P(64, 23), P(37, 23), P(34, 21), P(34, 19)]),
        building(28, 19, 3), building(32, 19, 2),
        building(8, 5, 5), building(17, 7, 3), building(46, 6, 3), building(51, 9, 2),
        blocker([P(40, 28), P(46, 27), P(49, 31), P(45, 35), P(39, 33)]),
        building(14, 29, 3), building(20, 32, 2), building(56, 30, 5),
      ],
    };
  }

  // An original four-player map laid out like a ladder map: high-ground mains
  // with one ramp, naturals and thirds on low ground, mid-level watchtower and
  // centre plateaus. One quadrant is authored and mirrored four ways.
  function meleeMap() {
    const W = 112, H = 72;
    const world = { W, H, obstacles: [], levels: [], ramps: [], starts: [], expansions: [], halls: [] };
    const mirrors = [
      { fx: (x) => x, fy: (y) => y },
      { fx: (x) => W - x, fy: (y) => y },
      { fx: (x) => x, fy: (y) => H - y },
      { fx: (x) => W - x, fy: (y) => H - y },
    ];
    const add = (ob) => world.obstacles.push(ob);
    const addPlateau = (pl) => {
      pl.pieces.forEach(add);
      world.levels.push(pl.level);
      world.ramps.push(...pl.rampPolys);
    };

    mirrors.forEach((m, qi) => {
      const mp = (x, y) => ({ x: m.fx(x), y: m.fy(y) });
      const mrect = (kind, x, y, w, h, extra) => {
        const xs = [m.fx(x), m.fx(x + w)], ys = [m.fy(y), m.fy(y + h)];
        return rect(kind, Math.min(...xs), Math.min(...ys), w, h, extra);
      };
      const mpoly = (pts, kind) => blocker(pts.map(([x, y]) => mp(x, y)), kind);

      // main base plateau (high ground), ramp on its bottom edge
      const main = [[6, 3], [24, 3], [27, 6], [27, 18], [24, 21], [6, 21], [3, 18], [3, 6]].map(([x, y]) => mp(x, y));
      addPlateau(plateau(main, [{ edge: 4, a: mp(21, 21), b: mp(18, 21) }], 2));
      const hall = mrect('hall', 11, 9, 5, 5, { player: qi });
      add(hall);
      world.halls.push(hall);
      world.starts.push({ x: hall.x + 2.5, y: hall.y + 2.5, player: qi });
      for (const [x, y] of [[5, 13], [5, 11], [6, 9], [7, 7], [9, 5], [11, 4], [13, 5], [15, 4]]) add(mrect('mineral', x, y, 2, 1));
      add(mrect('geyser', 18, 4, 3, 3)); add(mrect('geyser', 4, 15, 3, 3));

      // natural (low ground)
      world.expansions.push({ x: Math.min(m.fx(8), m.fx(13)), y: Math.min(m.fy(26), m.fy(31)), size: 5 });
      for (const [x, y] of [[3, 24], [3, 26], [3, 28], [4, 30], [5, 32], [7, 33], [9, 34]]) add(mrect('mineral', x, y, 2, 1));
      add(mrect('geyser', 15, 32, 3, 3));
      add(mpoly([[22, 27], [27, 25], [30, 29], [27, 34], [22, 33]], 'doodad'));

      // third (low ground)
      world.expansions.push({ x: Math.min(m.fx(40), m.fx(45)), y: Math.min(m.fy(6), m.fy(11)), size: 5 });
      for (const [x, y] of [[34, 5], [36, 3], [38, 2], [40, 2], [42, 2], [44, 3]]) add(mrect('mineral', x, y, 2, 1));
      add(mrect('geyser', 48, 7, 3, 3));
      add(mpoly([[29, 12], [31, 11], [33, 12], [33, 14], [31, 15], [29, 14]], 'rocks'));

      // watchtower plateau (mid ground), ramps left and right
      const wt = [[36, 17], [46, 17], [48, 19], [48, 25], [46, 27], [36, 27], [34, 25], [34, 19]].map(([x, y]) => mp(x, y));
      addPlateau(plateau(wt, [{ edge: 6, a: mp(34, 24), b: mp(34, 21) }, { edge: 2, a: mp(48, 20), b: mp(48, 23) }], 1));
      add(mrect('tower', 40, 21, 2, 2));
    });

    // shared features (already symmetric)
    const center = [P(52, 29), P(60, 29), P(64, 33), P(64, 39), P(60, 43), P(52, 43), P(48, 39), P(48, 33)];
    addPlateau(plateau(center, [
      { edge: 1, a: P(61, 30), b: P(63, 32) }, { edge: 3, a: P(63, 40), b: P(61, 42) },
      { edge: 5, a: P(51, 42), b: P(49, 40) }, { edge: 7, a: P(49, 32), b: P(51, 30) },
    ], 1));
    for (const fy of [(y) => y, (y) => H - y]) {
      add(blocker([P(53, fy(0)), P(59, fy(0)), P(60, fy(4)), P(56, fy(7)), P(52, fy(4))], 'doodad'));
    }
    for (const fx of [(x) => x, (x) => W - x]) {
      add(blocker([P(fx(0), 34), P(fx(3), 33), P(fx(5), 36), P(fx(3), 39), P(fx(0), 38)], 'doodad'));
    }
    return world;
  }

  function simple(W, H, obstacles) { return () => ({ W, H, obstacles: obstacles() }); }

  const scenarios = {
    melee: { key: 'map.melee', build: meleeMap },
    choke: { key: 'map.choke', build: chokeMap },
    open: {
      key: 'map.open',
      build: simple(64, 40, () => [
        building(12, 8, 3), building(40, 10, 5), building(30, 25, 2), building(50, 28, 3),
        blocker([P(20, 22), P(26, 20), P(29, 25), P(24, 30), P(19, 28)]),
        blocker([P(44, 18), P(48, 17), P(50, 21)]),
      ]),
    },
    maze: {
      key: 'map.maze',
      build: simple(64, 40, () => [
        blocker([P(10, 0), P(12, 0), P(12, 30), P(10, 30)]),
        blocker([P(22, 10), P(24, 10), P(24, 40), P(22, 40)]),
        blocker([P(34, 0), P(36, 0), P(36, 30), P(34, 30)]),
        blocker([P(46, 10), P(48, 10), P(48, 40), P(46, 40)]),
        building(12, 14, 2), building(16, 24, 3), building(26, 6, 2), building(38, 20, 3),
        building(52, 6, 5), building(56, 26, 2),
      ]),
    },
    empty: { key: 'map.empty', build: simple(64, 40, () => []) },
  };

  function create(scenario) {
    const w = scenarios[scenario || 'melee'].build();
    w.levels = w.levels || []; w.ramps = w.ramps || []; w.starts = w.starts || [];
    w.expansions = w.expansions || []; w.halls = w.halls || [];
    w.version = (w.version || 0) + 1;
    return w;
  }

  window.NAV.World = { create, building, blocker, rect, validate, obstacleAt, scenarios, normalize, plateau };
})();
