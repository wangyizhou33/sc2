/* funnel.js — string pulling through the A* corridor.
 *
 * Portals are the shared edges between consecutive corridor triangles. The
 * "simple stupid funnel algorithm" (Mononen 2010) walks them, keeping a funnel
 * (apex + left ray + right ray). When a new portal would cross one side of the
 * funnel, that side's point becomes a corner of the path and the new apex.
 *
 * Unit radius, two steps:
 *   1. every portal is shrunk by r at both ends, so the string never passes
 *      closer than r to a corridor vertex;
 *   2. each corner the string wraps around is pushed out by r from the real
 *      obstacle vertex ("expanded vertices" in the GDC 2011 talk).
 */
(function () {
  'use strict';
  const G = window.NAV.G;
  const Mesh = window.NAV.Mesh;

  function portalsOf(mesh, search) {
    const P = mesh.pts, tris = mesh.tris, out = [];
    for (let i = 0; i + 1 < search.corridor.length; i++) {
      const a = tris[search.corridor[i]], bi = search.corridor[i + 1];
      const k = a.nb.indexOf(bi);
      const ru = a.v[(k + 1) % 3], lv = a.v[(k + 2) % 3];
      out.push({ L: P[lv], R: P[ru], lv, rv: ru });
    }
    return out;
  }

  function run(mesh, search, r) {
    const P = mesh.pts;
    const start = search.start, goal = search.goal;
    const raw = portalsOf(mesh, search);
    const portals = [{ L: start, R: start, lv: -1, rv: -1 }];
    for (const p of raw) {
      const len = G.dist(p.L, p.R);
      const s = len > 0 ? Math.min(r / len, 0.5) : 0;
      portals.push({ L: G.lerp(p.L, p.R, s), R: G.lerp(p.R, p.L, s), lv: p.lv, rv: p.rv });
    }
    portals.push({ L: goal, R: goal, lv: -1, rv: -1 });

    // ---- simple stupid funnel ------------------------------------------
    const path = [{ p: start, vid: -1, side: 0 }];
    const states = [];
    let apex = start, left = portals[0].L, right = portals[0].R;
    let ai = 0, li = 0, ri = 0;
    let guard = 0;
    for (let i = 1; i < portals.length; i++) {
      if (++guard > 100000) break;
      const pl = portals[i].L, pr = portals[i].R;
      states.push({ i, apex, left, right, corners: path.length });

      // try to tighten the right side
      if (G.orient(apex, right, pr) >= 0) {
        if (G.eq(apex, right) || G.orient(apex, left, pr) < 0) {
          right = pr; ri = i;
        } else {            // right crossed left: left point becomes a corner
          if (li === portals.length - 1) break;
          path.push({ p: left, vid: portals[li].lv, side: 'L' });
          apex = left; ai = li; left = right = apex; li = ri = ai; i = ai;
          continue;
        }
      }
      // try to tighten the left side
      if (G.orient(apex, left, pl) <= 0) {
        if (G.eq(apex, left) || G.orient(apex, right, pl) > 0) {
          left = pl; li = i;
        } else {            // left crossed right: right point becomes a corner
          if (ri === portals.length - 1) break;
          path.push({ p: right, vid: portals[ri].rv, side: 'R' });
          apex = right; ai = ri; left = right = apex; li = ri = ai; i = ai;
          continue;
        }
      }
    }
    path.push({ p: goal, vid: -1, side: 0 });
    states.push({ i: portals.length - 1, apex: goal, left: goal, right: goal, corners: path.length, done: true });

    // merge consecutive corners on the same mesh vertex
    const tight = [path[0]];
    for (let j = 1; j < path.length; j++) {
      const q = path[j], last = tight[tight.length - 1];
      if (q.vid >= 0 && q.vid === last.vid) continue;
      tight.push(q);
    }

    // ---- push corners out from the real vertex by r --------------------
    const corners = [];
    const waypoints = [start];
    for (let j = 1; j < tight.length - 1; j++) {
      const c = tight[j];
      const V = P[c.vid];
      const prev = j - 1 === 0 ? start : P[tight[j - 1].vid];
      const next = j + 1 === tight.length - 1 ? goal : P[tight[j + 1].vid];
      let W = c.p;
      if (r > 0) {
        const d1 = G.norm(G.sub(V, prev)), d2 = G.norm(G.sub(next, V));
        const nf = c.side === 'L' ? G.rightN : G.leftN;   // away from the obstacle
        const nA = nf(d1), nB = nf(d2);
        let n = G.norm(G.add(nA, nB));
        if (G.len(n) < 1e-9) n = nA;
        const cosHalf = Math.max(G.dot(n, nA), 0.5);
        const cand = G.add(V, G.mul(n, r / cosHalf));
        if (Mesh.locate(mesh, cand) >= 0) W = cand;
      } else {
        W = V;
      }
      corners.push({ V, side: c.side, W, shrunk: c.p });
      waypoints.push(W);
    }
    waypoints.push(goal);

    const zigzag = [start, ...raw.map((p) => G.mid(p.L, p.R)), goal];
    let length = 0;
    for (let j = 1; j < waypoints.length; j++) length += G.dist(waypoints[j - 1], waypoints[j]);
    return { raw, portals, states, pathRaw: path.map((q) => q.p), tight: tight.map((t) => t.p), corners, waypoints, zigzag, length };
  }

  // Full pipeline: A* corridor -> funnel (with radius) -> waypoints.
  function plan(mesh, start, goal, r) {
    const t0 = performance.now();
    const search = window.NAV.AStar.findPath(mesh, start, goal, r);
    const funnel = run(mesh, search, r);
    const funnel0 = run(mesh, search, 0);
    return { search, funnel, funnel0, waypoints: funnel.waypoints, radius: r, ms: performance.now() - t0 };
  }

  window.NAV.Funnel = { run, plan, portalsOf };
  window.NAV.plan = plan;
})();
