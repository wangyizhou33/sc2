/* render.js — draws every layer of the sandbox onto one canvas. */
(function () {
  'use strict';
  const G = window.NAV.G;
  const T = (k, p) => window.NAV.t(k, p);

  const C = {
    bg: '#0b0f14', walk: '#141b24', grid: 'rgba(255,255,255,0.04)',
    blocker: '#2c3542', building: '#3a4a60', obEdge: '#7d8b9d',
    cdt: 'rgba(120,175,255,0.50)', cdtBlocked: 'rgba(120,175,255,0.16)',
    constrained: '#ffb454', vertex: '#d6e6ff',
    clearance: 'rgba(255,90,90,0.28)', narrow: '#ff5a5a',
    corridor: 'rgba(255,214,102,0.20)', corridorEdge: 'rgba(255,214,102,0.85)',
    path: '#45ff5c', tight: 'rgba(255,255,255,0.85)', zigzag: 'rgba(255,255,255,0.4)',
    portalL: '#45ff5c', portalR: '#ff6b8b', portal: 'rgba(255,255,255,0.28)',
    select: '#45ff5c', follow: '#6cb6ff', sep: '#ffa657', avoid: '#d2a8ff',
    horizon: 'rgba(210,168,255,0.45)', push: '#ffa657', circum: 'rgba(255,255,255,0.55)',
  };

  function draw(app) {
    const { ctx, dpr } = app.view;
    const k = app.view.s * app.view.zoom;
    const L = app.layers, mesh = app.mesh, world = app.world;
    const px = (n) => n / k;  // screen pixels -> world units
    ctx.setTransform(dpr * k, 0, 0, dpr * k, -app.view.ox * dpr * k, -app.view.oy * dpr * k);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    // ---- background / painted terrain ---------------------------------
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, world.W, world.H);
    if (L.has('terrain')) {
      ctx.drawImage(terrainImage(app), 0, 0, world.W, world.H);
    }

    const plan = app.debugPlan();

    // ---- inflated clearance --------------------------------------------
    if (L.has('clearance')) drawClearance(app, ctx, px);

    // ---- A* search -----------------------------------------------------
    if (L.has('search') && plan) drawSearch(app, ctx, px, plan);

    // ---- path cache (old corridor, reused part, repair search) ---------
    if (L.has('cache') && plan && plan.cache) drawCache(app, ctx, px, plan);

    // ---- obstacles -----------------------------------------------------
    if (L.has('terrain')) drawObstacles(app, ctx, px);

    // ---- CDT -----------------------------------------------------------
    if (L.has('cdt')) drawCDT(app, ctx, px);

    // ---- search graph + funnel + paths -----------------------------------
    if (L.has('search') && plan) drawSearchGraph(app, ctx, px, plan);
    if (L.has('funnel') && plan) drawFunnel(app, ctx, px, plan);
    if (L.has('path')) drawPaths(app, ctx, px, plan);

    // ---- units -----------------------------------------------------------
    if (L.has('units')) drawUnits(app, ctx, px);
    if (L.has('steering')) drawSteering(app, ctx, px);

    drawOverlays(app, ctx, px);
    if (L.has('search') && plan) drawSearchLegend(app, ctx, plan);
    else if (L.has('cache') && plan && plan.cache) drawCacheLegend(app, ctx, plan);
  }

  // ---- screen-space text helpers ------------------------------------------
  function toScreen(app, p) {
    const k = app.view.s * app.view.zoom;
    return { x: (p.x - app.view.ox) * k, y: (p.y - app.view.oy) * k };
  }
  function label(app, ctx, p, text, color, dx, dy) {
    const q = toScreen(app, p), dpr = app.view.dpr;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = '600 12px ui-sans-serif, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    const w = ctx.measureText(text).width + 12, h = 20;
    let x = q.x + (dx || 12), y = q.y + (dy || -26);
    const cw = app.view.canvas.clientWidth, ch = app.view.canvas.clientHeight;
    x = Math.max(4, Math.min(cw - w - 4, x)); y = Math.max(4, Math.min(ch - h - 4, y));
    ctx.fillStyle = 'rgba(3,12,22,0.92)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.fill();
    ctx.strokeStyle = color || 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 6, y + h / 2 + 0.5);
    ctx.restore();
  }

  function polyPath(ctx, poly) {
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
    ctx.closePath();
  }
  function triPath(ctx, mesh, t) {
    const P = mesh.pts, v = mesh.tris[t].v;
    ctx.beginPath();
    ctx.moveTo(P[v[0]].x, P[v[0]].y); ctx.lineTo(P[v[1]].x, P[v[1]].y); ctx.lineTo(P[v[2]].x, P[v[2]].y);
    ctx.closePath();
  }
  function dot(ctx, p, r, color) {
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  }
  function polyline(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  }
  function arrow(ctx, px, from, vec, color, scale) {
    const to = { x: from.x + vec.x * scale, y: from.y + vec.y * scale };
    const len = G.dist(from, to);
    if (len < 0.05) return;
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = px(2);
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    const d = G.norm(G.sub(to, from)), h = Math.min(0.25, len * 0.4);
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - d.x * h - d.y * h * 0.6, to.y - d.y * h + d.x * h * 0.6);
    ctx.lineTo(to.x - d.x * h + d.y * h * 0.6, to.y - d.y * h - d.x * h * 0.6);
    ctx.closePath(); ctx.fill();
  }

  // Obstacles grown by radius r (Minkowski sum with a disc), plus every
  // triangle traversal that is too narrow for that radius.
  function drawClearance(app, ctx, px) {
    const r = app.clearanceRadius(), mesh = app.mesh;
    ctx.save();
    ctx.strokeStyle = C.clearance; ctx.fillStyle = C.clearance;
    ctx.lineWidth = 2 * r; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const [a, b] of mesh.walls) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    ctx.stroke();
    ctx.restore();
    // blocked traversals: a red bar from entry edge to exit edge
    const P = mesh.pts;
    ctx.strokeStyle = C.narrow; ctx.lineWidth = px(2);
    ctx.setLineDash([px(4), px(3)]);
    ctx.beginPath();
    for (const t of mesh.tris) {
      if (t.blocked) continue;
      for (let k = 0; k < 3; k++) {
        const e1 = (k + 1) % 3, e2 = (k + 2) % 3;
        if (t.wall[e1] || t.wall[e2] || t.w[k] >= 2 * r) continue;
        const m1 = G.mid(P[t.v[(e1 + 1) % 3]], P[t.v[(e1 + 2) % 3]]);
        const m2 = G.mid(P[t.v[(e2 + 1) % 3]], P[t.v[(e2 + 2) % 3]]);
        const c = P[t.v[k]];
        const a = G.lerp(c, m1, 0.5), b = G.lerp(c, m2, 0.5);
        ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(G.lerp(c, t.c, 0.6).x, G.lerp(c, t.c, 0.6).y, b.x, b.y);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawCDT(app, ctx, px) {
    const mesh = app.mesh, P = mesh.pts;
    const walk = new Path2D(), blk = new Path2D(), con = new Path2D();
    for (const t of mesh.tris) {
      for (let k = 0; k < 3; k++) {
        const a = t.v[(k + 1) % 3], b = t.v[(k + 2) % 3];
        const isCon = mesh.constrained.has(window.NAV.CDT.ukey(a, b));
        if (isCon) { con.moveTo(P[a].x, P[a].y); con.lineTo(P[b].x, P[b].y); continue; }
        if (a > b && t.nb[k] >= 0) continue;   // draw shared edges once
        const target = t.blocked && (t.nb[k] < 0 || mesh.tris[t.nb[k]].blocked) ? blk : walk;
        target.moveTo(P[a].x, P[a].y); target.lineTo(P[b].x, P[b].y);
      }
    }
    ctx.lineWidth = px(1); ctx.strokeStyle = C.cdtBlocked; ctx.stroke(blk);
    ctx.lineWidth = px(1.2); ctx.strokeStyle = app.layers.has('search') ? 'rgba(120,175,255,0.22)' : C.cdt; ctx.stroke(walk);
    ctx.lineWidth = px(2.4); ctx.strokeStyle = C.constrained; ctx.stroke(con);
    for (const p of P) dot(ctx, p, px(2.6), C.vertex);

    // hovered triangle: show its circumcircle (empty of other vertices = Delaunay)
    const h = app.hoverTri;
    if (h >= 0 && h < mesh.tris.length) {
      const v = mesh.tris[h].v, a = P[v[0]], b = P[v[1]], c = P[v[2]];
      const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
      const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
      const ux = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
      const uy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
      const R = Math.hypot(a.x - ux, a.y - uy);
      triPath(ctx, mesh, h);
      ctx.fillStyle = 'rgba(120,175,255,0.25)'; ctx.fill();
      ctx.strokeStyle = C.circum; ctx.lineWidth = px(1.2); ctx.setLineDash([px(5), px(4)]);
      ctx.beginPath(); ctx.arc(ux, uy, R, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // State of the search after `n` expansions: closed nodes, frontier, tree.
  function searchState(plan, n) {
    const S = plan.search, ex = S.expanded;
    const pos = new Map(), parent = new Map(), closed = new Set();
    for (const q of S.startPushes) { pos.set(q.id, q.p); parent.set(q.id, -1); }
    const tree = S.startPushes.map((q) => [S.start, q.p]);
    const rejected = S.startRejects.map((q) => q.p);
    for (let i = 0; i < n; i++) {
      const st = ex[i];
      closed.add(st.id);
      for (const q of st.pushed) { pos.set(q.id, q.p); parent.set(q.id, st.id); tree.push([st.p, q.p]); }
      for (const q of st.rejected) rejected.push(q.p);
    }
    const frontier = [];
    for (const [id, p] of pos) if (!closed.has(id)) frontier.push(p);
    return { pos, parent, closed, tree, rejected, frontier };
  }

  // Under the obstacles: triangles already searched, the current one, the corridor.
  function drawSearch(app, ctx, px, plan) {
    const ex = plan.search.expanded, n = Math.min(ex.length, app.playback.astar);
    const mesh = app.mesh;
    const done = n >= ex.length;
    for (let i = 0; i < n; i++) {
      triPath(ctx, mesh, ex[i].t);
      ctx.fillStyle = 'rgba(108,182,255,0.10)'; ctx.fill();
    }
    if (done) {
      for (const t of plan.search.corridor) {
        triPath(ctx, mesh, t);
        ctx.fillStyle = C.corridor; ctx.fill();
        ctx.strokeStyle = C.corridorEdge; ctx.lineWidth = px(1.5); ctx.stroke();
      }
    } else if (n > 0) {
      triPath(ctx, mesh, ex[n - 1].t);
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill();
    }
  }

  // Above the mesh: search tree, closed/frontier nodes, rejections, current node.
  function drawSearchGraph(app, ctx, px, plan) {
    const S = plan.search, ex = S.expanded, n = Math.min(ex.length, app.playback.astar);
    const done = n >= ex.length;
    const st = searchState(plan, n);
    // tree
    ctx.strokeStyle = 'rgba(150,195,255,0.55)'; ctx.lineWidth = px(1.3);
    ctx.beginPath();
    for (const [a, b] of st.tree) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    ctx.stroke();
    // rejected exits
    for (const p of st.rejected) cross(ctx, px, p, C.narrow, px(5));
    // closed nodes
    for (let i = 0; i < n; i++) dot(ctx, ex[i].p, px(3.6), '#6cb6ff');
    // frontier
    if (!done) {
      ctx.strokeStyle = '#ffd666'; ctx.lineWidth = px(2);
      for (const p of st.frontier) { ctx.beginPath(); ctx.arc(p.x, p.y, px(4.5), 0, Math.PI * 2); ctx.stroke(); }
    }
    if (done) {
      // the result of A* alone: a path through edge midpoints
      if (S.nodePath.length > 1) {
        ctx.strokeStyle = '#ffd666'; ctx.lineWidth = px(3);
        polyline(ctx, S.nodePath); ctx.stroke();
        for (const p of S.nodePath.slice(1, -1)) dot(ctx, p, px(4), '#ffd666');
      }
      endpoints(ctx, px, plan);
      if (ex.length) {
        label(app, ctx, S.goal, S.reached ? T('lbl.done', { n: ex.length, c: S.corridor.length })
          : T('lbl.unreach', { r: plan.radius }), '#ffd666');
      }
      return;
    }
    // current node: g (path so far, solid) and h (straight line to goal, dashed)
    endpoints(ctx, px, plan);
    if (n === 0) {
      label(app, ctx, S.start, T('lbl.start'), '#ffd666');
      return;
    }
    const cur = ex[n - 1];
    const chain = [cur.p];
    for (let id = st.parent.get(cur.id); id !== undefined && id !== -1; id = st.parent.get(id)) chain.push(st.pos.get(id));
    chain.push(S.start);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = px(2.5);
    polyline(ctx, chain); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = px(1.5); ctx.setLineDash([px(6), px(5)]);
    ctx.beginPath(); ctx.moveTo(cur.p.x, cur.p.y); ctx.lineTo(S.goal.x, S.goal.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = px(2.5);
    ctx.beginPath(); ctx.arc(cur.p.x, cur.p.y, px(8), 0, Math.PI * 2); ctx.stroke();
    label(app, ctx, cur.p, T('lbl.step', { n, g: cur.g.toFixed(1), h: cur.h.toFixed(1), f: cur.f.toFixed(1) }), '#ffffff');
  }

  function drawSearchLegend(app, ctx, plan) {
    const dpr = app.view.dpr;
    const rows = [
      ['tree', T('lg.tree')], ['closed', T('lg.closed')], ['open', T('lg.open')],
      ['x', T('lg.x')], ['g', T('lg.g')], ['h', T('lg.h')], ['res', T('lg.res')],
    ];
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = '12px ui-sans-serif, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    const x0 = 10, y0 = 46, lh = 18, h = rows.length * lh + 14;   // below the storyline badge
    const w = 48 + Math.max(...rows.map((r) => ctx.measureText(r[1]).width));
    ctx.fillStyle = 'rgba(3,12,22,0.9)';
    ctx.beginPath(); ctx.roundRect(x0, y0, w, h, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(62,198,255,0.45)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.textBaseline = 'middle';
    const sym = (kind, x, y) => {
      ctx.lineWidth = 2;
      if (kind === 'tree') { ctx.strokeStyle = 'rgba(150,195,255,0.8)'; ctx.beginPath(); ctx.moveTo(x - 7, y + 4); ctx.lineTo(x + 7, y - 4); ctx.stroke(); }
      if (kind === 'closed') { ctx.fillStyle = '#6cb6ff'; ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); }
      if (kind === 'open') { ctx.strokeStyle = '#ffd666'; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.stroke(); }
      if (kind === 'x') { ctx.strokeStyle = C.narrow; ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke(); }
      if (kind === 'g') { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y); ctx.stroke(); }
      if (kind === 'h') { ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y); ctx.stroke(); ctx.setLineDash([]); }
      if (kind === 'res') { ctx.fillStyle = 'rgba(255,214,102,0.35)'; ctx.fillRect(x - 8, y - 6, 16, 12); ctx.strokeStyle = '#ffd666'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x - 8, y + 3); ctx.lineTo(x + 8, y - 3); ctx.stroke(); }
    };
    rows.forEach((r, i) => {
      const y = y0 + 14 + i * lh;
      sym(r[0], x0 + 18, y);
      ctx.fillStyle = '#cfe7ff'; ctx.fillText(r[1], x0 + 34, y);
    });
    ctx.restore();
  }

  // ---- path cache ------------------------------------------------------------
  const CACHE = {
    old: 'rgba(170,170,170,0.16)', oldEdge: 'rgba(200,200,200,0.45)',
    keep: 'rgba(69,255,92,0.20)', keepEdge: 'rgba(69,255,92,0.55)',
    searched: 'rgba(108,182,255,0.20)', piece: 'rgba(108,182,255,0.45)', pieceEdge: '#6cb6ff',
  };
  function drawCache(app, ctx, px, plan) {
    const mesh = app.mesh, c = plan.cache;
    if (c.mode === 'full' || !c.oldWaypoints.length) return;   // nothing cached to show yet
    const fillTris = (list, fill, edge) => {
      for (const t of list) {
        triPath(ctx, mesh, t); ctx.fillStyle = fill; ctx.fill();
        if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = px(1); ctx.stroke(); }
      }
    };
    const keep = new Set(c.oldCorridor.slice(0, c.keep));
    fillTris(c.oldCorridor.filter((t) => !keep.has(t)), CACHE.old, CACHE.oldEdge);
    fillTris(c.searched, CACHE.searched);
    fillTris([...keep], CACHE.keep, CACHE.keepEdge);
    fillTris(c.piece, CACHE.piece, CACHE.pieceEdge);
    // the old path, dashed
    ctx.strokeStyle = 'rgba(230,230,230,0.7)'; ctx.lineWidth = px(2);
    ctx.setLineDash([px(6), px(5)]);
    polyline(ctx, c.oldWaypoints); ctx.stroke();
    ctx.setLineDash([]);
    const og = c.oldWaypoints[c.oldWaypoints.length - 1];
    if (og) cross(ctx, px, og, 'rgba(230,230,230,0.8)', px(6));
  }
  function drawCacheLegend(app, ctx, plan) {
    const c = plan.cache, dpr = app.view.dpr;
    const n = c.oldCorridor.length;
    const rows = c.mode === 'full' ? [] : [
      ['keep', T('cg.keep', { k: c.keep, n })],
      ['searched', T('cg.searched', { n: c.mode === 'hit' ? 0 : c.searched.length })],
      ['piece', T('cg.piece', { n: c.piece.length })],
      ['old', T('cg.old')],
    ];
    const lines = c.mode === 'full' ? [T('cg.this', { n: c.expansions, ms: c.ms.toFixed(2) })] : [
      T('cg.this', { n: c.expansions, ms: c.ms.toFixed(2) }),
      T('cg.full', { n: c.full.expansions, ms: c.full.ms.toFixed(2) }),
      T('cg.len', { a: plan.funnel.length.toFixed(1), b: c.full.length.toFixed(1) }),
    ];
    const title = T('cg.mode.' + c.mode, { b: window.NAV.PathCache.BUDGET });
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const font = '12px ui-sans-serif, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.font = '600 ' + font;
    const tw = ctx.measureText(title).width;
    ctx.font = font;
    const x0 = 10, y0 = 46, lh = 18;
    const w = 24 + Math.max(tw, 30 + Math.max(0, ...rows.map((r) => ctx.measureText(r[1]).width)), ...lines.map((l) => ctx.measureText(l).width));
    const h = 14 + lh * (1 + rows.length + lines.length) + 8;
    ctx.fillStyle = 'rgba(3,12,22,0.9)';
    ctx.beginPath(); ctx.roundRect(x0, y0, w, h, 6); ctx.fill();
    ctx.strokeStyle = c.mode === 'fallback' ? 'rgba(255,107,139,0.6)' : 'rgba(62,198,255,0.5)';
    ctx.lineWidth = 1; ctx.stroke();
    ctx.textBaseline = 'middle';
    let y = y0 + 16;
    ctx.font = '600 ' + font;
    ctx.fillStyle = c.mode === 'fallback' ? '#ff9db1' : '#f2c650';
    ctx.fillText(title, x0 + 12, y);
    ctx.font = font;
    for (const [kind, text] of rows) {
      y += lh;
      const sx = x0 + 20;
      if (kind === 'old') {
        ctx.strokeStyle = 'rgba(230,230,230,0.8)'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(sx - 8, y); ctx.lineTo(sx + 8, y); ctx.stroke(); ctx.setLineDash([]);
      } else {
        ctx.fillStyle = kind === 'keep' ? 'rgba(69,255,92,0.45)' : kind === 'searched' ? 'rgba(108,182,255,0.35)' : 'rgba(108,182,255,0.75)';
        ctx.fillRect(sx - 8, y - 6, 16, 12);
      }
      ctx.fillStyle = '#cfe7ff'; ctx.fillText(text, x0 + 36, y);
    }
    if (rows.length) y += 6;
    lines.forEach((l, i) => { y += lh; ctx.fillStyle = i === 0 ? '#fff' : '#aab6c4'; ctx.fillText(l, x0 + 12, y); });
    ctx.restore();
  }

  function endpoints(ctx, px, plan) {
    const s = plan.search.start, g = plan.search.goal, go = plan.search.goalOrig;
    ctx.lineWidth = px(2);
    ctx.strokeStyle = '#fff';
    ctx.beginPath(); ctx.arc(s.x, s.y, plan.radius, 0, Math.PI * 2); ctx.stroke();
    if (G.dist(g, go) > 0.05) {      // goal moved: unreachable / inside an obstacle
      ctx.strokeStyle = C.portalR; ctx.setLineDash([px(4), px(3)]);
      ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(go.x, go.y); ctx.stroke();
      ctx.setLineDash([]);
      cross(ctx, px, go, C.portalR);
    }
    cross(ctx, px, g, plan.search.reached ? '#fff' : C.portalR);
  }
  function cross(ctx, px, p, color, size) {
    const k = size || 0.35;
    ctx.strokeStyle = color; ctx.lineWidth = px(2.5);
    ctx.beginPath();
    ctx.moveTo(p.x - k, p.y - k); ctx.lineTo(p.x + k, p.y + k);
    ctx.moveTo(p.x + k, p.y - k); ctx.lineTo(p.x - k, p.y + k);
    ctx.stroke();
  }

  function drawFunnel(app, ctx, px, plan) {
    const f = plan.funnel, r = plan.radius;
    if (!app.layers.has('search')) {      // show the corridor faintly for context
      for (const t of plan.search.corridor) {
        triPath(ctx, app.mesh, t);
        ctx.fillStyle = 'rgba(255,214,102,0.10)'; ctx.fill();
      }
    }
    // raw portals with left/right ends coloured
    ctx.lineWidth = px(1.5);
    for (const p of f.raw) {
      ctx.strokeStyle = C.portal;
      ctx.beginPath(); ctx.moveTo(p.L.x, p.L.y); ctx.lineTo(p.R.x, p.R.y); ctx.stroke();
    }
    // shrunk portals (what the string is pulled through)
    ctx.lineWidth = px(3);
    for (let i = 1; i < f.portals.length - 1; i++) {
      const p = f.portals[i];
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.moveTo(p.L.x, p.L.y); ctx.lineTo(p.R.x, p.R.y); ctx.stroke();
      dot(ctx, p.L, px(3.2), C.portalL);
      dot(ctx, p.R, px(3.2), C.portalR);
    }
    // centre-line zigzag (what A* alone gives you)
    ctx.strokeStyle = C.zigzag; ctx.lineWidth = px(1.5); ctx.setLineDash([px(2), px(4)]);
    polyline(ctx, f.zigzag); ctx.stroke();
    // zero-radius tight string
    ctx.strokeStyle = C.tight; ctx.lineWidth = px(1.5); ctx.setLineDash([px(7), px(5)]);
    polyline(ctx, plan.funnel0.waypoints); ctx.stroke();
    ctx.setLineDash([]);

    const step = app.playback.funnel;
    if (step < f.states.length) {
      const st = f.states[step];
      const portal = f.portals[st.i];
      ctx.strokeStyle = '#ffd666'; ctx.lineWidth = px(3.5);
      ctx.beginPath(); ctx.moveTo(portal.L.x, portal.L.y); ctx.lineTo(portal.R.x, portal.R.y); ctx.stroke();
      const ray = (to, color) => {
        const d = G.sub(to, st.apex), l = G.len(d);
        if (l < 1e-6) return;
        const far = G.add(st.apex, G.mul(d, 4 / Math.max(l, 0.5) + 1));
        ctx.strokeStyle = color; ctx.lineWidth = px(2);
        ctx.beginPath(); ctx.moveTo(st.apex.x, st.apex.y); ctx.lineTo(far.x, far.y); ctx.stroke();
      };
      ray(st.left, C.portalL); ray(st.right, C.portalR);
      const sofar = f.pathRaw.slice(0, st.corners);
      sofar.push(st.apex);
      ctx.strokeStyle = C.path; ctx.lineWidth = px(3);
      polyline(ctx, sofar); ctx.stroke();
      dot(ctx, st.apex, px(5), '#fff');
    } else {
      // expanded corners: disc of radius r around each wrapped vertex
      for (const c of f.corners) {
        ctx.strokeStyle = 'rgba(255,90,90,0.8)'; ctx.lineWidth = px(1.2); ctx.setLineDash([px(3), px(3)]);
        ctx.beginPath(); ctx.arc(c.V.x, c.V.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = px(1);
        ctx.beginPath(); ctx.moveTo(c.V.x, c.V.y); ctx.lineTo(c.W.x, c.W.y); ctx.stroke();
        dot(ctx, c.W, px(4), C.path);
      }
      ctx.strokeStyle = C.path; ctx.lineWidth = px(3);
      polyline(ctx, f.waypoints); ctx.stroke();
    }
    endpoints(ctx, px, plan);
  }

  function drawPaths(app, ctx, px, plan) {
    for (const u of app.sim.units) {
      if (u.state !== 'move' || !u.path.length) continue;
      const sel = app.selection.has(u.id);
      ctx.strokeStyle = sel ? C.path : 'rgba(69,255,92,0.28)';
      ctx.lineWidth = px(sel ? 2 : 1.2);
      polyline(ctx, [u, ...u.path.slice(u.wi)]); ctx.stroke();
      if (sel) for (const w of u.path.slice(u.wi)) dot(ctx, w, px(3), C.path);
    }
    if (plan && app.probe.plan === plan && !app.layers.has('funnel')) {
      ctx.strokeStyle = C.path; ctx.lineWidth = px(3);
      polyline(ctx, plan.waypoints); ctx.stroke();
      endpoints(ctx, px, plan);
    }
  }

  function drawUnits(app, ctx, px) {
    const Icons = window.NAV.Icons;
    for (const u of app.sim.units) {
      Icons.drawUnit(ctx, u.preset, u.color, u.x, u.y, u.r, u.heading, px(1.4));
      if (app.selection.has(u.id)) {
        ctx.strokeStyle = C.select; ctx.lineWidth = px(2);
        ctx.beginPath(); ctx.arc(u.x, u.y, u.r + px(4), 0, Math.PI * 2); ctx.stroke();
      }
      if (u.pushedT > 0) {
        ctx.strokeStyle = C.push; ctx.lineWidth = px(2.5);
        ctx.beginPath(); ctx.arc(u.x, u.y, u.r + px(2), 0, Math.PI * 2); ctx.stroke();
      }
    }
  }

  function drawSteering(app, ctx, px) {
    const pr = window.NAV.Sim.params;
    for (const u of app.sim.units) {
      ctx.strokeStyle = 'rgba(255,166,87,0.35)'; ctx.lineWidth = px(1); ctx.setLineDash([px(3), px(3)]);
      ctx.beginPath(); ctx.arc(u.x, u.y, u.r + pr.sepMargin / 2, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      if (u.state !== 'move') continue;
      if (pr.avoidance) {
        const sp = Math.hypot(u.vx, u.vy);
        if (sp > 0.1) {
          ctx.strokeStyle = C.horizon; ctx.lineWidth = px(1.5); ctx.setLineDash([px(2), px(3)]);
          ctx.beginPath(); ctx.moveTo(u.x, u.y);
          ctx.lineTo(u.x + u.vx * pr.horizon, u.y + u.vy * pr.horizon); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      const f = u.forces;
      if (f.follow) arrow(ctx, px, u, f.follow, C.follow, 0.35);
      if (f.sep) arrow(ctx, px, u, f.sep, C.sep, 0.35);
      if (f.avoid) arrow(ctx, px, u, f.avoid, C.avoid, 0.35);
    }
  }

  function drawOverlays(app, ctx, px) {
    const m = app.mouse;
    // move-order flashes
    const now = performance.now();
    app.flashes = app.flashes.filter((f) => now - f.t < 600);
    for (const f of app.flashes) {
      const k = (now - f.t) / 600;
      ctx.strokeStyle = `rgba(69,255,92,${1 - k})`; ctx.lineWidth = px(2);
      ctx.beginPath(); ctx.arc(f.x, f.y, 0.3 + k * 0.9, 0, Math.PI * 2); ctx.stroke();
    }
    if (app.tool === 'building' && m.inside && app.ghost) {
      polyPath(ctx, app.ghost.poly);
      ctx.fillStyle = app.ghost.ok ? 'rgba(69,255,92,0.25)' : 'rgba(255,90,90,0.30)'; ctx.fill();
      ctx.strokeStyle = app.ghost.ok ? C.path : C.narrow; ctx.lineWidth = px(1.5); ctx.stroke();
    }
    if (app.tool === 'blocker' && app.blockerPts.length) {
      const pts = app.blockerPts.slice();
      if (m.inside) pts.push({ x: Math.round(m.x), y: Math.round(m.y) });
      ctx.strokeStyle = '#ffb454'; ctx.lineWidth = px(2); ctx.setLineDash([px(5), px(4)]);
      polyline(ctx, pts); ctx.stroke(); ctx.setLineDash([]);
      for (const p of app.blockerPts) dot(ctx, p, px(4), '#ffb454');
      dot(ctx, app.blockerPts[0], px(6), '#fff');
    }
    if ((app.tool === 'blocker') && m.inside) dot(ctx, { x: Math.round(m.x), y: Math.round(m.y) }, px(3), '#ffffff');
    if (app.tool === 'spawn' && m.inside) {
      const P = window.NAV.Sim.PRESETS[app.size.preset];
      ctx.globalAlpha = 0.55;
      window.NAV.Icons.drawUnit(ctx, app.size.preset, P.color, m.x, m.y, app.size.r, -Math.PI / 2, px(1.4));
      ctx.globalAlpha = 1;
    }
    if (app.tool === 'probe') {
      const pb = app.probe;
      if (pb.s) { ctx.strokeStyle = '#fff'; ctx.lineWidth = px(2); ctx.beginPath(); ctx.arc(pb.s.x, pb.s.y, app.size.r, 0, Math.PI * 2); ctx.stroke(); }
      if (pb.g && !pb.plan) cross(ctx, px, pb.g, '#fff');
    }
    if (app.selBox) {
      const b = app.selBox;
      ctx.fillStyle = 'rgba(69,255,92,0.10)'; ctx.strokeStyle = C.select; ctx.lineWidth = px(1);
      ctx.fillRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.strokeRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
    }
  }

  // ---- painted terrain (cached per world) ----------------------------------
  const PLAYER = ['#e3262c', '#2563ff', '#1ca7ea', '#8a3ffc'];   // close to the game's red / blue / teal / purple
  const LEVEL = ['#2b2d25', '#3a3a2e', '#4a4636'];
  let terrainCache = { key: '', canvas: null };

  function rng(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function terrainImage(app) {
    const world = app.world;
    const key = world.version + ':' + world.W + 'x' + world.H + ':' + app.scenario;
    if (terrainCache.key === key) return terrainCache.canvas;
    const PPC = 12;                                     // pixels per cell
    const cv = document.createElement('canvas');
    cv.width = world.W * PPC; cv.height = world.H * PPC;
    const g = cv.getContext('2d');
    g.scale(PPC, PPC);
    const rand = rng(1234);
    const texture = (clipPoly, base, n, spread) => {
      g.save();
      if (clipPoly) { polyPath(g, clipPoly); g.clip(); }
      g.fillStyle = base; g.fillRect(0, 0, world.W, world.H);
      for (let i = 0; i < n; i++) {           // soft blotches
        const x = rand() * world.W, y = rand() * world.H, r = 0.6 + rand() * spread;
        const l = rand() < 0.5 ? 255 : 0;
        g.fillStyle = `rgba(${l},${l},${l},${0.025 + rand() * 0.035})`;
        g.beginPath(); g.ellipse(x, y, r, r * (0.5 + rand() * 0.6), rand() * 3, 0, Math.PI * 2); g.fill();
      }
      for (let i = 0; i < n * 3; i++) {       // grit
        const x = rand() * world.W, y = rand() * world.H;
        g.fillStyle = `rgba(0,0,0,${0.08 + rand() * 0.1})`;
        g.fillRect(x, y, 0.08 + rand() * 0.12, 0.08 + rand() * 0.12);
      }
      g.restore();
    };
    texture(null, LEVEL[0], world.W * world.H / 6, 3.2);
    // subtle grid
    g.strokeStyle = 'rgba(255,255,255,0.035)'; g.lineWidth = 1 / PPC;
    g.beginPath();
    for (let x = 0; x <= world.W; x++) { g.moveTo(x, 0); g.lineTo(x, world.H); }
    for (let y = 0; y <= world.H; y++) { g.moveTo(0, y); g.lineTo(world.W, y); }
    g.stroke();
    for (const lv of [...world.levels].sort((a, b) => a.level - b.level)) {
      texture(lv.poly, LEVEL[lv.level] || LEVEL[2], 80 * lv.level, 2.2);
      polyPath(g, lv.poly);
      g.strokeStyle = 'rgba(255,240,200,0.18)'; g.lineWidth = 0.12; g.stroke();
    }
    for (const rp of world.ramps) {
      const grad = g.createLinearGradient(G.mid(rp[0], rp[1]).x, G.mid(rp[0], rp[1]).y, G.mid(rp[2], rp[3]).x, G.mid(rp[2], rp[3]).y);
      grad.addColorStop(0, 'rgba(74,70,54,0.95)'); grad.addColorStop(1, 'rgba(43,45,37,0)');
      polyPath(g, rp); g.fillStyle = grad; g.fill();
      g.strokeStyle = 'rgba(255,240,200,0.10)'; g.lineWidth = 0.06;
      for (let t = 0.2; t < 1; t += 0.2) {      // steps
        const a = G.lerp(rp[0], rp[3], t), b = G.lerp(rp[1], rp[2], t);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }
    }
    // expansion footprints
    g.setLineDash([0.4, 0.3]); g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 0.1;
    for (const e of world.expansions) g.strokeRect(e.x + 0.1, e.y + 0.1, e.size - 0.2, e.size - 0.2);
    g.setLineDash([]);
    terrainCache = { key, canvas: cv };
    return cv;
  }

  function drawObstacles(app, ctx, px) {
    for (const ob of app.world.obstacles) {
      switch (ob.kind) {
        case 'cliff': drawCliff(ctx, px, ob); break;
        case 'doodad': drawCliff(ctx, px, ob, true); break;
        case 'mineral': drawMineral(ctx, px, ob); break;
        case 'geyser': drawGeyser(ctx, px, ob); break;
        case 'hall': drawHall(ctx, px, ob); break;
        case 'rocks': drawRocks(ctx, px, ob); break;
        case 'tower': drawTower(ctx, px, ob); break;
        default: drawBuilding(ctx, px, ob);
      }
    }
    const cw = app.view.canvas.clientWidth, ch = app.view.canvas.clientHeight;
    for (const s of app.world.starts) {
      const q = toScreen(app, { x: s.x, y: s.y - 3.2 });
      if (q.x < 0 || q.y < 0 || q.x > cw || q.y > ch) continue;   // off screen: don't pin it to the edge
      label(app, ctx, { x: s.x, y: s.y - 3.2 }, String(s.player + 1), PLAYER[s.player], -8, -10);
    }
  }
  function drawCliff(ctx, px, ob, doodad) {
    polyPath(ctx, ob.poly);
    ctx.fillStyle = doodad ? '#24241d' : '#17170f'; ctx.fill();
    ctx.strokeStyle = doodad ? 'rgba(160,150,120,0.55)' : 'rgba(205,190,150,0.55)';
    ctx.lineWidth = px(1.4); ctx.stroke();
    if (doodad) {                              // a few rock facets
      const c = ob.poly.reduce((a, p) => ({ x: a.x + p.x / ob.poly.length, y: a.y + p.y / ob.poly.length }), { x: 0, y: 0 });
      ctx.strokeStyle = 'rgba(160,150,120,0.25)'; ctx.lineWidth = px(1);
      ctx.beginPath();
      for (const p of ob.poly) { ctx.moveTo(c.x, c.y); ctx.lineTo(G.lerp(c, p, 0.7).x, G.lerp(c, p, 0.7).y); }
      ctx.stroke();
    }
  }
  function drawMineral(ctx, px, ob) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(ob.x, ob.y + 0.15, ob.w, ob.h - 0.15);
    const shards = [[0.25, 0.95, 0.22, 0.75], [0.7, 1.0, 0.3, 0.95], [1.2, 0.95, 0.25, 0.8], [1.65, 1.0, 0.22, 0.65]];
    for (const [cx, by, hw, h] of shards) {
      const x = ob.x + cx, y = ob.y + by;
      ctx.beginPath();
      ctx.moveTo(x - hw, y); ctx.lineTo(x - hw * 0.6, y - h * 0.7); ctx.lineTo(x, y - h);
      ctx.lineTo(x + hw * 0.6, y - h * 0.7); ctx.lineTo(x + hw, y); ctx.closePath();
      const gr = ctx.createLinearGradient(x - hw, y - h, x + hw, y);
      gr.addColorStop(0, '#c9f1ff'); gr.addColorStop(0.45, '#4fb6ff'); gr.addColorStop(1, '#1d5fbf');
      ctx.fillStyle = gr; ctx.fill();
      ctx.strokeStyle = 'rgba(10,30,60,0.8)'; ctx.lineWidth = px(0.8); ctx.stroke();
    }
  }
  function drawGeyser(ctx, px, ob) {
    const c = { x: ob.x + ob.w / 2, y: ob.y + ob.h / 2 };
    ctx.beginPath(); ctx.arc(c.x, c.y, 1.45, 0, Math.PI * 2);
    ctx.fillStyle = '#26271f'; ctx.fill();
    ctx.strokeStyle = 'rgba(205,190,150,0.5)'; ctx.lineWidth = px(1.2); ctx.stroke();
    const gr = ctx.createRadialGradient(c.x, c.y, 0.1, c.x, c.y, 1.0);
    gr.addColorStop(0, 'rgba(170,255,170,0.95)'); gr.addColorStop(0.5, 'rgba(60,200,90,0.75)'); gr.addColorStop(1, 'rgba(20,60,30,0)');
    ctx.beginPath(); ctx.arc(c.x, c.y, 1.0, 0, Math.PI * 2); ctx.fillStyle = gr; ctx.fill();
  }
  function drawHall(ctx, px, ob) {
    const col = PLAYER[ob.player || 0];
    const c = { x: ob.x + ob.w / 2, y: ob.y + ob.h / 2 };
    const oct = [];
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      oct.push({ x: c.x + Math.cos(a) * 2.6, y: c.y + Math.sin(a) * 2.6 });
    }
    polyPath(ctx, oct); ctx.fillStyle = '#3b4350'; ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = px(2.2); ctx.stroke();
    ctx.beginPath(); ctx.arc(c.x, c.y, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#566170'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = px(1); ctx.stroke();
    ctx.beginPath(); ctx.arc(c.x, c.y, 0.7, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = px(1);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath(); ctx.moveTo(c.x + Math.cos(a) * 1.6, c.y + Math.sin(a) * 1.6);
      ctx.lineTo(c.x + Math.cos(a) * 2.35, c.y + Math.sin(a) * 2.35); ctx.stroke();
    }
  }
  function drawRocks(ctx, px, ob) {
    polyPath(ctx, ob.poly); ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fill();
    const c = ob.poly.reduce((a, p) => ({ x: a.x + p.x / ob.poly.length, y: a.y + p.y / ob.poly.length }), { x: 0, y: 0 });
    for (const [dx, dy, r] of [[-0.8, 0.3, 1.1], [0.9, -0.2, 1.0], [0.1, -0.9, 0.8]]) {
      ctx.beginPath(); ctx.arc(c.x + dx, c.y + dy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#6b5a45'; ctx.fill();
      ctx.strokeStyle = '#2d241a'; ctx.lineWidth = px(1.2); ctx.stroke();
    }
  }
  function drawTower(ctx, px, ob) {
    const c = { x: ob.x + 1, y: ob.y + 1 };
    ctx.beginPath(); ctx.arc(c.x, c.y, 1.05, 0, Math.PI * 2); ctx.fillStyle = '#2f3440'; ctx.fill();
    ctx.strokeStyle = '#a9b6c8'; ctx.lineWidth = px(1.4); ctx.stroke();
    ctx.beginPath(); ctx.arc(c.x, c.y, 0.4, 0, Math.PI * 2); ctx.fillStyle = '#9ff3ff'; ctx.fill();
  }
  function drawBuilding(ctx, px, ob) {
    polyPath(ctx, ob.poly);
    ctx.fillStyle = ob.kind === 'building' ? C.building : C.blocker; ctx.fill();
    ctx.strokeStyle = C.obEdge; ctx.lineWidth = px(1.2); ctx.stroke();
    if (ob.kind === 'building') {
      ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = px(1);
      ctx.beginPath();
      ctx.moveTo(ob.x + 0.35, ob.y + 0.35); ctx.lineTo(ob.x + ob.size - 0.35, ob.y + ob.size - 0.35);
      ctx.moveTo(ob.x + ob.size - 0.35, ob.y + 0.35); ctx.lineTo(ob.x + 0.35, ob.y + ob.size - 0.35);
      ctx.stroke();
    }
  }

  // ---- minimap: whole map, obstacles, units and the current view rectangle --
  function drawMinimap(app, mc) {
    const g = mc.getContext('2d'), world = app.world, v = app.view;
    const k = mc.width / world.W;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = C.bg; g.fillRect(0, 0, world.W, world.H);
    g.drawImage(terrainImage(app), 0, 0, world.W, world.H);
    for (const ob of world.obstacles) {
      polyPath(g, ob.poly);
      g.fillStyle = ob.kind === 'mineral' ? '#4fc3ff' : ob.kind === 'geyser' ? '#45ff5c'
        : ob.kind === 'hall' ? (PLAYER[ob.player] || '#9aa') : ob.kind === 'building' || ob.kind === 'blocker' ? '#7d8b9d' : '#0a0b08';
      g.fill();
    }
    for (const u of app.sim.units) {
      g.fillStyle = app.selection.has(u.id) ? '#45ff5c' : (u.color || '#fff');
      g.fillRect(u.x - 0.6, u.y - 0.6, 1.2, 1.2);
    }
    const w = world.W / v.zoom, h = world.H / v.zoom;
    g.lineWidth = 1.5 / k * (window.devicePixelRatio || 1);
    g.strokeStyle = '#fff'; g.strokeRect(v.ox, v.oy, w, h);
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(v.ox, v.oy, w, h);
  }

  window.NAV.Render = { draw, drawMinimap, C };
})();
