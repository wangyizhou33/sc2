/* astar.js — A* over the triangle graph, aware of unit radius.
 *
 * A search state is "triangle t, entered through its edge k" (Demyen's TA*
 * uses the same idea): whether a unit fits through a triangle depends on which
 * edge it came in by and which edge it leaves by. Costs are measured between
 * edge midpoints, the heuristic is straight-line distance to the goal.
 *
 * Result: a corridor (a list of triangles from start to goal). It is not yet a
 * path; the funnel step turns it into one.
 */
(function () {
  'use strict';
  const G = window.NAV.G;
  const Mesh = window.NAV.Mesh;

  class Heap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(id, f) {
      const a = this.a; a.push([f, id]);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p][0] <= a[i][0]) break;
        [a[p], a[i]] = [a[i], a[p]]; i = p;
      }
    }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top[1];
    }
  }

  function edgeMid(mesh, t, k) {
    const v = mesh.tris[t].v, P = mesh.pts;
    return G.mid(P[v[(k + 1) % 3]], P[v[(k + 2) % 3]]);
  }

  function findPath(mesh, start, goal, radius) {
    const t0 = performance.now();
    const tris = mesh.tris, P = mesh.pts;
    const D = 2 * radius;
    const s = Mesh.nearestWalkable(mesh, start);
    const g = Mesh.nearestWalkable(mesh, goal);
    const res = {
      start: s.p, goal: g.p, goalOrig: { x: goal.x, y: goal.y },
      ts: s.t, tg: g.t, radius,
      corridor: [], expanded: [], reached: false, ms: 0,
      // for the visualisation: what happened at each step of the search
      startPushes: [], startRejects: [], nodePath: [],
    };
    if (s.t < 0 || g.t < 0) { res.ms = performance.now() - t0; return res; }
    if (s.t === g.t) { res.corridor = [s.t]; res.reached = true; res.ms = performance.now() - t0; return res; }

    const heap = new Heap();
    const gScore = new Map(), parent = new Map(), closed = new Set();
    const ts = s.t, tg = g.t;

    // Leave the start triangle through any open edge wide enough for the unit.
    for (let k = 0; k < 3; k++) {
      const T = tris[ts];
      if (T.wall[k]) continue;
      const a = P[T.v[(k + 1) % 3]], b = P[T.v[(k + 2) % 3]];
      const m = G.mid(a, b);
      if (G.dist(a, b) < D) { res.startRejects.push({ p: m }); continue; }
      const n = T.nb[k], kk = tris[n].nb.indexOf(ts), id = n * 3 + kk;
      const gs = G.dist(res.start, m);
      if (gs < (gScore.get(id) ?? Infinity)) {
        gScore.set(id, gs); parent.set(id, -1);
        const h0 = G.dist(m, res.goal);
        heap.push(id, gs + h0);
        res.startPushes.push({ id, p: m, g: gs, h: h0 });
      }
    }

    let found = -1, best = -1, bestH = G.dist(res.start, res.goal);
    while (heap.size) {
      const id = heap.pop();
      if (closed.has(id)) continue;
      closed.add(id);
      const t = (id / 3) | 0, k = id % 3;
      const gc = gScore.get(id);
      const m = edgeMid(mesh, t, k);
      const h = G.dist(m, res.goal);
      const step = { t, k, id, p: m, g: gc, h, f: gc + h, from: parent.get(id), pushed: [], rejected: [], goal: t === tg };
      res.expanded.push(step);
      if (h < bestH) { bestH = h; best = id; }
      if (t === tg) { found = id; break; }
      const T = tris[t];
      for (let e = 0; e < 3; e++) {
        if (e === k || T.wall[e]) continue;
        const shared = 3 - k - e;                 // vertex where entry and exit edges meet
        const m2 = edgeMid(mesh, t, e);
        if (T.w[shared] < D) { step.rejected.push({ p: m2 }); continue; }  // too narrow for this unit
        const n = T.nb[e], kk = tris[n].nb.indexOf(t), nid = n * 3 + kk;
        if (closed.has(nid)) continue;
        const g2 = gc + G.dist(m, m2);
        if (g2 < (gScore.get(nid) ?? Infinity)) {
          gScore.set(nid, g2); parent.set(nid, id);
          const h2 = G.dist(m2, res.goal);
          heap.push(nid, g2 + h2);
          step.pushed.push({ id: nid, p: m2, g: g2, h: h2 });
        }
      }
    }

    let end = found;
    if (found < 0) {
      // Goal unreachable for this radius: go as close as possible instead.
      end = best;
      if (end < 0) {
        res.corridor = [ts];
        res.goal = Mesh.closestInTri(mesh, res.goalOrig, ts);
        res.ms = performance.now() - t0;
        return res;
      }
      res.goal = Mesh.closestInTri(mesh, res.goalOrig, (end / 3) | 0);
    } else {
      res.reached = true;
    }
    const chain = [], pts = [];
    for (let id = end; id !== -1; id = parent.get(id)) {
      chain.push((id / 3) | 0);
      pts.push(edgeMid(mesh, (id / 3) | 0, id % 3));
    }
    chain.push(ts);
    res.corridor = chain.reverse();
    res.nodePath = [res.start, ...pts.reverse(), res.goal];
    res.ms = performance.now() - t0;
    return res;
  }

  window.NAV.AStar = { findPath, edgeMid };
})();
