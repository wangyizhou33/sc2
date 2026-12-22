/* icons.js — simple top-down unit glyphs (original drawings, not game art).
 *
 * Each glyph is drawn in a local frame where the unit's footprint radius is 1
 * and the unit faces +x. The footprint disc itself is drawn underneath, so the
 * collision size the pathfinder uses is always visible.
 */
(function () {
  'use strict';
  const DARK = '#0b0f14';

  function ellipse(ctx, x, y, rx, ry, fill) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill();
  }
  function rrect(ctx, x, y, w, h, r, fill) {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill; ctx.fill();
  }
  function line(ctx, x0, y0, x1, y1, w, color) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    ctx.lineWidth = w; ctx.strokeStyle = color; ctx.stroke();
  }

  const GLYPHS = {
    // armoured infantryman: shoulder pads, helmet with visor, rifle
    marine(ctx, c) {
      ellipse(ctx, -0.05, 0.5, 0.3, 0.25, c);
      ellipse(ctx, -0.05, -0.5, 0.3, 0.25, c);
      ellipse(ctx, 0, 0, 0.42, 0.42, '#cfe6ff');
      rrect(ctx, 0.12, -0.2, 0.3, 0.4, 0.08, DARK);
      line(ctx, 0.2, -0.12, 0.36, -0.12, 0.05, '#9ff3ff');
      rrect(ctx, 0.05, 0.36, 0.9, 0.14, 0.04, '#28303a');
      line(ctx, 0.05, 0.43, 0.95, 0.43, 0.04, c);
    },
    // small clawed runner: body, wedge head, two scythes, tail spikes
    zergling(ctx, c) {
      for (const s of [1, -1]) {
        ctx.beginPath(); ctx.moveTo(-0.1, 0.18 * s);
        ctx.quadraticCurveTo(0.3, 0.98 * s, 0.88, 0.5 * s);
        ctx.lineWidth = 0.13; ctx.strokeStyle = '#f0dcff'; ctx.stroke();
        line(ctx, -0.55, 0.1 * s, -0.92, 0.32 * s, 0.09, c);
      }
      ellipse(ctx, -0.15, 0, 0.48, 0.3, c);
      ctx.beginPath(); ctx.moveTo(0.2, -0.22); ctx.lineTo(0.82, 0); ctx.lineTo(0.2, 0.22); ctx.closePath();
      ctx.fillStyle = c; ctx.fill();
      ellipse(ctx, 0.45, -0.08, 0.05, 0.05, '#ffe066');
      ellipse(ctx, 0.45, 0.08, 0.05, 0.05, '#ffe066');
    },
    // armoured warrior with two energy blades
    zealot(ctx, c) {
      for (const s of [1, -1]) {
        line(ctx, 0.12, 0.5 * s, 0.96, 0.64 * s, 0.22, 'rgba(127,227,255,0.35)');
        line(ctx, 0.12, 0.5 * s, 0.96, 0.64 * s, 0.08, '#bff4ff');
      }
      ellipse(ctx, -0.12, 0, 0.3, 0.64, c);
      ellipse(ctx, 0.05, 0, 0.3, 0.3, '#fff1c2');
      line(ctx, -0.25, 0.12, -0.6, 0.22, 0.07, c);
      line(ctx, -0.25, -0.12, -0.6, -0.22, 0.07, c);
      ellipse(ctx, 0.22, 0, 0.07, 0.12, '#7fe3ff');
    },
    // huge armoured beast: plated body, two great curved blades
    ultralisk(ctx, c) {
      for (const s of [1, -1]) {
        ctx.beginPath(); ctx.moveTo(0.25, 0.22 * s);
        ctx.bezierCurveTo(0.55, 0.85 * s, 0.95, 0.8 * s, 1.0, 0.36 * s);
        ctx.quadraticCurveTo(0.72, 0.58 * s, 0.34, 0.12 * s);
        ctx.closePath(); ctx.fillStyle = '#f2e6c9'; ctx.fill();
      }
      ellipse(ctx, -0.12, 0, 0.62, 0.5, c);
      ctx.strokeStyle = 'rgba(11,15,20,0.55)'; ctx.lineWidth = 0.06;
      for (const x of [-0.45, -0.22, 0.01]) {
        ctx.beginPath(); ctx.ellipse(x, 0, 0.12, 0.42, 0, -Math.PI / 2, Math.PI / 2); ctx.stroke();
      }
      ellipse(ctx, 0.45, 0, 0.22, 0.2, c);
      ellipse(ctx, 0.56, 0, 0.06, 0.09, '#ffe066');
    },
    // heavy walker: square chassis, two shoulder cannons
    thor(ctx, c) {
      for (const s of [1, -1]) {
        rrect(ctx, -0.3, s > 0 ? 0.44 : -0.78, 1.15, 0.34, 0.06, '#3a4656');
        line(ctx, 0.3, 0.53 * s, 0.95, 0.53 * s, 0.06, c);
        line(ctx, 0.3, 0.69 * s, 0.95, 0.69 * s, 0.06, c);
      }
      rrect(ctx, -0.52, -0.42, 0.84, 0.84, 0.12, c);
      rrect(ctx, -0.3, -0.24, 0.4, 0.48, 0.06, '#cfe6ff');
      rrect(ctx, 0.14, -0.16, 0.3, 0.32, 0.06, DARK);
      line(ctx, 0.2, -0.08, 0.36, -0.08, 0.05, '#9ff3ff');
    },
  };

  // Draw a unit: footprint disc + glyph, at (x,y) with radius r, facing `heading`.
  function drawUnit(ctx, kind, color, x, y, r, heading, lineW) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    const a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * 0.22; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = a0;
    ctx.lineWidth = lineW; ctx.strokeStyle = color; ctx.stroke();
    ctx.rotate(heading);
    ctx.scale(r, r);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    (GLYPHS[kind] || GLYPHS.marine)(ctx, color);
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
    drawUnit(ctx, kind, color, size / 2, size / 2, size / 2 - 1.5, -Math.PI / 2, 1.2);
    return c;
  }

  window.NAV.Icons = { drawUnit, iconCanvas, GLYPHS };
})();
