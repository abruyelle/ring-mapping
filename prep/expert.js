// Vue experte de l'onglet Donnees : zones de l'ecran a ouvrir ou fermer, listes de selection liees
// (facon Qlik), vue d'ensemble du tunnel, mini-graphiques cliquables et encart 3D synchronise.
import { STATUS, TYPES } from '../js/config.js';
import { t as tr } from '../js/i18n.js';
import { QC_LEVELS, qcCheck, qcOn } from '../js/qc.js';
import { drawStrip } from '../js/draw.js';
import { ringSpan } from '../js/report.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mod = (a, n) => ((a % n) + n) % n;
export const DATA_INK = '#0B5CAD'; // une seule teinte pour les donnees des graphiques
export const PICK = '#0A8A4A'; // selection (listes, bande sur la carte)
const MUTED = '#5C656D';
const GRID = '#E3E6E8';

// --- Zones de l'ecran ------------------------------------------------------------------
export const VIEWS = ['filters', 'overview', 'map', 'v3d', 'charts', 'table', 'detail', 'entry'];
const KEY = 'rm-prep-views';

export function loadViews() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    saved = {};
  }
  return Object.fromEntries(VIEWS.map((k) => [k, saved[k] ?? true]));
}

export function saveViews(v) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    // stockage plein ou interdit : la disposition ne sera simplement pas gardee
  }
}

// --- Position horaire ----------------------------------------------------------------------
/** 200 -> "6h40" : position depuis la crown, sens horaire, a la minute pres. */
export function clockText(deg) {
  const v = mod(deg, 360);
  let h = Math.floor(v / 30);
  let m = Math.round((v - h * 30) * 2);
  if (m === 60) {
    h += 1;
    m = 0;
  }
  h %= 12;
  return `${h || 12}h${String(m).padStart(2, '0')}`;
}

// --- Listes de selection ----------------------------------------------------------------
// Pour chaque champ : valeurs, libelles et nombre de defauts avec les autres filtres.
export const FIELDS = ['stat', 'g', 'type', 'ver', 'by', 'qc'];

// Tunnel affiche : l'etat du controle des reparations (option du projet) en depend.
let QC_T = null;
export const setQcTunnel = (T) => (QC_T = T);

export function valuesOf(field, T) {
  if (field === 'stat') return STATUS;
  if (field === 'g') return [1, 2, 3];
  if (field === 'type') return Object.keys(TYPES);
  if (field === 'ver') return ['todo', 'ok'];
  if (field === 'qc') return qcOn(T) ? QC_LEVELS : [];
  return [...new Set(T.defects.map((f) => f.by).filter(Boolean))].sort();
}

export const valueOfDefect = {
  stat: (f) => f.stat,
  g: (f) => f.g,
  type: (f) => f.type,
  ver: (f) => (f.verified ? 'ok' : 'todo'),
  by: (f) => f.by,
  qc: (f) => qcCheck(f, QC_T).level,
};

const labelOf = (field, v) => (field === 'stat' ? tr('st.' + v) : field === 'g' ? tr('sev.' + v) : field === 'type' ? tr('tool.' + v)
  : field === 'ver' ? tr(v === 'ok' ? 'dt.ok' : 'dt.todo') : field === 'qc' ? tr('q.l.' + v) : v);

/** Etat de chaque valeur : choisie (verte), possible (blanche) ou exclue (grise, aucun defaut). */
export function listState(field, values, chosen, pool) {
  const get = valueOfDefect[field];
  return values.map((v) => {
    const n = pool.filter((f) => get(f) === v).length;
    return { v, n, state: chosen.includes(v) ? 'on' : n ? 'ok' : 'off' };
  });
}

export function listsHtml(T, F, poolOf) {
  return FIELDS.map((field) => {
    const values = valuesOf(field, T);
    if (!values.length) return '';
    const items = listState(field, values, F[field], poolOf(field));
    const sym = (v) => (field === 'type' ? `<i class="dot" style="background:var(--${v})"></i>` : field === 'g' ? `<i class="xp-sev g${v}"></i>` : '');
    return `<section class="xp-list"><h3>${tr('xp.f.' + field)}${F[field].length ? ` <button type="button" class="xp-clear" data-clear="${field}">${tr('xp.clear')}</button>` : ''}</h3>
      ${items.map((it) => `<button type="button" class="xp-item ${it.state}" data-f="${field}" data-v="${esc(it.v)}" aria-pressed="${it.state === 'on'}">${sym(it.v)}<span>${esc(labelOf(field, it.v))}</span><b>${it.n}</b></button>`).join('')}</section>`;
  }).join('');
}

