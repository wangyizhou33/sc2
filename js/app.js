/* app.js — the sandbox: state, tools, input, panels, chapter views, main loop. */
(function () {
  'use strict';
  const NAV = window.NAV, G = NAV.G, Sim = NAV.Sim, Mesh = NAV.Mesh, World = NAV.World;
  const t = (k, p) => NAV.t(k, p);
  const TICK = 1 / 30;     // fixed simulation step (SC2 itself runs 22.4 game loops/s on Faster)

  const LAYERS = [
    ['terrain', 'Terrain & obstacles'],
    ['cdt', 'CDT triangles'],
    ['clearance', 'Inflated clearance'],
    ['search', 'A* search'],
    ['funnel', 'Funnel & portals'],
    ['cache', 'Path cache'],
    ['path', 'Paths'],
    ['units', 'Units'],
    ['steering', 'Steering forces'],
  ];
  const TOOLS = [
    ['command', 'Command', '1'],
    ['building', 'Building', '2'],
    ['blocker', 'Blocker', '3'],
    ['erase', 'Erase', '4'],
    ['spawn', 'Spawn units', '5'],
    ['probe', 'Path probe', '6'],
  ];

  const app = {
    world: null, mesh: null, sim: null, scenario: 'melee',
    layers: new Set(['terrain', 'cdt', 'units', 'path']),
    tool: 'command',
    size: { preset: 'zealot', r: Sim.PRESETS.zealot.r },
    buildingSize: 3, spawnCount: 1, keepFormation: false,
    selection: new Set(),
    probe: { s: null, g: null, plan: null, cache: null },
    playback: { astar: Infinity, funnel: Infinity, playing: null, lastT: 0 },
    mouse: { x: 0, y: 0, inside: false, drag: null },
    flashes: [], ghost: null, blockerPts: [], selBox: null, hoverTri: -1,
    running: true, speed: 1, autoView: true,
    stats: { tick: 0 },
    view: { canvas: null, ctx: null, s: 16, dpr: 1, zoom: 1, ox: 0, oy: 0 },
    lastPlan: null,
  };
  window.NAV.app = app;

  // ---------------------------------------------------------------------
  // Debug data shown by the search / funnel layers
  app.focusUnit = function () {
    for (const u of app.sim.units) if (app.selection.has(u.id) && u.plan) return u;
    return null;
  };
  app.debugPlan = function () {
    const u = app.focusUnit();
    if (app.probe.plan && (app.tool === 'probe' || !u)) return app.probe.plan;
    return u ? u.plan : app.probe.plan;
  };
  app.clearanceRadius = () => app.size.r;

  // ---------------------------------------------------------------------
  // World editing
  function rebuild() {
    try {
      const m = Mesh.build(app.world);
      app.mesh = m; app.sim.mesh = m;
      Sim.onMeshChanged(app.sim);
      app.probe.cache = null;          // triangle ids changed: cached corridors are meaningless
      replanProbe();
      return true;
    } catch (e) {
      console.error(e);
      toast(t('toast.cdtfail', { msg: e.message }));
      return false;
    }
  }
  function addObstacle(ob) {
    const err = World.validate(app.world, ob);
    if (err) { toast(t(err)); return false; }
    app.world.obstacles.push(ob);
    if (!rebuild()) { app.world.obstacles.pop(); rebuild(); return false; }
    return true;
  }
  function removeObstacle(ob) {
    const i = app.world.obstacles.indexOf(ob);
    if (i < 0) return;
    app.world.obstacles.splice(i, 1);
    rebuild();
  }
  function loadScenario(name) {
    app.scenario = name;
    app.world = World.create(name);
    app.sim = { world: app.world, mesh: null, units: [] };
    app.selection.clear();
    app.probe = { s: null, g: null, plan: null };
    app.blockerPts = [];
    rebuild();
    syncMapSelect();
    if (app.view.canvas) { resize(); resetView(); }
  }
  function setCamera(cx, cy, z) {
    const v = app.view;
    v.zoom = z;
    v.ox = cx - app.world.W / (2 * z);
    v.oy = cy - app.world.H / (2 * z);
    clampView();
  }

  // The wall-off at the top of player 1's main ramp (four-player map only):
  // a 2×2 and a 3×3 building leaving a one-cell gap.
  function ensureWall() {
    if (app.scenario !== 'melee') loadScenario('melee');
    const wall = [World.building(16, 19, 2), World.building(19, 18, 3)];
    let changed = false;
    for (const b of wall) {
      const exists = app.world.obstacles.some((o) => o.kind === 'building' && o.x === b.x && o.y === b.y && o.size === b.size);
      if (!exists && !World.validate(app.world, b)) { app.world.obstacles.push(b); changed = true; }
    }
    if (changed) rebuild();
  }

  // ---------------------------------------------------------------------
  // Probe & sizes
  // With the path-cache layer on, a goal change re-plans from the cached plan
  // (see pathcache.js); anything else (new start, new radius, new mesh, no
  // cache yet) runs a full plan, which becomes the cache.
  function replanProbe() {
    const pb = app.probe;
    if (!(pb.s && pb.g)) { pb.plan = null; pb.cache = null; return; }
    const c = pb.cache;
    const reuse = app.layers.has('cache') && c && c.radius === app.size.r && pb.cacheStart && G.eq(pb.cacheStart, pb.s);
    if (reuse) pb.plan = NAV.PathCache.replan(app.mesh, c, pb.g, app.size.r);
    else {
      const p = NAV.plan(app.mesh, pb.s, pb.g, app.size.r);
      if (app.layers.has('cache')) {            // for the legend: a plain full search
        const n = p.search.expanded.length;
        p.cache = { mode: 'full', oldCorridor: [], oldWaypoints: [], keep: 0, piece: [], searched: [], expansions: n, ms: p.ms,
          full: { expansions: n, length: p.funnel.length, ms: p.ms } };
      }
      pb.plan = pb.cache = p; pb.cacheStart = { x: pb.s.x, y: pb.s.y };
    }
  }
  // The new result becomes the cache once the user lets go of the goal.
  function commitProbeCache() {
    const pb = app.probe;
    if (pb.plan && pb.plan.search.reached) { pb.cache = pb.plan; pb.cacheStart = { x: pb.s.x, y: pb.s.y }; }
  }
  // Demo goals for the cache chapter, picked from the current cached path so
  // they keep working if the map is edited.
  function cacheDemo(kind) {
    const pb = app.probe;
    if (kind === 'reset' || !pb.cache) {
      const sec = document.getElementById('cache');
      const v = JSON.parse(sec.dataset.view).probe;
      pb.s = { x: v[0], y: v[1] }; pb.g = { x: v[2], y: v[3] }; pb.cache = null;
      replanProbe();
      if (kind === 'reset') return;
    }
    if (!app.layers.has('cache')) { app.layers.add('cache'); syncLayers(); }
    const c = pb.cache, wp = c.waypoints, r = app.size.r;
    const tryGoal = (q) => {
      if (!q || Mesh.locate(app.mesh, q) < 0) return null;
      return NAV.PathCache.replan(app.mesh, c, q, r);
    };
    let goal = null;
    if (kind === 'hit') {                       // a point 60% along the old path
      const segs = []; let total = 0;
      for (let i = 1; i < wp.length; i++) { const d = G.dist(wp[i - 1], wp[i]); segs.push(d); total += d; }
      let want = total * 0.6;
      for (let i = 1; i < wp.length; i++) { if (want <= segs[i - 1]) { goal = G.lerp(wp[i - 1], wp[i], want / segs[i - 1]); break; } want -= segs[i - 1]; }
    } else if (kind === 'near') {               // a few cells off the old goal, where a repair succeeds
      const g0 = c.search.goal;
      outer: for (const d of [4, 5, 6, 7, 3, 8]) {
        for (let a = 0; a < 16; a++) {
          const q = { x: g0.x + Math.cos(a / 16 * Math.PI * 2) * d, y: g0.y + Math.sin(a / 16 * Math.PI * 2) * d };
          const p = tryGoal(q);
          if (p && p.cache.mode === 'repair' && p.cache.expansions > 2) { goal = q; break outer; }
        }
      }
    } else if (kind === 'far') {                // across the map from the start
      goal = Mesh.nearestWalkable(app.mesh, { x: app.world.W - pb.s.x, y: app.world.H - pb.s.y }).p;
    }
    if (!goal) { toast(t('toast.nocache')); return; }
    pb.g = goal;
    replanProbe();
  }
  function setSize(preset, r) {
    app.size.preset = preset;
    app.size.r = r != null ? r : Sim.PRESETS[preset].r;
    replanProbe();
    syncSizePanel();
  }

  // ---------------------------------------------------------------------
  // Units
  function orderSelected(target) {
    const us = app.sim.units.filter((u) => app.selection.has(u.id));
    if (!us.length) return;
    Sim.order(app.sim, us, target, app.keepFormation);
    app.flashes.push({ x: target.x, y: target.y, t: performance.now() });
  }
  function unitAt(p) {
    let best = null, bd = Infinity;
    for (const u of app.sim.units) {
      const d = G.dist(u, p);
      if (d < u.r + 0.25 && d < bd) { bd = d; best = u; }
    }
    return best;
  }
  function clearUnits() { app.sim.units = []; app.selection.clear(); }

  const DEMOS = {
    wall() { ensureWall(); setCamera(17, 19, 3); },
    sizes() {
      clearUnits();
      const us = [];
      us.push(...Sim.spawn(app.sim, 'zergling', { x: 19, y: 8 }, 1));
      us.push(...Sim.spawn(app.sim, 'marine', { x: 22, y: 8 }, 1));
      us.push(...Sim.spawn(app.sim, 'zealot', { x: 25, y: 8 }, 1));
      us.push(...Sim.spawn(app.sim, 'ultralisk', { x: 20, y: 13 }, 1));
      us.push(...Sim.spawn(app.sim, 'thor', { x: 24, y: 14 }, 1));
      app.selection = new Set(us.map((u) => u.id));
      Sim.order(app.sim, us, { x: 17, y: 29 }, false);
      setCamera(17, 18, 2.2);
    },
    gap() {
      ensureWall();
      clearUnits();
      const a = Sim.spawn(app.sim, 'zergling', { x: 20, y: 8 }, 10);
      const b = Sim.spawn(app.sim, 'marine', { x: 24, y: 13 }, 8);
      const c = Sim.spawn(app.sim, 'zealot', { x: 20, y: 15 }, 4);
      const all = [...a, ...b, ...c];
      app.selection = new Set(all.map((u) => u.id));
      Sim.order(app.sim, all, { x: 17, y: 29 }, false);
      setCamera(17, 18, 2.2);
    },
    cross() {
      if (app.scenario !== 'melee') loadScenario('melee');
      clearUnits();
      const a = Sim.spawn(app.sim, 'marine', { x: 38, y: 13 }, 12);
      const b = Sim.spawn(app.sim, 'zergling', { x: 74, y: 13 }, 12);
      Sim.order(app.sim, a, { x: 74, y: 13 }, false);
      Sim.order(app.sim, b, { x: 38, y: 13 }, false);
      app.selection = new Set([a[0].id]);
      setCamera(56, 14, 2);
    },
    push() {
      if (app.scenario !== 'melee') loadScenario('melee');
      clearUnits();
      Sim.spawn(app.sim, 'zergling', { x: 56, y: 12.5 }, 30);
      const h = Sim.spawn(app.sim, 'thor', { x: 37, y: 13 }, 1);
      app.selection = new Set(h.map((u) => u.id));
      Sim.order(app.sim, h, { x: 76, y: 13 }, false);
      setCamera(56, 14, 2);
    },
  };

  // ---------------------------------------------------------------------
  // Tools & input
  function setTool(t) {
    app.tool = t;
    app.blockerPts = [];
    app.selBox = null;
    if (t === 'probe' && !app.probe.s) {
      app.probe.s = { x: 30.5, y: 6 }; app.probe.g = { x: 30.5, y: 33 };
      replanProbe();
    }
    syncTools();
  }

  function toWorld(e) {
    const r = app.view.canvas.getBoundingClientRect(), v = app.view, k = v.s * v.zoom;
    return { x: v.ox + (e.clientX - r.left) / k, y: v.oy + (e.clientY - r.top) / k };
  }

  function clampView() {
    const v = app.view;
    v.zoom = Math.max(1, Math.min(5, v.zoom));
    v.ox = Math.max(0, Math.min(app.world.W - app.world.W / v.zoom, v.ox));
    v.oy = Math.max(0, Math.min(app.world.H - app.world.H / v.zoom, v.oy));
    $('#zoom-v').textContent = v.zoom.toFixed(1) + '×';
    $('#canvas-box').classList.toggle('zoomed', v.zoom > 1.01);
  }
  // Zoom keeps the world point under `at` (screen px, canvas-relative) fixed.
  function zoomBy(f, at) {
    const v = app.view, c = v.canvas;
    const sx = at ? at.x : c.clientWidth / 2, sy = at ? at.y : c.clientHeight / 2;
    const k0 = v.s * v.zoom, wx = v.ox + sx / k0, wy = v.oy + sy / k0;
    v.zoom *= f; clampView();
    const k1 = v.s * v.zoom;
    v.ox = wx - sx / k1; v.oy = wy - sy / k1;
    clampView();
  }
  function centerOn(x, y) {
    const v = app.view;
    v.ox = x - app.world.W / v.zoom / 2; v.oy = y - app.world.H / v.zoom / 2;
    clampView();
  }
  let wheelHintT = 0;
  function onWheel(e) {
    // Plain scrolling belongs to the page (the story scrolls while the lab is sticky).
    // Ctrl/⌘ + wheel zooms; a trackpad pinch arrives as ctrl + wheel too.
    if (!(e.ctrlKey || e.metaKey)) {
      const h = $('#wheel-hint');
      h.textContent = t('wheel.hint'); h.classList.add('show');
      clearTimeout(wheelHintT);
      wheelHintT = setTimeout(() => h.classList.remove('show'), 1200);
      return;
    }
    e.preventDefault();
    const r = app.view.canvas.getBoundingClientRect();
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomBy(Math.exp(-d * (e.ctrlKey && !e.metaKey && Math.abs(d) < 30 ? 0.01 : 0.002)), { x: e.clientX - r.left, y: e.clientY - r.top });
  }
  function resetView() { app.view.zoom = 1; app.view.ox = app.view.oy = 0; clampView(); }

  function onMinimap(e) {
    const r = e.currentTarget.getBoundingClientRect();
    centerOn((e.clientX - r.left) / r.width * app.world.W, (e.clientY - r.top) / r.height * app.world.H);
  }

  function onDown(e) {
    if (e.button === 1 || (e.button === 0 && (e.altKey || app.spaceDown))) {
      e.preventDefault();
      app.mouse.pan = { x: e.clientX, y: e.clientY, ox: app.view.ox, oy: app.view.oy };
      app.mouse.down = true;
      app.view.canvas.classList.add('panning');
      return;
    }
    const p = toWorld(e);
    const right = e.button === 2;
    app.mouse.down = true;
    switch (app.tool) {
      case 'command':
        if (right) orderSelected(p);
        else app.selBox = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: e.shiftKey };
        break;
      case 'building':
        if (right) { const ob = World.obstacleAt(app.world, p); if (ob) removeObstacle(ob); }
        else if (app.ghost) {
          if (addObstacle(World.building(app.ghost.ob.x, app.ghost.ob.y, app.buildingSize))) updateGhost();
        }
        break;
      case 'blocker': {
        if (right) {
          if (app.blockerPts.length) app.blockerPts.pop();
          else { const ob = World.obstacleAt(app.world, p); if (ob) removeObstacle(ob); }
          break;
        }
        const q = { x: Math.round(p.x), y: Math.round(p.y) };
        const pts = app.blockerPts;
        if (pts.length >= 3 && G.eq(q, pts[0])) { closeBlocker(); break; }
        if (pts.length && G.eq(q, pts[pts.length - 1])) break;
        pts.push(q);
        break;
      }
      case 'erase': {
        const ob = World.obstacleAt(app.world, p);
        if (ob) removeObstacle(ob);
        break;
      }
      case 'spawn':
        if (right) {
          const u = unitAt(p);
          if (u) { app.sim.units.splice(app.sim.units.indexOf(u), 1); app.selection.delete(u.id); }
        } else {
          const us = Sim.spawn(app.sim, app.size.preset, p, app.spawnCount, app.size.r);
          if (!us.length) toast(t('toast.noroom'));
        }
        break;
      case 'probe': {
        const pb = app.probe, grab = Math.max(app.size.r, 0.7);
        if (!right && pb.s && G.dist(p, pb.s) < grab) app.mouse.drag = 's';
        else if (!right && pb.g && G.dist(p, pb.g) < grab) app.mouse.drag = 'g';
        else if (right) { pb.g = p; app.mouse.drag = 'g'; }
        else { pb.s = p; app.mouse.drag = 's'; }
        replanProbe();
        break;
      }
    }
  }

  function onMove(e) {
    if (app.mouse.pan) {
      const k = app.view.s * app.view.zoom, pn = app.mouse.pan;
      app.view.ox = pn.ox - (e.clientX - pn.x) / k;
      app.view.oy = pn.oy - (e.clientY - pn.y) / k;
      clampView();
      return;
    }
    const p = toWorld(e);
    app.mouse.x = p.x; app.mouse.y = p.y; app.mouse.inside = true;
    if (app.selBox) { app.selBox.x1 = p.x; app.selBox.y1 = p.y; }
    if (app.tool === 'probe' && app.mouse.drag) {
      app.probe[app.mouse.drag] = p;
      replanProbe();
    }
    if (app.tool === 'building') updateGhost();
    app.hoverTri = app.layers.has('cdt') && app.mesh ? Mesh.locate(app.mesh, p, true) : -1;
  }

  function onUp(e) {
    app.mouse.down = false;
    if (app.mouse.mini) { app.mouse.mini = false; return; }
    if (app.mouse.pan) { app.mouse.pan = null; app.view.canvas.classList.remove('panning'); return; }
    if (app.mouse.drag === 'g' && app.layers.has('cache')) commitProbeCache();
    app.mouse.drag = null;
    if (app.selBox) {
      const b = app.selBox;
      const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
      const y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
      if (!b.add) app.selection.clear();
      if (x1 - x0 < 0.3 && y1 - y0 < 0.3) {
        const u = unitAt({ x: b.x0, y: b.y0 });
        if (u) app.selection.add(u.id);
      } else {
        for (const u of app.sim.units) if (u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1) app.selection.add(u.id);
      }
      app.selBox = null;
      sizeFromSelection();
    }
  }

  // Selecting units on the map makes the largest selected unit the "current
  // unit type", so the clearance band, red marks and probe follow its radius.
  function sizeFromSelection() {
    let best = null;
    for (const u of app.sim.units) if (app.selection.has(u.id) && (!best || u.r > best.r)) best = u;
    if (best && (best.preset !== app.size.preset || Math.abs(best.r - app.size.r) > 1e-9)) setSize(best.preset, best.r);
  }

  function updateGhost() {
    const n = app.buildingSize;
    const x0 = Math.round(app.mouse.x - n / 2), y0 = Math.round(app.mouse.y - n / 2);
    const ob = { x: x0, y: y0, size: n, poly: World.normalize([{ x: x0, y: y0 }, { x: x0 + n, y: y0 }, { x: x0 + n, y: y0 + n }, { x: x0, y: y0 + n }]) };
    app.ghost = { ob, poly: ob.poly, ok: !World.validate(app.world, ob) };
  }

  function closeBlocker() {
    const pts = app.blockerPts;
    if (pts.length < 3) { toast(t('toast.need3')); return; }
    if (addObstacle(World.blocker(pts))) app.blockerPts = [];
  }

  function onKey(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const t = TOOLS.find((x) => x[2] === e.key);
    if (t) { setTool(t[0]); return; }
    if (e.key === ' ') { e.preventDefault(); setRunning(!app.running); }
    else if (e.key === '+' || e.key === '=') zoomBy(1.5);
    else if (e.key === '-' || e.key === '_') zoomBy(1 / 1.5);
    else if (e.key === '0') resetView();
    else if (e.key.startsWith('Arrow') && app.view.zoom > 1.01) {
      e.preventDefault();
      const d = 6 / app.view.zoom, v = app.view;
      if (e.key === 'ArrowLeft') v.ox -= d; else if (e.key === 'ArrowRight') v.ox += d;
      else if (e.key === 'ArrowUp') v.oy -= d; else v.oy += d;
      clampView();
    }
    else if (e.key === 'Escape') { app.blockerPts = []; app.selection.clear(); }
    else if (e.key === 'Enter' && app.tool === 'blocker') closeBlocker();
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      app.sim.units = app.sim.units.filter((u) => !app.selection.has(u.id));
      app.selection.clear();
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault(); app.selection = new Set(app.sim.units.map((u) => u.id)); sizeFromSelection();
    } else if (e.key === 's' && !e.metaKey && !e.ctrlKey) {
      for (const u of app.sim.units) if (app.selection.has(u.id)) Sim.stop(u, false);
    }
  }

  // ---------------------------------------------------------------------
  // Panels
  const $ = (s) => document.querySelector(s);
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === 'class') n.className = attrs[k];
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    }
    for (const c of kids) n.append(c);
    return n;
  }

  function buildUI() {
    // tools
    const tb = $('#tools');
    for (const [id, name, key] of TOOLS) {
      tb.append(el('button', { class: 'tool', 'data-tool': id, onclick: () => setTool(id) },
        el('span', { class: 'key' }, key), el('span', { 'data-i18n': 'tool.' + id }, name)));
    }
    // layers
    const lp = $('#layers');
    for (const [id, name] of LAYERS) {
      const cb = el('input', { type: 'checkbox', 'data-layer': id });
      cb.addEventListener('change', () => { cb.checked ? app.layers.add(id) : app.layers.delete(id); });
      lp.append(el('label', { class: 'check layer-' + id }, cb, el('span', { class: 'swatch' }), el('span', { 'data-i18n': 'layer.' + id }, name)));
    }
    // sizes
    buildSizeChips();
    $('#radius').addEventListener('input', (e) => setSize(app.size.preset, +e.target.value));
    // steering
    const pr = Sim.params;
    for (const k of ['separation', 'avoidance', 'pushing', 'arrival']) {
      const cb = $(`#p-${k}`);
      cb.checked = pr[k];
      cb.addEventListener('change', () => { pr[k] = cb.checked; });
    }
    for (const k of ['wSep', 'wAvoid', 'horizon']) {
      const sl = $(`#p-${k}`), out = $(`#v-${k}`);
      sl.value = pr[k]; out.textContent = (+pr[k]).toFixed(1);
      sl.addEventListener('input', () => { pr[k] = +sl.value; out.textContent = (+sl.value).toFixed(1); });
    }
    // sim controls
    $('#play').addEventListener('click', () => setRunning(!app.running));
    $('#speed').addEventListener('change', (e) => { app.speed = +e.target.value; });
    $('#clear-units').addEventListener('click', clearUnits);
    const ms = $('#map');
    buildMapOptions();
    $('#load-map').addEventListener('click', () => loadScenario(ms.value));
    $('#lang-toggle').addEventListener('click', () => NAV.i18n.apply(NAV.i18n.lang === 'en' ? 'zh' : 'en'));
    document.querySelectorAll('.lang-toggle-story').forEach((b) => b.addEventListener('click', () => NAV.i18n.apply(NAV.i18n.lang === 'en' ? 'zh' : 'en')));
    window.addEventListener('langchange', onLangChange);
    $('#auto-view').addEventListener('change', (e) => setFollow(e.target.checked));
    // tool options
    $('#bsize').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      app.buildingSize = +b.dataset.v; syncTools();
    }));
    $('#scount').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      app.spawnCount = +b.dataset.v; syncTools();
    }));
    $('#formation').addEventListener('change', (e) => { app.keepFormation = e.target.checked; });
    $('#select-all').addEventListener('click', () => { app.selection = new Set(app.sim.units.map((u) => u.id)); sizeFromSelection(); });
    $('#clear-probe').addEventListener('click', () => { app.probe = { s: null, g: null, plan: null }; });
    // playback
    for (const which of ['astar', 'funnel']) {
      const sl = $(`#pb-${which}`);
      sl.addEventListener('input', () => {
        const max = +sl.max;
        app.playback[which] = +sl.value >= max ? Infinity : +sl.value;
        app.playback.playing = null;
      });
      $(`#pb-${which}-play`).addEventListener('click', () => {
        app.playback[which] = 0; app.playback.playing = which; app.playback.lastT = 0;
      });
      $(`#pb-${which}-prev`).addEventListener('click', () => stepPlayback(which, -1));
      $(`#pb-${which}-next`).addEventListener('click', () => stepPlayback(which, 1));
    }
    // canvas
    const c = app.view.canvas;
    c.addEventListener('mousedown', onDown);
    c.addEventListener('wheel', onWheel, { passive: false });
    $('#reset-view').addEventListener('click', resetView);
    $('#zoom-in').addEventListener('click', () => zoomBy(1.5));
    $('#zoom-out').addEventListener('click', () => zoomBy(1 / 1.5));
    const mm = $('#minimap');
    mm.addEventListener('mousedown', (e) => { e.preventDefault(); app.mouse.mini = true; app.mouse.down = true; onMinimap(e); });
    mm.addEventListener('mousemove', (e) => { if (app.mouse.mini) onMinimap(e); });
    mm.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (app.mouse.mini) { if (e.target !== mm) { const r = mm.getBoundingClientRect(); onMinimap({ currentTarget: mm, clientX: Math.max(r.left, Math.min(r.right, e.clientX)), clientY: Math.max(r.top, Math.min(r.bottom, e.clientY)) }); } return; }
      if (e.target === c || app.mouse.down) onMove(e);
    });
    window.addEventListener('mouseup', onUp);
    c.addEventListener('mouseleave', () => { app.mouse.inside = false; app.hoverTri = -1; });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('dblclick', () => { if (app.tool === 'blocker') closeBlocker(); });
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', () => { fitLayout(); resize(); });
    if (window.ResizeObserver) new ResizeObserver(() => resize()).observe($('#canvas-wrap'));
    // story actions
    document.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => runAction(b.dataset.action)));
  }

  function buildSizeChips() {
    const sp = $('#sizes');
    sp.innerHTML = '';
    for (const id in Sim.PRESETS) {
      const p = Sim.PRESETS[id];
      sp.append(el('button', {
        class: 'chip unit-chip', 'data-size': id, onclick: () => setSize(id),
        title: t('unit.' + id) + ' — ' + t('unit.sub', { faction: t('faction.' + p.faction), r: p.r, speed: p.speed }),
      }, NAV.Icons.iconCanvas(id, p.color, 34),
        el('b', {}, t('unit.' + id)), el('small', {}, 'r ' + p.r)));
    }
  }
  function buildMapOptions() {
    const ms = $('#map');
    ms.innerHTML = '';
    for (const k in World.scenarios) ms.append(el('option', { value: k }, t(World.scenarios[k].key)));
    ms.value = app.scenario;
  }
  function chapterTitle(sec) {
    const h = sec.querySelector(`h2 [lang="${NAV.i18n.lang}"]`) || sec.querySelector('h2');
    return h.textContent;
  }
  function onLangChange() {
    buildSizeChips(); buildMapOptions(); syncSizePanel(); clampView();
    fitLayout(); resize();
    setRunning(app.running);
    if (story.secs.length) buildStoryline();
    hudT = 0;
  }

  function stepPlayback(which, d) {
    const max = maxSteps(which);
    let v = app.playback[which];
    if (v === Infinity) v = max;
    v = Math.max(0, Math.min(max, v + d));
    app.playback[which] = v >= max ? Infinity : v;
    app.playback.playing = null;
  }
  function maxSteps(which) {
    const p = app.debugPlan();
    if (!p) return 0;
    return which === 'astar' ? p.search.expanded.length : p.funnel.states.length;
  }

  function setRunning(on) {
    app.running = on;
    $('#play').textContent = on ? t('pause') : t('play');
    $('#play').classList.toggle('paused', !on);
  }

  function syncTools() {
    document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === app.tool));
    document.querySelectorAll('.tool-opt').forEach((d) => { d.hidden = !d.dataset.for.split(' ').includes(app.tool); });
    document.querySelectorAll('#bsize button').forEach((b) => b.classList.toggle('active', +b.dataset.v === app.buildingSize));
    document.querySelectorAll('#scount button').forEach((b) => b.classList.toggle('active', +b.dataset.v === app.spawnCount));
    app.view.canvas.dataset.tool = app.tool;
  }
  function syncLayers() {
    document.querySelectorAll('[data-layer]').forEach((cb) => { cb.checked = app.layers.has(cb.dataset.layer); });
  }
  function syncSizePanel() {
    document.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('active', b.dataset.size === app.size.preset && Math.abs(Sim.PRESETS[b.dataset.size].r - app.size.r) < 1e-9));
    $('#radius').value = app.size.r;
    $('#radius-v').textContent = app.size.r.toFixed(3);
    const cr = $('#clear-r'); if (cr) cr.textContent = app.size.r.toFixed(2);
  }
  function syncMapSelect() { const m = $('#map'); if (m) m.value = app.scenario; }

  let toastTimer = 0;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------------------------------------------------------------------
  // Chapters
  function applyView(view) {
    if (view.layers) { app.layers = new Set(view.layers); syncLayers(); }
    if (view.tool) setTool(view.tool);
    if (view.size) setSize(view.size);
    if (view.camera) setCamera(...view.camera);
    if (view.probe) {
      const [sx, sy, gx, gy] = view.probe;
      app.probe.s = { x: sx, y: sy }; app.probe.g = { x: gx, y: gy };
      app.probe.cache = null;          // a chapter's probe starts from a fresh plan
      replanProbe();
    }
    app.playback.astar = app.playback.funnel = Infinity;
    app.playback.playing = null;
    if (view.play) { app.playback[view.play] = 0; app.playback.playing = view.play; app.playback.lastT = 0; }
  }

  function runAction(a) {
    const [cmd, arg] = a.split(':');
    if (cmd === 'load') loadScenario(arg);
    else if (cmd === 'demo') DEMOS[arg]();
    else if (cmd === 'size') setSize(arg);
    else if (cmd === 'tool') setTool(arg);
    else if (cmd === 'cache') cacheDemo(arg);
    else if (cmd === 'view') {
      const sec = document.getElementById(arg);
      if (sec) applyView(JSON.parse(sec.dataset.view));
    } else if (cmd === 'layers') { app.layers = new Set(arg.split(',')); syncLayers(); }
    else if (cmd === 'play') {
      app.playback.playing = arg; app.playback[arg] = 0; app.playback.lastT = 0;
      if (!app.layers.has(arg === 'astar' ? 'search' : 'funnel')) { app.layers.add(arg === 'astar' ? 'search' : 'funnel'); syncLayers(); }
    } else if (cmd === 'param') {
      const [k, v] = arg.split('=');
      Sim.params[k] = v === 'true' ? true : v === 'false' ? false : +v;
      const cb = $(`#p-${k}`); if (cb) cb.checked = Sim.params[k];
    }
  }

  // ---------------------------------------------------------------------
  // Storyline: numbered chapter steps in the lab bar, a badge on the map that
  // says whether the sandbox is following the story, and a title card shown
  // when the scene changes to a new chapter.
  const story = { secs: [], active: null, jumping: null, jumpT: 0, cardT: 0 };

  function buildStoryline() {
    const ol = $('#sl-steps'), n = story.secs.length;
    ol.innerHTML = '';
    story.secs.forEach((sec, i) => {
      ol.append(el('li', {}, el('button', {
        class: 'sl-step', title: t('sl.jump', { n: i + 1, title: chapterTitle(sec) }), onclick: () => jumpTo(i),
      }, String(i + 1))));
      let tag = sec.querySelector('.ch-tag');
      if (!tag) { tag = el('p', { class: 'ch-tag' }); sec.prepend(tag); }
      tag.textContent = t('sl.of', { n: i + 1, total: n });
    });
    syncStoryline();
  }

  function syncStoryline() {
    const ai = story.secs.indexOf(story.active);
    document.querySelectorAll('.sl-step').forEach((b, i) => {
      b.classList.toggle('done', i < ai);
      b.classList.toggle('active', i === ai);
    });
    $('#auto-view').checked = app.autoView;
    $('#lab').classList.toggle('free', !app.autoView);
    $('#sb-text').textContent = app.autoView && story.active
      ? t('sl.badge', { n: ai + 1, title: chapterTitle(story.active) }) : t('sl.free');
    $('#sb-action').textContent = t(app.autoView ? 'sl.reset' : 'sl.back');
  }

  function showSceneCard(sec) {
    const i = story.secs.indexOf(sec);
    $('#sc-num').textContent = t('sl.of', { n: i + 1, total: story.secs.length });
    $('#sc-title').textContent = chapterTitle(sec);
    const c = $('#scene-card');
    c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
    clearTimeout(story.cardT);
    story.cardT = setTimeout(() => c.classList.remove('show'), 1700);
  }

  function setActive(sec, applyScene) {
    story.active = sec;
    story.secs.forEach((s) => s.classList.toggle('active', s === sec));
    syncStoryline();
    if (applyScene && app.autoView && sec.dataset.view) {
      applyView(JSON.parse(sec.dataset.view));
      showSceneCard(sec);
    }
  }

  function setFollow(on) {
    app.autoView = on;
    if (on && story.active) setActive(story.active, true);
    else syncStoryline();
  }

  // Clicking a chapter step follows the story and scrolls there; chapters the
  // smooth scroll passes on the way are not applied.
  function jumpTo(i) {
    const sec = story.secs[i];
    app.autoView = true;
    story.jumping = sec;
    clearTimeout(story.jumpT);
    story.jumpT = setTimeout(() => { story.jumping = null; }, 1500);
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActive(sec, true);
  }

  function setupChapters() {
    story.secs = [...document.querySelectorAll('section.chapter')];
    story.active = story.secs[0];
    buildStoryline();
    setActive(story.active, false);
    // The current chapter is the last one whose top has passed a line 32% down
    // the screen; checking on every scroll also handles jumps (End key,
    // scrollbar drags) that skip chapters entirely.
    let queued = false;
    const check = () => {
      queued = false;
      const line = window.innerHeight * 0.32;
      let cur = story.secs[0];
      for (const sec of story.secs) if (sec.getBoundingClientRect().top <= line) cur = sec;
      if (cur === story.active) { if (cur === story.jumping) story.jumping = null; return; }
      if (story.jumping && cur !== story.jumping) return;
      story.jumping = null;
      setActive(cur, true);
    };
    window.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(check); } }, { passive: true });
    $('#sb-action').addEventListener('click', () => setFollow(true));
  }

  // ---------------------------------------------------------------------
  // Layout & loop
  // Split the screen between story and lab. The map is usually limited by the
  // screen height, which would leave empty lab space beside it, so the story
  // takes that space instead. Panel heights depend on the lab width, so rather
  // than a formula we try story widths and keep the one with the biggest map,
  // taking the widest story that costs the map less than 4%. CSS keeps the
  // story text at a readable width and puts any extra into its margins.
  const STORY_MIN = 460, STORY_MAX = 720, LAB_MIN = 600;   // max: compromise between the original 500px column and filling every gap
  function fitLayout() {
    const layout = $('.layout'), wrap = $('#canvas-wrap');
    if (window.innerWidth <= 980) { layout.style.removeProperty('--story-w'); return; }
    const R = app.world.W / app.world.H;
    const mapW = (story) => {
      layout.style.setProperty('--story-w', story + 'px');
      return Math.min(wrap.clientWidth, Math.max(240, wrap.clientHeight) * R);
    };
    const hi = Math.min(STORY_MAX, Math.max(STORY_MIN, window.innerWidth - LAB_MIN)), tries = [];
    for (let st = STORY_MIN; st <= hi; st += 20) tries.push([st, mapW(st)]);
    const maxW = Math.max(...tries.map((x) => x[1]));
    let best = STORY_MIN;
    for (const [st, w] of tries) if (w >= maxW * 0.96) best = st;   // widest story that costs the map < 4%
    layout.style.setProperty('--story-w', best + 'px');
  }

  // The map fits inside #canvas-wrap, which takes whatever height the lab
  // has left after the toolbars and panels, so the whole lab fits one screen.
  function resize() {
    const wrap = $('#canvas-wrap');
    const W = app.world.W, H = app.world.H;
    const s = Math.max(2, Math.min(wrap.clientWidth / W, wrap.clientHeight / H));
    const w = Math.floor(s * W), h = Math.floor(s * H);
    const dpr = window.devicePixelRatio || 1;
    const c = app.view.canvas;
    c.style.width = w + 'px'; c.style.height = h + 'px';
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    app.view.s = w / W; app.view.dpr = dpr;
    const mm = $('#minimap'), mw = Math.round(Math.max(96, Math.min(170, w * 0.22)));
    mm.style.width = mw + 'px'; mm.style.height = Math.round(mw * H / W) + 'px';
    mm.width = Math.round(mw * dpr); mm.height = Math.round(mw * H / W * dpr);
  }

  let hudT = 0;
  function updateHUD(now) {
    if (now - hudT < 200) return;
    hudT = now;
    const m = app.mesh, p = app.debugPlan();
    $('#stat-mesh').textContent = t('stat.meshLine', { v: m.pts.length, t: m.tris.length, w: m.walkable, ms: m.buildMs.toFixed(1) });
    if (p) {
      $('#stat-path').textContent = t('stat.pathLine', {
        src: t(app.probe.plan === p ? 'src.probe' : 'src.unit'), r: p.radius.toFixed(2),
        n: p.search.expanded.length, c: p.search.corridor.length, wp: p.funnel.waypoints.length,
        len: p.funnel.length.toFixed(1), unreach: p.search.reached ? '' : t('stat.unreach'), ms: p.ms.toFixed(2),
      });
    } else {
      $('#stat-path').textContent = t('stat.nopath');
    }
    $('#stat-sim').textContent = t('stat.simLine', { n: app.sim.units.length, sel: app.selection.size, ms: app.stats.tick.toFixed(2) });
    $('#pb-source').textContent = p ? t(app.probe.plan === p ? 'pb.showProbe' : 'pb.showUnit') : t('pb.showNone');
  }

  function updatePlayback(now) {
    const p = app.debugPlan();
    if (p !== app.lastPlan) {
      app.lastPlan = p;
      if (!app.playback.playing) { app.playback.astar = app.playback.funnel = Infinity; }
    }
    const pb = app.playback;
    const interval = pb.playing === 'astar' ? Math.max(60, Math.min(500, 12000 / Math.max(1, maxSteps('astar')))) : 260;
    if (pb.playing && now - pb.lastT > interval) {
      pb.lastT = now;
      const max = maxSteps(pb.playing);
      if (pb[pb.playing] === Infinity || pb[pb.playing] >= max) { pb[pb.playing] = Infinity; pb.playing = null; }
      else pb[pb.playing]++;
    }
    for (const which of ['astar', 'funnel']) {
      const sl = $(`#pb-${which}`), max = maxSteps(which);
      sl.max = max;
      sl.value = pb[which] === Infinity ? max : pb[which];
      $(`#pb-${which}-v`).textContent = `${pb[which] === Infinity ? max : pb[which]} / ${max}`;
    }
    $('#pb-info').textContent = searchInfo(p);
  }

  // One-line description of the A* state at the current step.
  function searchInfo(p) {
    if (!p) return '';
    const ex = p.search.expanded, n = Math.min(ex.length, app.playback.astar);
    if (!ex.length) return p.search.corridor.length === 1 ? t('si.same') : '';
    if (n === 0) return t('si.step0', { n: p.search.startPushes.length });
    const st = ex[n - 1];
    let out = t('si.step', { n, g: st.g.toFixed(1), h: st.h.toFixed(1), f: st.f.toFixed(1) });
    if (st.goal) out += t('si.goal');
    else {
      out += t('si.adds', { n: st.pushed.length });
      if (st.rejected.length) out += t('si.rejects', { n: st.rejected.length });
      out += t('si.end');
    }
    if (n >= ex.length && !p.search.reached) out += t('si.unreach');
    return out;
  }

  let last = performance.now(), acc = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (app.running) {
      acc += dt * app.speed;
      let steps = 0;
      const t0 = performance.now();
      while (acc >= TICK && steps < 8) { Sim.step(app.sim, TICK); acc -= TICK; steps++; }
      if (steps) app.stats.tick = app.stats.tick * 0.9 + 0.1 * (performance.now() - t0) / steps;
    }
    updatePlayback(now);
    NAV.Render.draw(app);
    NAV.Render.drawMinimap(app, $('#minimap'));   // always shown, bottom-left
    updateHUD(now);
    requestAnimationFrame(frame);
  }

  function init() {
    app.view.canvas = $('#view');
    app.view.ctx = app.view.canvas.getContext('2d');
    loadScenario('melee');
    // a starting squad in player 1's main
    const a = Sim.spawn(app.sim, 'marine', { x: 20, y: 8 }, 6);
    const b = Sim.spawn(app.sim, 'zealot', { x: 24, y: 14 }, 3);
    const c = Sim.spawn(app.sim, 'zergling', { x: 20, y: 15 }, 4);
    Sim.spawn(app.sim, 'ultralisk', { x: 18, y: 29 }, 1);
    app.selection = new Set([...a, ...b, ...c].map((u) => u.id));
    buildUI();
    NAV.i18n.apply();
    syncTools(); syncLayers(); syncSizePanel(); syncMapSelect();
    fitLayout(); resize();
    const first = document.querySelector('section.chapter');
    if (first && first.dataset.view) applyView(JSON.parse(first.dataset.view));
    setupChapters();
    requestAnimationFrame(frame);
  }

  window.addEventListener('DOMContentLoaded', init);
})();
