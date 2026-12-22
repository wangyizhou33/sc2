/* icons.js — cute cartoon unit figures (original drawings, not game art).
 *
 * Each figure is drawn upright in a local frame where the unit's footprint
 * radius is 1 (y points down). Figures face +x and are mirrored when the unit
 * moves left; the exact heading is shown by a small arrow on the footprint
 * ring, which is always drawn so the pathfinder's collision size stays visible.
 * Style: big heads, big eyes, short bodies, thick dark outlines.
 */
(function () {
  'use strict';
  const INK = '#0d1420';      // outline colour
  const OL = 0.085;           // outline width (footprint radius = 1)

  // ---- shape helpers: fill + outline ------------------------------------
  function shape(ctx, build, fill, outline = true) {
    ctx.beginPath(); build(ctx);
    ctx.fillStyle = fill; ctx.fill();
    if (outline) { ctx.lineWidth = OL; ctx.strokeStyle = INK; ctx.stroke(); }
  }
  const ell = (x, y, rx, ry, rot = 0) => (c) => c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  const rr = (x, y, w, h, r) => (c) => c.roundRect(x, y, w, h, r);
  const poly = (...pts) => (c) => { c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); };
  // a stroke with an ink outline (thick dark stroke under a thinner coloured one)
  function inkStroke(ctx, build, color, w) {
    ctx.beginPath(); build(ctx);
    ctx.lineWidth = w + OL * 2; ctx.strokeStyle = INK; ctx.stroke();
    ctx.beginPath(); build(ctx);
    ctx.lineWidth = w; ctx.strokeStyle = color; ctx.stroke();
  }
  // big cartoon eye: white, iris looking forward (+x), highlight
  function eye(ctx, x, y, rx, ry, iris) {
    shape(ctx, ell(x, y, rx, ry), '#ffffff');
    shape(ctx, ell(x + rx * 0.25, y + ry * 0.1, rx * 0.62, ry * 0.68), iris, false);
    shape(ctx, ell(x + rx * 0.32, y + ry * 0.12, rx * 0.3, ry * 0.34), INK, false);
    shape(ctx, ell(x + rx * 0.05, y - ry * 0.3, rx * 0.22, ry * 0.2), '#ffffff', false);
  }
  // glowing eye (visors, protoss): no pupil
  function glowEye(ctx, x, y, rx, ry, color) {
    ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = 6;
    shape(ctx, ell(x, y, rx, ry), color, false);
    ctx.restore();
    shape(ctx, ell(x - rx * 0.25, y - ry * 0.3, rx * 0.3, ry * 0.25), 'rgba(255,255,255,0.9)', false);
  }
  function shade(hex, k) {        // k < 0 darker, k > 0 lighter
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }

  const FIGURES = {
    // chubby clawed critter: round body, two sickle arms raised, big yellow eyes
    zergling(ctx, c) {
      const dark = shade(c, -0.35), light = shade(c, 0.55);
      shape(ctx, ell(-0.3, 0.74, 0.2, 0.11), dark);
      shape(ctx, ell(0.32, 0.74, 0.2, 0.11), dark);
      // two sickle blades: thick at the shoulder, curving up and forward to a point
      for (const bx of [-0.4, 0.3]) {
        shape(ctx, (k) => {
          k.moveTo(bx - 0.1, 0.02);
          k.quadraticCurveTo(bx - 0.3, -0.72, bx + 0.42, -0.92);
          k.quadraticCurveTo(bx - 0.05, -0.6, bx + 0.12, 0.0);
          k.closePath();
        }, '#fff0d6');
      }
      for (const x of [-0.42, -0.2]) shape(ctx, poly(x - 0.1, -0.36, x, -0.62, x + 0.1, -0.38), dark);
      shape(ctx, ell(0, 0.16, 0.64, 0.58), c);
      shape(ctx, ell(0.1, 0.4, 0.34, 0.22), light, false);
      eye(ctx, 0.06, 0.0, 0.17, 0.2, '#ffcf33');
      eye(ctx, 0.42, 0.0, 0.17, 0.2, '#ffcf33');
      ctx.beginPath(); ctx.moveTo(0.12, 0.3); ctx.quadraticCurveTo(0.27, 0.42, 0.44, 0.3);
      ctx.lineWidth = OL; ctx.strokeStyle = INK; ctx.stroke();
      shape(ctx, poly(0.18, 0.33, 0.22, 0.43, 0.26, 0.35), '#ffffff', false);
      shape(ctx, poly(0.32, 0.35, 0.36, 0.44, 0.4, 0.33), '#ffffff', false);
    },
    // little armoured soldier: round helmet with a visor, chunky shoulder pads, rifle
    marine(ctx, c) {
      const dark = shade(c, -0.4), light = shade(c, 0.45);
      shape(ctx, rr(-0.3, 0.5, 0.24, 0.36, 0.08), '#3a4656');
      shape(ctx, rr(0.06, 0.5, 0.24, 0.36, 0.08), '#3a4656');
      shape(ctx, rr(-0.42, 0.06, 0.84, 0.56, 0.2), c);
      shape(ctx, rr(-0.18, 0.2, 0.36, 0.2, 0.06), light, false);
      shape(ctx, ell(-0.52, 0.1, 0.27, 0.22), c);
      shape(ctx, rr(-0.05, 0.28, 1.0, 0.15, 0.05), '#4a5566');
      shape(ctx, rr(0.6, 0.2, 0.14, 0.12, 0.03), '#4a5566');
      shape(ctx, ell(0.5, 0.1, 0.27, 0.22), c);
      shape(ctx, ell(0, -0.36, 0.52, 0.48), c);
      shape(ctx, ell(-0.18, -0.58, 0.16, 0.09, -0.4), light, false);
      shape(ctx, rr(-0.1, -0.52, 0.58, 0.32, 0.14), '#16263a');
      glowEye(ctx, 0.08, -0.36, 0.07, 0.09, '#9ff3ff');
      glowEye(ctx, 0.3, -0.36, 0.07, 0.09, '#9ff3ff');
      inkStroke(ctx, (k) => { k.moveTo(-0.32, -0.74); k.lineTo(-0.42, -0.98); }, dark, 0.05);
    },
    // golden knight: round head with a gold crest, glowing eyes, two energy blades
    zealot(ctx, c) {
      const dark = shade(c, -0.45), light = shade(c, 0.5);
      for (const [x0, y0, x1, y1] of [[-0.48, 0.32, -0.98, -0.3], [0.5, 0.32, 1.02, -0.32]]) {
        ctx.save(); ctx.shadowColor = '#7fe3ff'; ctx.shadowBlur = 8;
        inkStroke(ctx, (k) => { k.moveTo(x0, y0); k.lineTo(x1, y1); }, '#bff4ff', 0.12);
        ctx.restore();
      }
      shape(ctx, rr(-0.28, 0.52, 0.22, 0.34, 0.08), dark);
      shape(ctx, rr(0.06, 0.52, 0.22, 0.34, 0.08), dark);
      shape(ctx, poly(-0.4, 0.06, 0.4, 0.06, 0.3, 0.64, -0.3, 0.64), c);
      shape(ctx, ell(0, 0.3, 0.12, 0.12), '#7fe3ff');
      shape(ctx, ell(-0.48, 0.24, 0.13, 0.13), c);
      shape(ctx, ell(0.5, 0.24, 0.13, 0.13), c);
      shape(ctx, ell(-0.36, 0.1, 0.24, 0.17), light);
      shape(ctx, ell(0.36, 0.1, 0.24, 0.17), light);
      shape(ctx, ell(0.02, -0.38, 0.46, 0.44), '#cfc6dc');
      shape(ctx, (k) => { k.ellipse(0.02, -0.38, 0.46, 0.44, 0, Math.PI * 1.05, Math.PI * 1.95); k.closePath(); }, c);
      shape(ctx, poly(-0.06, -0.8, 0.02, -1.0, 0.1, -0.8), c);
      glowEye(ctx, 0.0, -0.36, 0.1, 0.13, '#5fe6ff');
      glowEye(ctx, 0.28, -0.36, 0.1, 0.13, '#5fe6ff');
    },
    // big grumpy beast: plated round body, two great curved horn-blades, sleepy eyes
    ultralisk(ctx, c) {
      const dark = shade(c, -0.4), light = shade(c, 0.5);
      for (const x of [-0.62, -0.28, 0.12, 0.46]) shape(ctx, rr(x, 0.55, 0.2, 0.32, 0.08), dark);
      for (const [bx, tip] of [[-0.25, -0.15], [0.12, 0.42]]) {
        shape(ctx, (k) => {
          k.moveTo(bx - 0.12, -0.15);
          k.quadraticCurveTo(bx - 0.25, -0.95, tip + 0.35, -1.0);
          k.quadraticCurveTo(bx + 0.05, -0.72, bx + 0.12, -0.12);
          k.closePath();
        }, '#fff0d6');
      }
      shape(ctx, ell(-0.08, 0.2, 0.86, 0.6), c);
      ctx.lineWidth = OL; ctx.strokeStyle = dark;
      for (const x of [-0.6, -0.36, -0.12]) { ctx.beginPath(); ctx.ellipse(x, 0.12, 0.12, 0.42, 0, -Math.PI / 2, Math.PI / 2); ctx.stroke(); }
      shape(ctx, ell(0.5, 0.24, 0.4, 0.36), light);
      eye(ctx, 0.4, 0.14, 0.11, 0.12, '#ffcf33');
      eye(ctx, 0.66, 0.14, 0.11, 0.12, '#ffcf33');
      shape(ctx, (k) => { k.ellipse(0.4, 0.14, 0.12, 0.13, 0, Math.PI, Math.PI * 2); k.closePath(); }, dark);   // sleepy lids
      shape(ctx, (k) => { k.ellipse(0.66, 0.14, 0.12, 0.13, 0, Math.PI, Math.PI * 2); k.closePath(); }, dark);
      shape(ctx, poly(0.46, 0.4, 0.5, 0.5, 0.54, 0.4), '#ffffff', false);
      shape(ctx, poly(0.62, 0.4, 0.66, 0.5, 0.7, 0.4), '#ffffff', false);
    },
    // chunky walker robot: boxy body, round cockpit with eyes, two shoulder cannons
    thor(ctx, c) {
      const dark = shade(c, -0.45), light = shade(c, 0.45);
      shape(ctx, rr(-0.46, 0.44, 0.3, 0.38, 0.08), '#3a4656');
      shape(ctx, rr(0.16, 0.44, 0.3, 0.38, 0.08), '#3a4656');
      shape(ctx, rr(-0.56, 0.78, 0.5, 0.14, 0.06), '#2a3442');
      shape(ctx, rr(0.06, 0.78, 0.5, 0.14, 0.06), '#2a3442');
      for (const x of [-0.95, 0.38]) {
        shape(ctx, rr(x, -0.74, 0.58, 0.36, 0.08), '#4a5566');
        shape(ctx, rr(x + 0.5, -0.7, 0.36, 0.1, 0.03), '#5d697a');
        shape(ctx, rr(x + 0.5, -0.54, 0.36, 0.1, 0.03), '#5d697a');
      }
      shape(ctx, rr(-0.6, -0.42, 1.2, 0.9, 0.22), c);
      shape(ctx, rr(-0.46, 0.2, 0.92, 0.12, 0.05), dark, false);
      shape(ctx, ell(-0.36, -0.28, 0.12, 0.07, -0.3), light, false);
      shape(ctx, ell(0.12, -0.04, 0.3, 0.27), '#16263a');
      glowEye(ctx, 0.02, -0.05, 0.07, 0.1, '#9ff3ff');
      glowEye(ctx, 0.24, -0.05, 0.07, 0.1, '#9ff3ff');
      inkStroke(ctx, (k) => { k.moveTo(-0.3, -0.42); k.lineTo(-0.36, -0.62); }, dark, 0.05);
    },
  };

  // Draw a unit: footprint disc + heading arrow + upright figure.
  function drawUnit(ctx, kind, color, x, y, r, heading, lineW) {
    ctx.save();
    ctx.translate(x, y);
    // footprint (the collision disc the pathfinder uses)
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    const a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * 0.2; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = a0;
    ctx.lineWidth = lineW; ctx.strokeStyle = color; ctx.stroke();
    // heading arrow on the ring
    const hx = Math.cos(heading), hy = Math.sin(heading);
    ctx.beginPath();
    ctx.moveTo(hx * r * 1.28, hy * r * 1.28);
    ctx.lineTo(hx * r * 0.98 - hy * r * 0.2, hy * r * 0.98 + hx * r * 0.2);
    ctx.lineTo(hx * r * 0.98 + hy * r * 0.2, hy * r * 0.98 - hx * r * 0.2);
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    // figure: upright, mirrored when moving left
    const flip = hx < -0.2 ? -1 : 1;
    ctx.scale(r * 0.92 * flip, r * 0.92);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    (FIGURES[kind] || FIGURES.marine)(ctx, color);
    ctx.restore();
  }

  // Small canvas for UI chips.
  function iconCanvas(kind, color, size) {
    const dpr = window.devicePixelRatio || 1;
    const c = document.createElement('canvas');
    c.width = c.height = Math.round(size * dpr);
    c.style.width = c.style.height = size + 'px';
    c.className = 'unit-icon';
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    // chips show the figure only, a little larger, without the footprint ring
    ctx.translate(size / 2, size / 2 + size * 0.03);
    const s = size * 0.42;
    ctx.scale(s, s);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    FIGURES[kind](ctx, color);
    return c;
  }

  window.NAV.Icons = { drawUnit, iconCanvas, FIGURES };
})();