/** Pastilles des filtres actifs, chacune avec sa croix. */
export function chipsHtml(F) {
  const chips = [];
  for (const field of FIELDS) {
    if (F[field].length) chips.push([field, tr('xp.f.' + field), F[field].map((v) => labelOf(field, v)).join(', ')]);
  }
  if (F.r1 || F.r2) chips.push(['rings', tr('xp.rings'), `${F.r1 || 1} – ${F.r2 || '…'}`]);
  if (F.from || F.to) chips.push(['dates', tr('xp.dates'), `${F.from || '…'} – ${F.to || '…'}`]);
  if (F.q) chips.push(['q', tr('xp.text'), F.q]);
  if (F.dup) chips.push(['dup', tr('dt.dupOnly'), '']);
  return chips.length ? chips.map(([k, a, b]) => `<button type="button" class="xp-chip" data-chip="${k}" title="${esc(tr('xp.remove'))}"><span>${esc(a)}</span>${b ? `<b>${esc(b)}</b>` : ''}<i aria-hidden="true">×</i></button>`).join('')
    : `<span class="empty small">${tr('xp.none')}</span>`;
}

// --- Vue d'ensemble du tunnel --------------------------------------------------------------
/** Densite des defauts le long du tunnel, fenetre de la carte et bande choisie. */
export function drawOverview(cv, T, all, list, view, band) {
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
  if (cv.height !== Math.round(h * dpr)) cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const N = T.total;
  const plotH = h - 16;
  const X = (r) => ((r - 1) / N) * w;
  // Partie construite.
  if (T.lastRing) {
    ctx.fillStyle = '#EEF3F8';
    ctx.fillRect(0, 0, X(T.lastRing + 1), plotH);
  }
  const bins = Math.max(1, Math.min(N, Math.floor(w / 3)));
  const per = N / bins;
  const count = (arr) => {
    const c = new Array(bins).fill(0);
    for (const f of arr) c[Math.min(bins - 1, Math.floor((ringSpan(f)[0] - 1) / per))]++;
    return c;
  };
  const ca = count(all);
  const cl = count(list);
  const max = Math.max(1, ...ca);
  const bw = w / bins;
  ctx.fillStyle = '#C9CED2';
  ca.forEach((n, i) => n && ctx.fillRect(i * bw, plotH - (n / max) * (plotH - 4), Math.max(1, bw - 1), (n / max) * (plotH - 4)));
  ctx.fillStyle = DATA_INK;
  cl.forEach((n, i) => n && ctx.fillRect(i * bw, plotH - (n / max) * (plotH - 4), Math.max(1, bw - 1), (n / max) * (plotH - 4)));
  ctx.strokeStyle = '#AAB3BB';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, plotH + 0.5);
  ctx.lineTo(w, plotH + 0.5);
  ctx.stroke();
  if (band) {
    ctx.fillStyle = 'rgba(10,138,74,.14)';
    ctx.fillRect(X(band[0]), 0, Math.max(2, X(band[1] + 1) - X(band[0])), plotH);
  }
  if (view) {
    ctx.strokeStyle = '#14191E';
    ctx.lineWidth = 2;
    ctx.strokeRect(X(view[0]) + 1, 1, Math.max(4, X(view[1] + 1) - X(view[0]) - 2), plotH - 2);
  }
  ctx.fillStyle = MUTED;
  ctx.font = '500 10.5px Consolas, monospace';
  ctx.textBaseline = 'alphabetic';
  const ticks = [1, ...[0.25, 0.5, 0.75].map((k) => Math.round(N * k)), N];
  ticks.forEach((r, i) => {
    ctx.textAlign = i === 0 ? 'left' : i === ticks.length - 1 ? 'right' : 'center';
    ctx.fillText(String(r), i === ticks.length - 1 ? w : X(r), h - 2);
  });
}

// --- Mini-graphiques ---------------------------------------------------------------------
// SVG simples, une seule teinte ; une barre cliquable filtre tout l'ecran comme les listes.
const box = (title, body) => `<figure class="xp-chart"><figcaption>${esc(title)}</figcaption>${body}</figure>`;

