/* geom.js — 2D predicates and helpers.
 *
 * Every navmesh vertex sits on the integer grid, so orient() and incircle()
 * below are computed exactly in double precision (all intermediate values stay
 * far below 2^53). That makes the triangulation robust without any special
 * arithmetic library.
 */
(function () {
  'use strict';
  const G = {};

  // > 0 if c is to the left of a->b (counter-clockwise in a y-up frame).
  G.orient = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

  // > 0 if d lies strictly inside the circumcircle of triangle abc (abc with orient > 0).
  G.incircle = function (a, b, c, d) {
    const adx = a.x - d.x, ady = a.y - d.y;
    const bdx = b.x - d.x, bdy = b.y - d.y;
    const cdx = c.x - d.x, cdy = c.y - d.y;
    const ad = adx * adx + ady * ady;
    const bd = bdx * bdx + bdy * bdy;
    const cd = cdx * cdx + cdy * cdy;
    return adx * (bdy * cd - bd * cdy) - ady * (bdx * cd - bd * cdx) + ad * (bdx * cdy - bdy * cdx);
  };

  // Segments ab and cd cross at a single interior point of both.
  G.segCross = function (a, b, c, d) {
    const o1 = G.orient(a, b, c), o2 = G.orient(a, b, d);
    const o3 = G.orient(c, d, a), o4 = G.orient(c, d, b);
    return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
           ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
  };

  G.eq = (a, b) => a.x === b.x && a.y === b.y;

  // p lies on segment ab, excluding the endpoints.
  G.onSegInterior = function (p, a, b) {
    if (G.orient(a, b, p) !== 0) return false;
    if (G.eq(p, a) || G.eq(p, b)) return false;
    return Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) &&
           Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
  };

  G.dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  G.lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  G.mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  G.sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
  G.add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
  G.mul = (a, s) => ({ x: a.x * s, y: a.y * s });
  G.dot = (a, b) => a.x * b.x + a.y * b.y;
  G.len = (a) => Math.hypot(a.x, a.y);
  G.norm = function (a) { const l = Math.hypot(a.x, a.y); return l > 1e-12 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 }; };
  G.leftN = (d) => ({ x: -d.y, y: d.x });
  G.rightN = (d) => ({ x: d.y, y: -d.x });

  G.closestOnSeg = function (p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    let t = L > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return { x: a.x + dx * t, y: a.y + dy * t };
  };
  G.distSeg = (p, a, b) => G.dist(p, G.closestOnSeg(p, a, b));
  G.distLine = (p, a, b) => Math.abs(G.orient(a, b, p)) / G.dist(a, b);

  G.pointInPoly = function (p, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > p.y) !== (b.y > p.y) &&
          p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
  G.onPolyBoundary = function (p, poly, eps) {
    eps = eps || 1e-9;
    for (let i = 0; i < poly.length; i++) {
      if (G.distSeg(p, poly[i], poly[(i + 1) % poly.length]) <= eps) return true;
    }
    return false;
  };
  G.strictlyInside = (p, poly) => !G.onPolyBoundary(p, poly) && G.pointInPoly(p, poly);

  // Signed area, > 0 when the vertex order has orient > 0.
  G.polyArea = function (poly) {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      s += a.x * b.y - b.x * a.y;
    }
    return s / 2;
  };

  // Simple polygon: no repeated points, no touching/crossing non-adjacent edges,
  // no adjacent edges folding back onto each other.
  G.isSimple = function (poly) {
    const n = poly.length;
    if (n < 3) return false;
    for (let i = 0; i < n; i++) if (G.eq(poly[i], poly[(i + 1) % n])) return false;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      for (let j = i + 1; j < n; j++) {
        const c = poly[j], d = poly[(j + 1) % n];
        if (j === i + 1) {
          if (G.onSegInterior(a, c, d) || G.onSegInterior(d, a, b)) return false;
          continue;
        }
        if (i === 0 && j === n - 1) {
          if (G.onSegInterior(b, c, d) || G.onSegInterior(c, a, b)) return false;
          continue;
        }
        if (G.segCross(a, b, c, d) ||
            G.onSegInterior(a, c, d) || G.onSegInterior(b, c, d) ||
            G.onSegInterior(c, a, b) || G.onSegInterior(d, a, b) ||
            G.eq(a, c) || G.eq(a, d) || G.eq(b, c) || G.eq(b, d)) return false;
      }
    }
    return G.polyArea(poly) !== 0;
  };

  // A point strictly inside a simple polygon (centroid of a convex corner's ear).
  G.interiorPoint = function (poly) {
    const n = poly.length;
    const sgn = Math.sign(G.polyArea(poly));
    for (let i = 0; i < n; i++) {
      const a = poly[(i + n - 1) % n], b = poly[i], c = poly[(i + 1) % n];
      if (Math.sign(G.orient(a, b, c)) !== sgn) continue;
      for (const t of [1 / 3, 0.1, 0.02]) {
        const m = G.mid(a, c);
        const p = G.lerp(b, m, t * 1.5);
        if (G.strictlyInside(p, poly)) return p;
      }
    }
    return poly[0];
  };

  // Do the interiors of two simple polygons overlap? Touching edges is allowed.
  G.polysOverlap = function (P, Q) {
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      for (let j = 0; j < Q.length; j++) {
        if (G.segCross(a, b, Q[j], Q[(j + 1) % Q.length])) return true;
      }
    }
    const test = (A, B) => {
      for (let i = 0; i < A.length; i++) {
        if (G.strictlyInside(A[i], B)) return true;
        if (G.strictlyInside(G.mid(A[i], A[(i + 1) % A.length]), B)) return true;
      }
      return G.strictlyInside(G.interiorPoint(A), B);
    };
    return test(P, Q) || test(Q, P);
  };

  window.NAV = window.NAV || {};
  window.NAV.G = G;
})();
