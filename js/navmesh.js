/* navmesh.js — builds the navigation mesh from the world's static obstacles.
 *
 * Like the scheme described for StarCraft II: the mesh contains only terrain and
 * buildings, never units, and it is rebuilt from the obstacle list whenever a
 * static obstacle is added or removed.
 *
 * Each triangle also stores three "widths" (Demyen & Buro 2006): width[k] is the
 * widest disc that can pass through the triangle between the two edges that
 * meet at vertex k. A* uses them to decide which corridors a unit fits through.
 */
(function () {
  'use strict';
  const G = window.NAV.G;
  const { triangulate, ukey } = window.NAV.CDT;

  function build(world) {
    const t0 = performance.now();
    const pts = [], index = new Map();
    const vid = (x, y) => {
      const k = x + ',' + y;
      let i = index.get(k);
      if (i === undefined) { i = pts.length; pts.push({ x, y }); index.set(k, i); }
      return i;
    };
    const raw = [];
    const ring = (poly) => {
      const ids = poly.map((p) => vid(p.x, p.y));
      for (let i = 0; i < ids.length; i++) raw.push([ids[i], ids[(i + 1) % ids.length]]);
    };
    ring([{ x: 0, y: 0 }, { x: world.W, y: 0 }, { x: world.W, y: world.H }, { x: 0, y: world.H }]);
    for (const ob of world.obstacles) ring(ob.poly);

    // Split each constraint at every vertex lying on it (obstacles touching each
    // other or the map border), and drop duplicates (shared edges).
    const segs = [], seen = new Set();
    const addSeg = (a, b) => {
      if (a === b) return;
      const k = ukey(a, b);
      if (seen.has(k)) return;
      seen.add(k); segs.push([a, b]);
    };
    for (const [a, b] of raw) {
      const A = pts[a], B = pts[b];
      const on = [];
      for (let v = 0; v < pts.length; v++) {
        if (v !== a && v !== b && G.onSegInterior(pts[v], A, B)) on.push(v);
      }
      if (!on.length) { addSeg(a, b); continue; }
      const dx = B.x - A.x, dy = B.y - A.y;
      const proj = (v) => (pts[v].x - A.x) * dx + (pts[v].y - A.y) * dy;
      on.sort((u, v) => proj(u) - proj(v));
      let prev = a;
      for (const v of on) { addSeg(prev, v); prev = v; }
      addSeg(prev, b);
    }

    const cdt = triangulate(pts, segs);

    const tris = cdt.tris.map((v) => {
      const a = pts[v[0]], b = pts[v[1]], c = pts[v[2]];
      const ctr = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
      let ob = -1;
      for (let i = 0; i < world.obstacles.length; i++) {
        if (G.pointInPoly(ctr, world.obstacles[i].poly)) { ob = i; break; }
      }
      return { v, c: ctr, blocked: ob >= 0, ob, nb: [-1, -1, -1], wall: [true, true, true], w: [0, 0, 0] };
    });

    // Adjacency. Edge k of a triangle is the edge opposite vertex k.
    const emap = new Map();
    tris.forEach((t, i) => {
      for (let k = 0; k < 3; k++) emap.set(t.v[(k + 1) % 3] * 65536 + t.v[(k + 2) % 3], i);
    });
    tris.forEach((t) => {
      for (let k = 0; k < 3; k++) {
        const u = t.v[(k + 1) % 3], w = t.v[(k + 2) % 3];
        const j = emap.get(w * 65536 + u);
        if (j !== undefined) t.nb[k] = j;
        t.wall[k] = cdt.constrained.has(ukey(u, w)) || j === undefined || tris[j].blocked !== t.blocked;
      }
    });

    const mesh = {
      pts, tris, segs,
      walls: segs.map(([a, b]) => [pts[a], pts[b]]),
      constrained: cdt.constrained,
      buildMs: 0,
      walkable: tris.reduce((s, t) => s + (t.blocked ? 0 : 1), 0),
    };
    for (const t of tris) {
      if (t.blocked) continue;
      for (let k = 0; k < 3; k++) t.w[k] = triWidth(mesh, t, k);
    }
    mesh.buildMs = performance.now() - t0;
    return mesh;
  }

  // ---- Demyen's triangle width ------------------------------------------
  function triWidth(mesh, t, k) {
    const P = mesh.pts;
    const C = P[t.v[k]], A = P[t.v[(k + 1) % 3]], B = P[t.v[(k + 2) % 3]];
    let d = Math.min(G.dist(C, A), G.dist(C, B));
    if (G.dot(G.sub(C, A), G.sub(B, A)) <= 0 || G.dot(G.sub(C, B), G.sub(A, B)) <= 0) return d;
    if (t.wall[k]) return G.distLine(C, A, B);
    return searchWidth(mesh, C, t, k, d, 0);
  }
  function searchWidth(mesh, C, t, k, d, depth) {
    const P = mesh.pts;
    const U = P[t.v[(k + 1) % 3]], V = P[t.v[(k + 2) % 3]];
    if (G.dot(G.sub(C, U), G.sub(V, U)) <= 0 || G.dot(G.sub(C, V), G.sub(U, V)) <= 0) return d;
    const d2 = G.distLine(C, U, V);
    if (d2 > d) return d;
    if (t.wall[k] || depth > 48) return d2;
    const t2 = mesh.tris[t.nb[k]];
    const ui = t.v[(k + 1) % 3], vi = t.v[(k + 2) % 3];
    let j = 0;
    while (t2.v[j] === ui || t2.v[j] === vi) j++;   // vertex of t2 opposite the shared edge
    d = searchWidth(mesh, C, t2, (j + 1) % 3, d, depth + 1);
    return searchWidth(mesh, C, t2, (j + 2) % 3, d, depth + 1);
  }

  // ---- queries ------------------------------------------------------------
  function locate(mesh, p, includeBlocked) {
    const P = mesh.pts, eps = -1e-9;
    for (let i = 0; i < mesh.tris.length; i++) {
      const t = mesh.tris[i];
      if (t.blocked && !includeBlocked) continue;
      const a = P[t.v[0]], b = P[t.v[1]], c = P[t.v[2]];
      if (G.orient(a, b, p) >= eps && G.orient(b, c, p) >= eps && G.orient(c, a, p) >= eps) return i;
    }
    return -1;
  }
  function closestInTri(mesh, p, ti) {
    const P = mesh.pts, t = mesh.tris[ti];
    const a = P[t.v[0]], b = P[t.v[1]], c = P[t.v[2]];
    if (G.orient(a, b, p) >= 0 && G.orient(b, c, p) >= 0 && G.orient(c, a, p) >= 0) return { x: p.x, y: p.y };
    let best = null, bd = Infinity;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const q = G.closestOnSeg(p, u, v), d = G.dist(p, q);
      if (d < bd) { bd = d; best = q; }
    }
    // nudge slightly toward the centroid so the point is strictly inside
    return G.lerp(best, t.c, 1e-4);
  }
  function nearestWalkable(mesh, p) {
    const i = locate(mesh, p);
    if (i >= 0) return { p: { x: p.x, y: p.y }, t: i };
    let best = { p, t: -1 }, bd = Infinity;
    for (let j = 0; j < mesh.tris.length; j++) {
      if (mesh.tris[j].blocked) continue;
      const q = closestInTri(mesh, p, j), d = G.dist(p, q);
      if (d < bd) { bd = d; best = { p: q, t: j }; }
    }
    return best;
  }

  window.NAV.Mesh = { build, locate, closestInTri, nearestWalkable };
})();