function sevChart(list, F) {
  const n = [1, 2, 3].map((g) => list.filter((f) => f.g === g).length);
  const max = Math.max(1, ...n);
  const W = 200;
  const H = 120;
  const bw = 34;
  const gap = (W - 3 * bw) / 4;
  const bars = n.map((v, i) => {
    const h = (v / max) * (H - 34);
    const x = gap + i * (bw + gap);
    const y = H - 18 - h;
    const on = F.g.includes(i + 1);
    return `<g class="xp-hit" data-f="g" data-v="${i + 1}"><rect x="${x - gap / 2}" y="0" width="${bw + gap}" height="${H}" fill="transparent"/>
      ${v ? `<path d="M${x},${H - 18}V${y + 4}q0,-4 4,-4h${bw - 8}q4,0 4,4V${H - 18}Z" fill="${on ? PICK : DATA_INK}"/>` : ''}
      <text x="${x + bw / 2}" y="${y - 4}" text-anchor="middle" class="xp-v">${v}</text>
      <text x="${x + bw / 2}" y="${H - 4}" text-anchor="middle" class="xp-l">G${i + 1}</text><title>${esc(tr('sev.' + (i + 1)))} : ${v}</title></g>`;
  }).join('');
  return box(tr('col.severity'), `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(tr('col.severity'))}"><line x1="0" x2="${W}" y1="${H - 17.5}" y2="${H - 17.5}" stroke="#AAB3BB"/>${bars}</svg>`);
}

function roseChart(list) {
  const n = new Array(12).fill(0);
  for (const f of list) n[Math.round(mod(f.pts[0].d, 360) / 30) % 12]++;
  const max = Math.max(1, ...n);
  const c = 66;
  const R = 54;
  const P = (a, r) => `${(c + r * Math.sin((a * Math.PI) / 180)).toFixed(1)},${(c - r * Math.cos((a * Math.PI) / 180)).toFixed(1)}`;
  const wedges = n.map((v, h) => {
    if (!v) return '';
    const r = 6 + (v / max) * (R - 6);
    return `<path d="M${c},${c} L${P(h * 30 - 13, r)} A${r.toFixed(1)},${r.toFixed(1)} 0 0 1 ${P(h * 30 + 13, r)} Z" fill="${DATA_INK}" stroke="#fff" stroke-width="1.5"><title>${h || 12}h : ${v}</title></path>`;
  }).join('');
  const rings = [R, R * 0.66, R * 0.33].map((r) => `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${GRID}"/>`).join('');
  return box(tr('xp.clock'), `<svg viewBox="0 0 132 140" role="img" aria-label="${esc(tr('xp.clock'))}">${rings}${wedges}
    <text x="${c}" y="9" text-anchor="middle" class="xp-l">12h</text><text x="128" y="${c + 4}" text-anchor="end" class="xp-l">3h</text>
    <text x="${c}" y="136" text-anchor="middle" class="xp-l">6h</text><text x="4" y="${c + 4}" class="xp-l">9h</text></svg>`);
}

function typeChart(list, F) {
  const rows = Object.keys(TYPES).map((k) => [k, list.filter((f) => f.type === k).length]).filter(([k, v]) => v || F.type.includes(k));
  const max = Math.max(1, ...rows.map((r) => r[1]));
  const W = 220;
  const rowH = 19;
  const lab = 74;
  const H = Math.max(rowH, rows.length * rowH);
  const body = rows.map(([k, v], i) => {
    const y = i * rowH;
    const bw = (v / max) * (W - lab - 30);
    const on = F.type.includes(k);
    return `<g class="xp-hit" data-f="type" data-v="${k}"><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>
      <text x="0" y="${y + 13}" class="xp-l">${esc(tr('tool.' + k))}</text>
      ${v ? `<path d="M${lab},${y + 4}h${Math.max(0, bw - 3)}q3,0 3,3v5q0,3 -3,3h-${Math.max(0, bw - 3)}Z" fill="${on ? PICK : DATA_INK}"/>` : ''}
      <text x="${lab + bw + 5}" y="${y + 13}" class="xp-v">${v}</text><title>${esc(tr('tool.' + k))} : ${v}</title></g>`;
  }).join('');
  return box(tr('col.type'), rows.length ? `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(tr('col.type'))}">${body}</svg>` : `<p class="empty small">${tr('dt.none')}</p>`);
}

/** Lundi de la semaine d'une date (AAAA-MM-JJ). */
export function weekStart(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Nouveaux defauts par semaine sur les `weeks` dernieres semaines (date de constat). */
export function weekly(list, weeks = 10, now = new Date()) {
  const last = weekStart(now.toISOString().slice(0, 10));
  const starts = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const d = new Date(last + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 7 * i);
    starts.push(d.toISOString().slice(0, 10));
  }
  const n = starts.map(() => 0);
  for (const f of list) {
    if (!f.date) continue;
    const i = starts.indexOf(weekStart(f.date));
    if (i >= 0) n[i]++;
  }
  return starts.map((s, i) => ({ start: s, n: n[i] }));
}

