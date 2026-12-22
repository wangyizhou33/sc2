/* pathcache.js — reuse the previous path when only the destination changes.
 *
 * The cache is the last plan's corridor (start triangle ... goal triangle).
 * When the goal moves, three cases, cheapest first:
 *
 *   hit       the new goal lies in a corridor triangle: cut the corridor there
 *             and re-run the funnel. No graph search at all.
 *   repair    search backwards from the new goal until the search touches the
 *             old corridor, then splice: old corridor up to the touching
 *             triangle + the short new piece. The search has a small node
 *             budget, so it only succeeds when the new goal is near the path.
 *   fallback  the budget ran out (or the splice is unusable): run full A*.
 *
 * The funnel always runs on the final corridor, so the path is still pulled
 * tight; a repaired corridor can be a little longer than the best one, which is
 * why engines also re-plan from scratch now and then.
 *
 * This is our reconstruction: the GDC talk summaries don't say how StarCraft II
 * caches paths. The idea is close to the path corridor in Recast/Detour.
 */
(function () {
  'use strict';
  const G = window.NAV.G, Mesh = window.NAV.Mesh;
  const BUDGET = 64;          // max nodes the repair search may expand

  // Minimal binary heap (same as astar.js).
  class Heap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(id, f) {
      const a = this.a; a.push([f, id]);
      let i = a.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
    }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last;
        for (let i = 0; ;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top[1];
    }
  }

  const edgeMid = (mesh, t, k) => window.NAV.AStar.edgeMid(mesh, t, k);

  // Search from the new goal back towards the cached corridor.
  // Returns { corridor, keep, piece, expanded } or null (budget exhausted).
  function repairSearch(mesh, cached, goal, tg, r) {
    const tris = mesh.tris, P = mesh.pts, D = 2 * r;
    const cor = cached.corridor, idx = new Map(cor.map((t, i) => [t, i]));
    // heuristic: distance to the nearest point we know is on the old path
    const targets = [cached.start, ...cached.waypoints, cached.goal];
    const hOf = (p) => { let m = Infinity; for (const q of targets) m = Math.min(m, G.dist(p, q)); return m; };

    const heap = new Heap(), gScore = new Map(), parent = new Map(), closed = new Set();
    const expanded = [];
    const T0 = tris[tg];
    for (let k = 0; k < 3; k++) {
      if (T0.wall[k]) continue;
      const a = P[T0.v[(k + 1) % 3]], b = P[T0.v[(k + 2) % 3]];
      if (G.dist(a, b) < D) continue;
      const n = T0.nb[k], kk = tris[n].nb.indexOf(tg), id = n * 3 + kk, m = G.mid(a, b);
      const g = G.dist(goal, m);
      if (g < (gScore.get(id) ?? Infinity)) { gScore.set(id, g); parent.set(id, -1); heap.push(id, g + hOf(m)); }
    }
    while (heap.size) {
      const id = heap.pop();
      if (closed.has(id)) continue;
      closed.add(id);
      if (expanded.length >= BUDGET) return { expanded, failed: true };
      const t = (id / 3) | 0, k = id % 3, T = tris[t];
      expanded.push(t);
      const i = idx.get(t);
      if (i !== undefined) {
        // Touched the old corridor. Walking forward, the unit enters t from
        // corridor[i-1] and must leave through edge k: check it fits.
        let ok = true;
        if (i > 0) {
          const ein = T.nb.indexOf(cor[i - 1]);
          ok = ein !== k && T.w[3 - ein - k] >= D;
        }
        if (ok) {
          const piece = [];
          for (let q = parent.get(id); q !== -1; q = parent.get(q)) piece.push((q / 3) | 0);
          piece.push(tg);
          const corridor = cor.slice(0, i + 1).concat(piece);
          if (new Set(corridor).size !== corridor.length) return { expanded, failed: true };
          return { corridor, keep: i + 1, piece, expanded };
        }
      }
      const gc = gScore.get(id), m = edgeMid(mesh, t, k);
      for (let e = 0; e < 3; e++) {
        if (e === k || T.wall[e]) continue;
        if (T.w[3 - k - e] < D) continue;
        const n = T.nb[e], kk = tris[n].nb.indexOf(t), nid = n * 3 + kk;
        if (closed.has(nid)) continue;
        const m2 = edgeMid(mesh, t, e), g2 = gc + G.dist(m, m2);
        if (g2 < (gScore.get(nid) ?? Infinity)) { gScore.set(nid, g2); parent.set(nid, id); heap.push(nid, g2 + hOf(m2)); }
      }
    }
    return { expanded, failed: true };
  }

  // Plan from the cached plan to a new goal. `cached` is a plan made by
  // NAV.plan or by this function, for the same start and radius.
  function replan(mesh, cached, goalIn, r) {
    const t0 = performance.now();
    const Funnel = window.NAV.Funnel;
    const old = cached.search, oldCor = old.corridor;
    const g = Mesh.nearestWalkable(mesh, goalIn);
    const info = { mode: 'full', oldCorridor: oldCor.slice(), oldWaypoints: cached.waypoints.slice(), keep: 0, piece: [], searched: [], expansions: 0 };
    let corridor = null;

    if (g.t >= 0 && old.reached) {
      const i = oldCor.indexOf(g.t);
      if (i >= 0) {
        info.mode = 'hit'; info.keep = i + 1; corridor = oldCor.slice(0, i + 1);
      } else {
        const rs = repairSearch(mesh, { corridor: oldCor, start: old.start, goal: old.goal, waypoints: cached.waypoints }, g.p, g.t, r);
        info.searched = rs.expanded; info.expansions = rs.expanded.length;
        if (!rs.failed) { info.mode = 'repair'; info.keep = rs.keep; info.piece = rs.piece; corridor = rs.corridor; }
        else info.mode = 'fallback';
      }
    } else info.mode = 'fallback';

    let search;
    if (corridor) {
      search = { start: old.start, goal: g.p, goalOrig: { x: goalIn.x, y: goalIn.y }, ts: old.ts, tg: g.t, radius: r,
        corridor, expanded: [], reached: true, startPushes: [], startRejects: [], nodePath: [] };
    } else {
      search = window.NAV.AStar.findPath(mesh, old.start, goalIn, r);
      info.expansions += search.expanded.length;   // the failed repair attempt still cost something
    }
    const funnel = Funnel.run(mesh, search, r), funnel0 = Funnel.run(mesh, search, 0);
    info.ms = performance.now() - t0;
    // For the comparison readout only: what a fresh full search would cost.
    const tf = performance.now();
    const full = window.NAV.AStar.findPath(mesh, old.start, goalIn, r);
    const fullLen = Funnel.run(mesh, full, r).length;
    info.full = { expansions: full.expanded.length, length: fullLen, ms: performance.now() - tf };
    return { search, funnel, funnel0, waypoints: funnel.waypoints, radius: r, ms: info.ms, cache: info };
  }

  window.NAV.PathCache = { replan, BUDGET };
})();
