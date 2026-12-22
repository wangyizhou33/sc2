/* cdt.js — Constrained Delaunay Triangulation.
 *
 * 1. Bowyer–Watson: insert points one by one into a big "super triangle";
 *    each insertion removes every triangle whose circumcircle contains the new
 *    point and re-fans the hole from that point.
 * 2. Constraint recovery (Sloan 1993): for each obstacle edge that is missing,
 *    flip the edges that cross it until it appears.
 * 3. Lawson flips: restore the Delaunay property everywhere except across
 *    constrained edges.
 *
 * Input points must be unique and on the integer grid; constraint segments must
 * not cross each other or pass through another vertex (navmesh.js splits them).
 */
(function () {
  'use strict';
  const G = window.NAV.G;
  const BIG = 65536;                       // vertex ids must stay below this
  const dkey = (a, b) => a * BIG + b;      // directed edge
  const ukey = (a, b) => (a < b ? a * BIG + b : b * BIG + a); // undirected edge

  function triangulate(points, segments) {
    const P = points.slice();
    const n = P.length;
    if (n + 3 >= BIG) throw new Error('too many vertices');

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of P) {
      if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
    }
    const M = Math.max(maxX - minX, maxY - minY, 1);
    P.push({ x: minX - 3 * M, y: minY - M },
           { x: maxX + 3 * M, y: minY - M },
           { x: Math.round((minX + maxX) / 2), y: maxY + 3 * M });

    const T = [];          // triangles [a,b,c] with orient > 0, or null when deleted
    const E = new Map();   // directed edge -> triangle index
    const C = new Set();   // constrained undirected edges

    const addTri = (a, b, c) => {
      const i = T.length;
      T.push([a, b, c]);
      E.set(dkey(a, b), i); E.set(dkey(b, c), i); E.set(dkey(c, a), i);
      return i;
    };
    const delTri = (i) => {
      const t = T[i];
      E.delete(dkey(t[0], t[1])); E.delete(dkey(t[1], t[2])); E.delete(dkey(t[2], t[0]));
      T[i] = null;
    };
    const third = (t, u, v) => (t[0] !== u && t[0] !== v ? t[0] : t[1] !== u && t[1] !== v ? t[1] : t[2]);
    const flip = (u, v) => {
      const t1 = E.get(dkey(u, v)), t2 = E.get(dkey(v, u));
      const c = third(T[t1], u, v), d = third(T[t2], u, v);
      delTri(t1); delTri(t2);
      addTri(u, d, c); addTri(d, v, c);
      return [c, d];
    };

    // --- 1. Bowyer–Watson ------------------------------------------------
    addTri(n, n + 1, n + 2);
    for (let i = 0; i < n; i++) {
      const p = P[i];
      const bad = [], badSet = new Set();
      for (let t = 0; t < T.length; t++) {
        const tr = T[t];
        if (tr && G.incircle(P[tr[0]], P[tr[1]], P[tr[2]], p) > 0) { bad.push(t); badSet.add(t); }
      }
      const boundary = [];
      for (const t of bad) {
        const tr = T[t];
        for (let k = 0; k < 3; k++) {
          const u = tr[k], v = tr[(k + 1) % 3];
          const o = E.get(dkey(v, u));
          if (o === undefined || !badSet.has(o)) boundary.push(u, v);
        }
      }
      for (const t of bad) delTri(t);
      for (let k = 0; k < boundary.length; k += 2) addTri(boundary[k], boundary[k + 1], i);
    }

    // --- 2. Constraint recovery by edge flips -----------------------------
    for (const [a, b] of segments) {
      if (E.has(dkey(a, b)) || E.has(dkey(b, a))) { C.add(ukey(a, b)); continue; }
      const A = P[a], B = P[b];
      const crossing = [];
      for (const tr of T) {
        if (!tr) continue;
        for (let k = 0; k < 3; k++) {
          const u = tr[k], v = tr[(k + 1) % 3];
          if (u < v && G.segCross(P[u], P[v], A, B)) crossing.push([u, v]);
        }
      }
      let guard = 0;
      while (crossing.length) {
        if (++guard > 100000) throw new Error('constraint recovery did not converge');
        const [u, v] = crossing.shift();
        const t1 = E.get(dkey(u, v)), t2 = E.get(dkey(v, u));
        if (t1 === undefined || t2 === undefined) continue;
        const c = third(T[t1], u, v), d = third(T[t2], u, v);
        if (G.segCross(P[u], P[v], P[c], P[d])) {      // quad is strictly convex
          flip(u, v);
          if (G.segCross(P[c], P[d], A, B)) crossing.push([c, d]);
        } else {
          crossing.push([u, v]);
        }
      }
      if (!(E.has(dkey(a, b)) || E.has(dkey(b, a)))) throw new Error('constraint edge missing');
      C.add(ukey(a, b));
    }

    // --- 3. Lawson flips (constrained Delaunay) ---------------------------
    let changed = true, rounds = 0;
    while (changed) {
      if (++rounds > 10000) throw new Error('Delaunay restoration did not converge');
      changed = false;
      for (let t = 0; t < T.length; t++) {
        const tr = T[t];
        if (!tr) continue;
        for (let k = 0; k < 3; k++) {
          const u = tr[k], v = tr[(k + 1) % 3];
          if (u > v || C.has(ukey(u, v))) continue;
          const o = E.get(dkey(v, u));
          if (o === undefined) continue;
          const c = tr[(k + 2) % 3], d = third(T[o], u, v);
          if (G.incircle(P[u], P[v], P[c], P[d]) > 0) { flip(u, v); changed = true; break; }
        }
      }
    }

    const tris = [];
    for (const tr of T) if (tr && tr[0] < n && tr[1] < n && tr[2] < n) tris.push(tr);
    return { tris, constrained: C, ukey };
  }

  window.NAV.CDT = { triangulate, ukey };
})();