function trendChart(list, F) {
  const W8 = weekly(list);
  const max = Math.max(1, ...W8.map((w) => w.n));
  const W = 220;
  const H = 120;
  const bw = (W - 4) / W8.length;
  const end = (s) => {
    const d = new Date(s + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 6);
    return d.toISOString().slice(0, 10);
  };
  const bars = W8.map((w, i) => {
    const h = (w.n / max) * (H - 34);
    const x = 2 + i * bw + 2;
    const y = H - 18 - h;
    const on = F.from === w.start && F.to === end(w.start);
    return `<g class="xp-hit" data-week="${w.start}" data-end="${end(w.start)}"><rect x="${x - 2}" y="0" width="${bw}" height="${H}" fill="transparent"/>
      ${w.n ? `<path d="M${x},${H - 18}V${y + 3}q0,-3 3,-3h${bw - 10}q3,0 3,3V${H - 18}Z" fill="${on ? PICK : DATA_INK}"/>` : ''}
      ${w.n === max && w.n ? `<text x="${x + (bw - 4) / 2}" y="${y - 4}" text-anchor="middle" class="xp-v">${w.n}</text>` : ''}<title>${w.start} : ${w.n}</title></g>`;
  }).join('');
  const lab = (i) => W8[i].start.slice(5).split('-').reverse().join('/');
  return box(tr('xp.trend'), `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(tr('xp.trend'))}"><line x1="0" x2="${W}" y1="${H - 17.5}" y2="${H - 17.5}" stroke="#AAB3BB"/>${bars}
    <text x="2" y="${H - 4}" class="xp-l">${lab(0)}</text><text x="${W - 2}" y="${H - 4}" text-anchor="end" class="xp-l">${lab(W8.length - 1)}</text></svg>`);
}

export function chartsHtml(list, F) {
  return sevChart(list, F) + roseChart(list) + typeChart(list, F) + trendChart(list, F);
}

// --- Encart 3D -------------------------------------------------------------------------------
// Meme rendu que l'app Terrain (texture du developpe sur le cylindre), charge seulement a l'ouverture.
export class Inset3D {
  constructor(canvas, msg) {
    this.canvas = canvas;
    this.msg = msg;
    this.r = null;
    this.failed = false;
    this.mode = 'inside';
    this.state = null;
    this.key = '';
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      drag = [e.clientX, e.clientY];
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag || !this.r) return;
      this.r.orbit(e.clientX - drag[0], e.clientY - drag[1]);
      drag = [e.clientX, e.clientY];
    });
    canvas.addEventListener('pointerup', () => (drag = null));
    canvas.addEventListener('wheel', (e) => {
      if (!this.r) return;
      e.preventDefault();
      this.r.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12);
    }, { passive: false });
    new ResizeObserver(() => this.r?.resize()).observe(canvas);
  }

  async ensure() {
    if (this.r || this.failed) return !!this.r;
    try {
      const { Ring3D } = await import('../js/view3d.js');
      this.r = await Ring3D.create(this.canvas, (ctx, a, b, w, h) => this.paint(ctx, a, b, w, h));
      this.msg.hidden = true;
      this.r.resize();
      return true;
    } catch {
      this.failed = true;
      this.msg.hidden = false;
      this.msg.textContent = tr('msg.no3d');
      return false;
    }
  }

  paint(ctx, fromFt, toFt, w, h) {
    const s = this.state;
    if (!s) return;
    const T = s.T;
    drawStrip(ctx, {
      layout: T.layout, rings: T.rings, defects: s.list, geo: T.geo, typeOf: T.typeOf,
      fromFt, toFt, scale: w / (toFt - fromFt), x0: 0, top: 0, H: h, c: s.c,
      selRing: s.ring, selId: s.sel, k: 2, cut: -180,
    });
  }

  setMode(mode) {
    this.mode = mode;
    this.key = '';
    if (this.state) this.show(this.state);
  }

  /** state : { T, list, ring, sel, c } ; vue interieure vers l'avancement, ou l'anneau seul en orbite. */
  async show(state) {
    this.state = state;
    if (!(await this.ensure())) return;
    const { T, ring } = state;
    const n = Math.max(1, Math.min(T.total, ring));
    const s = T.layout.start;
    const R = T.geo.circ / (2 * Math.PI);
    const key = `${T.key}|${n}|${this.mode}`;
    if (key !== this.key) {
      const fresh = !this.key.startsWith(`${T.key}|`) || !this.key.endsWith(`|${this.mode}`);
      this.key = key;
      if (fresh) this.r.setMode(this.mode === 'inside' ? 'inside' : 'model');
      const [a, b] = this.mode === 'inside' ? [Math.max(1, n - 1), Math.min(T.total, n + 14)] : [Math.max(1, n - 1), Math.min(T.total, n + 1)];
      this.r.setRange(s[a], s[b + 1], s[n], s[n + 1], R);
      if (fresh && this.mode === 'inside') {
        this.r.zoom(60 / 80);
        this.r.look(0, 72);
      }
    }
    this.r.invalidate();
  }
}
