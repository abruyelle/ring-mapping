// Carte developpee du PC (onglet Donnees) : meme dessin que l'app Terrain, souris et molette.
// Consulter : un clic choisit un defaut, glisser choisit des anneaux. Outil de releve : clic (point)
// ou glisser (fissure, zone).
import { crackLength, wrapDeg } from '../js/geometry.js';
import { TYPES } from '../js/config.js';
import { drawStrip } from '../js/draw.js';
import { prefs } from '../js/i18n.js';

const AXIS = 76;
const TOP = 34;
const H = 360;

function palette() {
  const s = getComputedStyle(document.documentElement);
  const v = (n) => s.getPropertyValue(n).trim();
  return {
    bg: v('--surface'), fg: v('--fg'), muted: v('--muted'), line: v('--line'), accent: v('--accent'),
    seg: v('--seg'), segB: v('--seg-b'), segLine: v('--seg-line'), ghost: v('--ghost'),
    crack: v('--crack'), zone: v('--zone'), leak: v('--leak'), spall: v('--spall'), lip: v('--lip'), other: v('--other'),
    typeA: v('--type-a'), typeB: v('--type-b'), typeU: v('--line'),
  };
}

export class RingMap {
  /** hooks : { pick(defect | null, ring), place(type, pts), brush?(a, b), hover?(p | null), view?() } */
  constructor(scroller, hooks) {
    this.scroller = scroller;
    this.h = hooks;
    this.spacer = document.createElement('div');
    this.spacer.className = 'spacer';
    this.canvas = document.createElement('canvas');
    this.spacer.append(this.canvas);
    scroller.append(this.spacer);
    this.c = palette();
    this.scale = 4;
    this.tool = 'view';
    this.T = null;
    this.list = [];
    this.sel = null;
    this.draft = null;
    this.band = null; // anneaux choisis [a, b], en vert
    this.brush = null; // glisser en cours : { x, a, b }
    this.hover = null; // pointeur : { x, y, r, d }
    this.noClick = false;
    scroller.addEventListener('scroll', () => this.draw(), { passive: true });
    new ResizeObserver(() => this.resize()).observe(scroller);
    const cv = this.canvas;
    cv.addEventListener('pointerdown', (e) => {
      if (!this.T) return;
      const p = this.pos(e);
      if (this.tool === 'view') {
        if (e.button === 0) this.brush = { x: e.clientX, a: Math.floor(p.r), b: Math.floor(p.r), id: e.pointerId };
        return;
      }
      e.preventDefault();
      if (TYPES[this.tool].line) {
        this.draft = [p];
        cv.setPointerCapture(e.pointerId);
      } else this.h.place(this.tool, [p]);
    });
    cv.addEventListener('pointermove', (e) => {
      if (!this.T) return;
      const p = this.pos(e);
      const b = cv.getBoundingClientRect();
      this.hover = { x: e.clientX - b.left, y: e.clientY - b.top, r: p.r, d: p.d };
      this.h.hover?.(this.hover);
      if (this.brush) {
        if (!this.brush.moved && Math.abs(e.clientX - this.brush.x) > 6) {
          this.brush.moved = true;
          cv.setPointerCapture(this.brush.id);
        }
        if (this.brush.moved) this.brush.b = Math.floor(p.r);
      }
      if (this.draft) this.draft.push(p);
      this.draw();
    });
    cv.addEventListener('pointerleave', () => {
      this.hover = null;
      this.h.hover?.(null);
      this.draw();
    });
    cv.addEventListener('pointerup', () => {
      const br = this.brush;
      this.brush = null;
      if (br?.moved) {
        this.noClick = true;
        this.h.brush?.(Math.min(br.a, br.b), Math.max(br.a, br.b));
        this.draw();
        return;
      }
      const d = this.draft;
      if (!d) return;
      this.draft = null;
      this.draw();
      if (crackLength(d, this.T.layout, this.T.geo.circ) < 0.5) return;
      this.h.place(this.tool, d.filter((_, i) => i % 2 === 0 || i === d.length - 1));
    });
    cv.addEventListener('click', (e) => {
      if (this.noClick) {
        this.noClick = false;
        return;
      }
      if (!this.T || this.tool !== 'view') return;
      const f = this.pick(e);
      this.h.pick(f, Math.floor(this.pos(e).r));
    });
    // Molette : defilement le long du tunnel ; Ctrl + molette : zoom autour du pointeur.
    cv.addEventListener('wheel', (e) => {
      if (!this.T) return;
      e.preventDefault();
      if (e.ctrlKey) {
        const b = cv.getBoundingClientRect();
        const ft = (e.clientX - b.left - AXIS + scroller.scrollLeft) / this.scale;
        this.zoom(this.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15), ft, e.clientX - b.left - AXIS);
      } else scroller.scrollLeft += e.deltaY + e.deltaX;
    }, { passive: false });
  }

  set(T, list) {
    const changed = this.T !== T;
    this.T = T;
    this.list = list;
    this.resize();
    if (changed) this.front();
  }

  zoom(s, ft, px) {
    const at = ft ?? (this.scroller.scrollLeft + (this.scroller.clientWidth - AXIS) / 2) / this.scale;
    const off = px ?? (this.scroller.clientWidth - AXIS) / 2;
    this.scale = Math.max(1, Math.min(14, s));
    this.spacer.style.width = this.T.layout.length * this.scale + AXIS + 'px';
    this.scroller.scrollLeft = at * this.scale - off;
    this.draw();
  }

  resize() {
    if (!this.T) return;
    const w = this.scroller.clientWidth;
    const dpr = window.devicePixelRatio || 1;
    Object.assign(this.canvas.style, { width: w + 'px', height: TOP + H + 6 + 'px' });
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round((TOP + H + 6) * dpr);
    this.spacer.style.width = this.T.layout.length * this.scale + AXIS + 'px';
    this.draw();
  }

  front() {
    const T = this.T;
    this.scroller.scrollLeft = T.lastRing ? T.layout.start[T.lastRing + 1] * this.scale - (this.scroller.clientWidth - AXIS) * 0.75 : 0;
    this.draw();
  }

  center(n) {
    this.scroller.scrollLeft = this.T.layout.start[n] * this.scale - (this.scroller.clientWidth - AXIS) / 2;
    this.draw();
  }

  draw() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.render());
  }

  render() {
    const T = this.T;
    if (!T) return;
    const cv = this.canvas;
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const w = cv.width / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, cv.height / dpr);
    const fromFt = this.scroller.scrollLeft / this.scale;
    drawStrip(ctx, {
      layout: T.layout, rings: T.rings, defects: this.list, geo: T.geo, typeOf: T.typeOf,
      fromFt, toFt: fromFt + (w - AXIS) / this.scale, scale: this.scale, x0: AXIS, top: TOP, H, c: this.c,
      selId: this.sel, draft: this.draft,
    });
    // Anneaux choisis (bande verte) et glisser en cours.
    const L = T.layout;
    const sx = (n) => AXIS + L.start[Math.max(1, Math.min(T.total + 1, n))] * this.scale - this.scroller.scrollLeft;
    const span = this.brush?.moved ? [Math.min(this.brush.a, this.brush.b), Math.max(this.brush.a, this.brush.b)] : this.band;
    if (span) {
      const [xa, xb] = [sx(span[0]), sx(span[1] + 1)];
      ctx.fillStyle = 'rgba(10,138,74,.10)';
      ctx.fillRect(xa, TOP, xb - xa, H);
      ctx.fillStyle = '#0A8A4A';
      ctx.fillRect(xa - 1, TOP, 2, H);
      ctx.fillRect(xb - 1, TOP, 2, H);
    }
    // Reticule et position sous le pointeur.
    const hv = this.hover;
    if (hv && hv.x > AXIS && hv.y > TOP && hv.y < TOP + H) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#14191E';
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(hv.x) + 0.5, TOP);
      ctx.lineTo(Math.round(hv.x) + 0.5, TOP + H);
      ctx.moveTo(AXIS, Math.round(hv.y) + 0.5);
      ctx.lineTo(w, Math.round(hv.y) + 0.5);
      ctx.stroke();
      ctx.restore();
      if (this.label) {
        ctx.font = '600 11px Consolas, monospace';
        const tw = ctx.measureText(this.label).width + 12;
        const lx = hv.x + 10 + tw > w ? hv.x - 10 - tw : hv.x + 10;
        const ly = hv.y + 26 > TOP + H ? hv.y - 26 : hv.y + 8;
        ctx.fillStyle = '#14191E';
        ctx.fillRect(lx, ly, tw, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.label, lx + 6, ly + 9.5);
        ctx.textBaseline = 'alphabetic';
      }
    }
    ctx.fillStyle = this.c.bg;
    ctx.fillRect(0, 0, AXIS, TOP + H + 6);
    ctx.font = '500 11px Consolas, monospace';
    ctx.textAlign = 'left';
    const [left, right] = prefs.lang === 'fr' ? ['Spring G', 'Spring D'] : ['Spring L', 'Spring R'];
    [[0, 'Crown', '12h'], [90, right, '3h'], [180, 'Invert', '6h'], [270, left, '9h'], [360, 'Crown', '12h']].forEach(([d, a, b], i) => {
      const y = TOP + (d / 360) * H + (i === 0 ? 12 : i === 4 ? -16 : 0);
      ctx.fillStyle = this.c.fg;
      ctx.fillText(a, 6, y);
      ctx.fillStyle = this.c.muted;
      ctx.fillText(b, 6, y + 13);
    });
    this.h.view?.();
  }

  /** Anneaux visibles a l'ecran [premier, dernier]. */
  visible() {
    const T = this.T;
    if (!T) return null;
    const from = this.scroller.scrollLeft / this.scale;
    const to = from + (this.scroller.clientWidth - AXIS) / this.scale;
    return [T.layout.ringAtFt(Math.max(0, from)), T.layout.ringAtFt(Math.min(T.layout.length - 0.001, to))];
  }

  pos(e) {
    const b = this.canvas.getBoundingClientRect();
    const L = this.T.layout;
    const ft = (e.clientX - b.left - AXIS + this.scroller.scrollLeft) / this.scale;
    return { r: L.rOf(Math.max(0, Math.min(L.length - 0.001, ft))), d: wrapDeg(Math.max(0, Math.min(1, (e.clientY - b.top - TOP) / H)) * 360) };
  }

  pick(e) {
    const b = this.canvas.getBoundingClientRect();
    const px = e.clientX - b.left;
    const py = e.clientY - b.top;
    const sx = (p) => AXIS + this.T.layout.ftOf(p.r) * this.scale - this.scroller.scrollLeft;
    let best = null;
    let bestD = 14;
    for (const f of this.list) for (const turn of [0, -H, H]) {
      const ys = [];
      f.pts.forEach((p, i) => ys.push(i ? ys[i - 1] + (wrapDeg(p.d - f.pts[i - 1].d) / 360) * H : TOP + ((wrapDeg(p.d - 180) + 180) / 360) * H + turn));
      for (let i = 0; i < f.pts.length; i++) {
        const q = f.pts[i + 1];
        let dist = Math.hypot(sx(f.pts[i]) - px, ys[i] - py);
        if (q) {
          const [ax, ay, bx, by] = [sx(f.pts[i]), ys[i], sx(q), ys[i + 1]];
          const l = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
          const u = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l));
          dist = Math.hypot(ax + u * (bx - ax) - px, ay + u * (by - ay) - py);
        }
        if (dist < bestD) {
          bestD = dist;
          best = f;
        }
      }
    }
    return best;
  }
}
