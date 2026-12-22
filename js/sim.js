/* sim.js — units and local steering.
 *
 * Global path: each unit gets its own waypoint list from NAV.plan (its own radius).
 * Local steering, every tick (boids-style, Reynolds 1987):
 *   follow      — head for the next waypoint, slow down on the final approach
 *   separation  — moving units ease away from neighbours they are crowding
 *   avoidance   — look ahead `horizon` seconds; if a collision is predicted,
 *                 steer sideways away from the predicted contact point
 * Then hard collision resolution:
 *   unit vs unit — overlap is split by push priority (moving units push idle
 *                  allies of the same priority; bigger priority pushes smaller)
 *   unit vs wall — pushed back out of obstacle edges
 * Arrival: a unit stops at its goal, or when it touches a group-mate that has
 * already arrived (so a group settles around the click instead of fighting for
 * one point). Units that make no progress re-plan their path.
 *
 * The force weights and the arrival/stuck rules are this reconstruction's
 * choices; Blizzard has not published theirs.
 */
(function () {
  'use strict';
  const G = window.NAV.G;
  const Mesh = window.NAV.Mesh;

  // Five unit types named after well-known StarCraft II units. Radii and speeds
  // approximate the game's values (base speed on Faster, no upgrades); push
  // priorities and accelerations are this sandbox's choices.
  const PRESETS = {
    zergling:  { name: 'Zergling',  faction: 'Zerg',    r: 0.375, speed: 4.13, accel: 40, prio: 1, color: '#c58bff' },
    marine:    { name: 'Marine',    faction: 'Terran',  r: 0.375, speed: 3.15, accel: 30, prio: 1, color: '#6cb6ff' },
    zealot:    { name: 'Zealot',    faction: 'Protoss', r: 0.5,   speed: 3.15, accel: 28, prio: 1, color: '#ffd166' },
    ultralisk: { name: 'Ultralisk', faction: 'Zerg',    r: 1.0,   speed: 4.13, accel: 14, prio: 2, color: '#c58bff' },
    thor:      { name: 'Thor',      faction: 'Terran',  r: 1.25,  speed: 2.62, accel: 10, prio: 3, color: '#6cb6ff' },
  };

  const params = {
    separation: true, avoidance: true, pushing: true, arrival: true,
    wSep: 1.0, wAvoid: 1.2, horizon: 1.0, sepMargin: 0.3,
  };

  let nextId = 1, nextOrder = 1;

  function makeUnit(preset, x, y, r) {
    const p = PRESETS[preset];
    return {
      id: nextId++, preset, x, y, vx: 0, vy: 0,
      r: r || p.r, speed: p.speed, accel: p.accel, prio: p.prio, color: p.color,
      state: 'idle', path: [], wi: 0, goal: null, order: 0, arrived: false, groupR: 0,
      plan: null, forces: { follow: null, sep: null, avoid: null }, pushedT: 0,
      stuckT: 0, lastPos: { x, y }, repaths: 0, heading: Math.PI / 2,
    };
  }

  // Issue a move order to a set of units.
  function order(sim, units, target, keepFormation) {
    if (!units.length) return;
    const ord = nextOrder++;
    let cx = 0, cy = 0, area = 0;
    for (const u of units) { cx += u.x; cy += u.y; area += (u.r + 0.1) * (u.r + 0.1); }
    cx /= units.length; cy /= units.length;
    const groupR = Math.sqrt(area) * 1.25;
    for (const u of units) {
      let goal = { x: target.x, y: target.y };
      if (keepFormation && units.length > 1) {
        const g2 = { x: target.x + (u.x - cx), y: target.y + (u.y - cy) };
        if (Mesh.locate(sim.mesh, g2) >= 0) goal = g2;
      }
      u.order = ord; u.groupR = keepFormation ? 0 : groupR;
      u.goal = goal; u.arrived = false; u.repaths = 0;
      replan(sim, u);
    }
  }

  function replan(sim, u) {
    const plan = window.NAV.plan(sim.mesh, { x: u.x, y: u.y }, u.goal, u.r);
    u.plan = plan;
    u.path = plan.waypoints.slice(1);
    u.wi = 0;
    u.state = u.path.length ? 'move' : 'idle';
    u.stuckT = 0; u.lastPos = { x: u.x, y: u.y };
  }

  function stop(u, arrived) {
    u.state = 'idle'; u.path = []; u.wi = 0; u.arrived = !!arrived;
  }

  // Uniform grid for neighbour queries (keeps steering near O(n)).
  const CELL = 2;
  function buildGrid(U) {
    const g = new Map();
    for (let i = 0; i < U.length; i++) {
      const k = ((U[i].x / CELL) | 0) * 4096 + ((U[i].y / CELL) | 0);
      let a = g.get(k);
      if (!a) g.set(k, (a = []));
      a.push(i);
    }
    return g;
  }
  function near(g, x, y, rad) {
    const out = [];
    const x0 = Math.max(0, ((x - rad) / CELL) | 0), x1 = ((x + rad) / CELL) | 0;
    const y0 = Math.max(0, ((y - rad) / CELL) | 0), y1 = ((y + rad) / CELL) | 0;
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const a = g.get(cx * 4096 + cy);
        if (a) for (let k = 0; k < a.length; k++) out.push(a[k]);
      }
    }
    return out;
  }
  const MAX_R = 1.25;

  function step(sim, dt) {
    const U = sim.units, n = U.length;
    const pr = params;
    let grid = buildGrid(U);

    // ---- steering ----------------------------------------------------
    for (let i = 0; i < n; i++) {
      const u = U[i];
      u.forces.follow = u.forces.sep = u.forces.avoid = null;
      let dvx = 0, dvy = 0;
      if (u.state === 'move') {
        // advance waypoints
        while (u.wi < u.path.length - 1 &&
               G.dist(u, u.path[u.wi]) < Math.max(0.35, u.r * 0.6)) u.wi++;
        const tgt = u.path[u.wi];
        const to = G.sub(tgt, u), d = G.len(to);
        const last = u.wi === u.path.length - 1;
        if (last && d < 0.12) { stop(u, true); }
        else {
          const sp = last ? u.speed * Math.min(1, d / 1.2) : u.speed;
          const f = G.mul(G.norm(to), Math.max(sp, 0.4));
          u.forces.follow = f;
          dvx += f.x; dvy += f.y;

          let sx = 0, sy = 0, ax = 0, ay = 0;
          const rad = pr.avoidance ? u.speed * 2 * pr.horizon + u.r + MAX_R : u.r + MAX_R + pr.sepMargin;
          for (const j of near(grid, u.x, u.y, rad)) {
            if (j === i) continue;
            const o = U[j];
            const dx = u.x - o.x, dy = u.y - o.y;
            const dd = Math.hypot(dx, dy);
            // separation
            const R = u.r + o.r + pr.sepMargin;
            if (pr.separation && dd < R && dd > 1e-6) {
              const k = (R - dd) / R;
              sx += dx / dd * k; sy += dy / dd * k;
            }
            // predictive avoidance within the look-ahead horizon
            if (pr.avoidance) {
              if (pr.pushing && o.state === 'idle' && o.prio <= u.prio) continue; // will be pushed instead
              if (dd > (u.speed + 4) * pr.horizon + u.r + o.r) continue;
              const px = -dx, py = -dy;                 // o relative to u
              const rvx = o.vx - u.vx, rvy = o.vy - u.vy;
              const rv2 = rvx * rvx + rvy * rvy;
              if (rv2 < 1e-6) continue;
              const t = -(px * rvx + py * rvy) / rv2;
              if (t <= 0 || t > pr.horizon) continue;
              const cx = px + rvx * t, cy = py + rvy * t;
              const cd = Math.hypot(cx, cy), RR = u.r + o.r + 0.15;
              if (cd >= RR) continue;
              let awx, awy;
              if (cd > 1e-6) { awx = -cx / cd; awy = -cy / cd; }
              else { const hn = G.norm({ x: u.vx, y: u.vy }); awx = hn.y; awy = -hn.x; }
              const s = (1 - t / pr.horizon) * (RR - cd) / RR;
              ax += awx * s; ay += awy * s;
            }
          }
          if (sx || sy) {
            const f2 = { x: sx * u.speed * pr.wSep, y: sy * u.speed * pr.wSep };
            u.forces.sep = f2; dvx += f2.x; dvy += f2.y;
          }
          if (ax || ay) {
            const f3 = { x: ax * u.speed * pr.wAvoid * 2, y: ay * u.speed * pr.wAvoid * 2 };
            u.forces.avoid = f3; dvx += f3.x; dvy += f3.y;
          }
          const dl = Math.hypot(dvx, dvy);
          if (dl > u.speed) { dvx *= u.speed / dl; dvy *= u.speed / dl; }
        }
      }
      // accelerate toward the desired velocity
      let ex = dvx - u.vx, ey = dvy - u.vy;
      const el = Math.hypot(ex, ey), amax = u.accel * dt;
      if (el > amax) { ex *= amax / el; ey *= amax / el; }
      u.vx += ex; u.vy += ey;
    }

    // ---- integrate -----------------------------------------------------
    for (const u of U) {
      u.px = u.x; u.py = u.y;
      u.x += u.vx * dt; u.y += u.vy * dt;
      if (u.vx * u.vx + u.vy * u.vy > 0.01) u.heading = Math.atan2(u.vy, u.vx);
      if (u.pushedT > 0) u.pushedT -= dt;
    }

    // ---- collisions ----------------------------------------------------
    for (const u of U) u.pinned = false;
    for (let iter = 0; iter < 4; iter++) {
      grid = buildGrid(U);
      for (let i = 0; i < n; i++) {
        const a = U[i];
        for (const j of near(grid, a.x, a.y, a.r + MAX_R)) {
          if (j <= i) continue;
          const b = U[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const R = a.r + b.r;
          if (Math.abs(dx) > R || Math.abs(dy) > R) continue;
          const d = Math.hypot(dx, dy);
          if (d >= R) continue;
          const nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
          const ov = R - d;
          let wa, wb;
          const ea = pr.pushing ? a.prio * 2 + (a.state === 'move' ? 1 : 0) : 0;
          const eb = pr.pushing ? b.prio * 2 + (b.state === 'move' ? 1 : 0) : 0;
          if (pr.pushing) {
            if (ea > eb) { wa = 0; wb = 1; } else if (eb > ea) { wa = 1; wb = 0; } else { wa = wb = 0.5; }
          } else {
            const am = a.state === 'move', bm = b.state === 'move';
            if (am && !bm) { wa = 1; wb = 0; } else if (bm && !am) { wa = 0; wb = 1; } else { wa = wb = 0.5; }
          }
          // a unit pinned against a wall cannot be shoved further; the other one yields
          if (b.pinned && !a.pinned && wb > 0.5) { wa = 1; wb = 0; }
          else if (a.pinned && !b.pinned && wa > 0.5) { wa = 0; wb = 1; }
          a.x -= nx * ov * wa; a.y -= ny * ov * wa;
          b.x += nx * ov * wb; b.y += ny * ov * wb;
          if (wb > 0.6 && b.state === 'idle') b.pushedT = 0.25;
          if (wa > 0.6 && a.state === 'idle') a.pushedT = 0.25;

          // arrival chaining
          if (pr.arrival && iter === 0) {
            chainArrive(a, b); chainArrive(b, a);
          }
        }
      }
      for (const u of U) collideWalls(sim, u);
    }

    for (const u of U) if (u.pinned && Mesh.locate(sim.mesh, u) < 0) eject(sim, u);

    // ---- bookkeeping: velocity from actual motion, stuck detection ------
    for (const u of U) {
      if (u.state !== 'move') { u.vx *= 0.5; u.vy *= 0.5; continue; }
      u.stuckT += dt;
      if (u.stuckT > 0.8) {
        const moved = G.dist(u, u.lastPos);
        const dGoal = G.dist(u, u.goal);
        if (moved < 0.25 * u.speed * 0.8) {
          u.repaths++;
          if (dGoal < Math.max(u.groupR, u.r * 2) + u.r || u.repaths > 20) stop(u, true);
          else replan(sim, u);
        } else {
          u.repaths = Math.max(0, u.repaths - 1);
        }
        u.stuckT = 0; u.lastPos = { x: u.x, y: u.y };
      }
    }
  }

  function chainArrive(u, o) {
    if (u.state !== 'move' || o.state !== 'idle' || !o.arrived || o.order !== u.order) return;
    if (!u.groupR) return;
    if (u.wi !== u.path.length - 1) return;
    if (G.dist(u, u.goal) < u.groupR + u.r) stop(u, true);
  }

  // Walls bucketed by grid cell (each wall is listed in every cell its
  // bounding box, grown by the largest unit radius, touches). Cached per mesh.
  function wallGrid(mesh) {
    if (mesh._wallGrid) return mesh._wallGrid;
    const g = new Map();
    mesh.walls.forEach(([a, b], k) => {
      const x0 = Math.max(0, ((Math.min(a.x, b.x) - MAX_R) / CELL) | 0);
      const x1 = ((Math.max(a.x, b.x) + MAX_R) / CELL) | 0;
      const y0 = Math.max(0, ((Math.min(a.y, b.y) - MAX_R) / CELL) | 0);
      const y1 = ((Math.max(a.y, b.y) + MAX_R) / CELL) | 0;
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const key = cx * 4096 + cy;
          let arr = g.get(key);
          if (!arr) g.set(key, (arr = []));
          arr.push(k);
        }
      }
    });
    return (mesh._wallGrid = g);
  }

  function collideWalls(sim, u) {
    const walls = sim.mesh.walls;
    const cand = wallGrid(sim.mesh).get(((u.x / CELL) | 0) * 4096 + ((u.y / CELL) | 0));
    if (cand) for (let c = 0; c < cand.length; c++) {
      const k = cand[c];
      const a = walls[k][0], b = walls[k][1];
      if (Math.min(a.x, b.x) - u.r > u.x || Math.max(a.x, b.x) + u.r < u.x ||
          Math.min(a.y, b.y) - u.r > u.y || Math.max(a.y, b.y) + u.r < u.y) continue;
      const q = G.closestOnSeg(u, a, b);
      const dx = u.x - q.x, dy = u.y - q.y, d = Math.hypot(dx, dy);
      if (d < u.r && d > 1e-9) {
        u.x = q.x + dx / d * u.r; u.y = q.y + dy / d * u.r;
        u.pinned = true;
      }
    }
    const W = sim.world.W, H = sim.world.H;
    u.x = Math.min(W - u.r, Math.max(u.r, u.x));
    u.y = Math.min(H - u.r, Math.max(u.r, u.y));
  }

  // Move a unit whose centre is inside an obstacle back onto walkable ground.
  function eject(sim, u) {
    const q = Mesh.nearestWalkable(sim.mesh, u);
    if (q.t < 0) return;
    const c = sim.mesh.tris[q.t].c;
    const dir = G.norm(G.sub(c, q.p));
    const push = Math.min(u.r, G.dist(q.p, c));
    u.x = q.p.x + dir.x * push;
    u.y = q.p.y + dir.y * push;
    u.vx = u.vy = 0;
  }

  // After the mesh changes: move units out of new obstacles, re-plan movers.
  function onMeshChanged(sim) {
    for (const u of sim.units) {
      if (Mesh.locate(sim.mesh, u) < 0) eject(sim, u);
      collideWalls(sim, u);
      if (u.state === 'move') replan(sim, u);
    }
  }

  function spawn(sim, preset, at, count, r) {
    const out = [];
    const rr = r || PRESETS[preset].r;
    const gap = rr * 2 + 0.1;
    let placed = 0, ring = 0;
    while (placed < count && ring < 20) {
      const slots = ring === 0 ? 1 : Math.floor(2 * Math.PI * ring);
      for (let s = 0; s < slots && placed < count; s++) {
        const ang = (s / slots) * Math.PI * 2;
        const p = { x: at.x + Math.cos(ang) * ring * gap, y: at.y + Math.sin(ang) * ring * gap };
        if (p.x < rr || p.y < rr || p.x > sim.world.W - rr || p.y > sim.world.H - rr) continue;
        if (Mesh.locate(sim.mesh, p) < 0) continue;
        let clear = true;
        for (const w of sim.mesh.walls) if (G.distSeg(p, w[0], w[1]) < rr) { clear = false; break; }
        if (!clear) continue;
        for (const o of sim.units) if (G.dist(p, o) < o.r + rr) { clear = false; break; }
        if (!clear) continue;
        const u = makeUnit(preset, p.x, p.y, rr);
        sim.units.push(u); out.push(u); placed++;
      }
      ring++;
    }
    return out;
  }

  window.NAV.Sim = { PRESETS, params, order, step, spawn, replan, stop, onMeshChanged, collideWalls };
})();
