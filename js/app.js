import { clock, crackLength, wrapDeg } from './geometry.js';
import { STATUS, TYPES } from './config.js';
import { mergeRFR, parseRFR } from './rfr.js';
import { store } from './store.js';
import { drawStrip } from './draw.js';
import { applyI18n, lenText, prefs, t as tr } from './i18n.js';
import { buildReport, defectRow, exportExcel, ringSpan, sortDefects } from './report.js';
import { Ring3D, Tunnel3D } from './view3d.js';
import { compressImage } from './photos.js';
import { solvePose } from './pose.js';
import { loadTunnelState } from './tunnel.js';
import { offerFile, packetFile, readJSON, receiveData } from './exchange.js';
import { bindQcForm, holdBlocks, qcFormHtml } from './qc.js';

const APP_VERSION = 'v25'; // garder en phase avec VERSION dans sw.js
const AXIS = 76;
const TOP = 34;
const MAP_H = 400;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const message = (err) => (String(err.message).includes('.') && !err.message.includes(' ') ? tr(err.message) : err.message);

const S = { tool: 'view', ringSel: null, sel: null, seg: null, scale: 4, draft: null, author: '', moving: null, screen: 'ring', scrollX: 0, front: false };
let PROJECTS = [];
let P = null; // projet courant
let T = null; // tunnel courant
let R3 = null; // vue 3D, creee a la premiere ouverture
let TUN = null; // tunnel 3D, cree a la premiere ouverture

async function loadProject(id) {
  P = PROJECTS.find((p) => p.id === id) ?? PROJECTS[0];
  await store.setMeta('project', P.id);
  $('title').textContent = P.name;
  $('project').innerHTML = PROJECTS.map((p) => `<option value="${esc(p.id)}"${p.id === P.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  // Peu de tunnels : des boutons. Beaucoup (ex. 4 TBM, 14 sections) : une liste, groupee par TBM.
  if (P.tunnels.length <= 4 && !P.tunnels.some((t) => t.tbm)) {
    $('tunnels').innerHTML = P.tunnels.map((t) => `<button class="btn" type="button" data-t="${esc(t.id)}">${esc(t.name)}</button>`).join('');
  } else {
    const groups = new Map();
    P.tunnels.forEach((t) => groups.set(t.tbm ?? '', [...(groups.get(t.tbm ?? '') ?? []), t]));
    const opts = (list) => list.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
    $('tunnels').innerHTML = `<select id="tunSel" aria-label="${esc(tr('aria.tunnel'))}">${[...groups].map(([g, list]) => (g ? `<optgroup label="${esc(g)}">${opts(list)}</optgroup>` : opts(list))).join('')}</select>`;
  }
  const saved = await store.getMeta('tunnel-' + P.id);
  await loadTunnel(P.tunnels.some((t) => t.id === saved) ? saved : P.tunnels[0].id);
}

async function loadTunnel(id) {
  T = await loadTunnelState(P, P.tunnels.find((t) => t.id === id));
  S.ringSel = null;
  S.sel = null;
  S.moving = null;
  await store.setMeta('tunnel-' + P.id, id);
  document.querySelectorAll('[data-t]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.t === id));
  if ($('tunSel')) $('tunSel').value = id;
  resize();
  refresh();
  goToFront();
  if (S.tun) buildTunnel();
}

// --- Carte ---------------------------------------------------------------
const canvas = $('map');
const scroller = $('scroller');
const spacer = $('spacer');
let raf = 0;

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
const colors = palette();

function resize() {
  if (!T) return;
  const w = scroller.clientWidth;
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = w + 'px';
  canvas.style.height = TOP + MAP_H + 6 + 'px';
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round((TOP + MAP_H + 6) * dpr);
  spacer.style.width = T.layout.length * S.scale + AXIS + 'px';
  draw();
}

function draw() {
  if (S.v3d) R3.invalidate();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(render);
}

function render() {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.width / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, canvas.height / dpr);
  const fromFt = scroller.scrollLeft / S.scale;
  drawStrip(ctx, {
    layout: T.layout, rings: T.rings, defects: T.defects, geo: T.geo, typeOf: T.typeOf,
    fromFt, toFt: fromFt + (w - AXIS) / S.scale, scale: S.scale, x0: AXIS, top: TOP, H: MAP_H, c: colors,
    selRing: S.ringSel, selId: S.sel, draft: S.draft,
  });
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, AXIS, TOP + MAP_H + 6);
  ctx.font = '500 11px Consolas, monospace';
  ctx.textAlign = 'left';
  const [left, right] = prefs.lang === 'fr' ? ['Spring G', 'Spring D'] : ['Spring L', 'Spring R'];
  const rows = [[0, 'Crown', '12h'], [90, right, '3h'], [180, 'Invert', '6h'], [270, left, '9h'], [360, 'Crown', '12h']];
  rows.forEach(([d, a, b], i) => {
    const y = TOP + (d / 360) * MAP_H + (i === 0 ? 12 : i === 4 ? -16 : 0);
    ctx.fillStyle = colors.fg;
    ctx.fillText(a, 6, y);
    ctx.fillStyle = colors.muted;
    ctx.fillText(b, 6, y + 13);
  });
}

function pos(e) {
  const b = canvas.getBoundingClientRect();
  const ft = (e.clientX - b.left - AXIS + scroller.scrollLeft) / S.scale;
  return {
    r: T.layout.rOf(Math.max(0, Math.min(T.layout.length - 0.001, ft))),
    d: wrapDeg(Math.max(0, Math.min(1, (e.clientY - b.top - TOP) / MAP_H)) * 360),
  };
}

function pick(e) {
  const b = canvas.getBoundingClientRect();
  const px = e.clientX - b.left;
  const py = e.clientY - b.top;
  const sx = (p) => AXIS + T.layout.ftOf(p.r) * S.scale - scroller.scrollLeft;
  let best = null;
  let bestD = 14;
  // Le defaut peut passer la coupe : ses points se suivent, et il se lit aussi un tour plus haut ou plus bas.
  for (const f of T.defects) for (const turn of [0, -MAP_H, MAP_H]) {
    const ys = [];
    f.pts.forEach((p, i) => ys.push(i ? ys[i - 1] + (wrapDeg(p.d - f.pts[i - 1].d) / 360) * MAP_H : TOP + ((wrapDeg(p.d - 180) + 180) / 360) * MAP_H + turn));
    for (let i = 0; i < f.pts.length; i++) {
      const p = f.pts[i];
      let dist = Math.hypot(sx(p) - px, ys[i] - py);
      const q = f.pts[i + 1];
      if (q) {
        const [ax, ay, bx, by] = [sx(p), ys[i], sx(q), ys[i + 1]];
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

const isBuilt = (p) => T.rings.has(Math.floor(p.r));

async function saveDefect(f) {
  f.updatedAt = new Date().toISOString();
  await store.saveDefect(f);
}

// Apres un releve on revient en consultation, pour pouvoir toucher les defauts sur la carte.
async function placeDefect(type, pts) {
  const moving = T.defects.find((f) => f.id === S.moving);
  if (moving) {
    moving.pts = pts;
    await saveDefect(moving);
    S.moving = null;
    S.sel = moving.id;
    say(tr('msg.moved'));
  } else {
    const f = {
      id: crypto.randomUUID(), tunnel: T.key, type, pts, g: 1, stat: STATUS[0],
      date: today(), by: S.author, note: '',
    };
    await saveDefect(f);
    T.defects.push(f);
    S.sel = f.id;
    say(tr('msg.saved', { type: tr('tool.' + type) }));
    await attachFrozenPhoto(f);
  }
  S.ringSel = Math.floor(pts[0].r);
  setTool('view');
  refresh();
  showDetail();
}

canvas.addEventListener('pointerdown', (e) => {
  if (S.tool === 'view') return;
  const p = pos(e);
  if (!isBuilt(p)) return say(tr('msg.notLaid'));
  e.preventDefault();
  if (TYPES[S.tool].line) {
    S.draft = [p];
    canvas.setPointerCapture(e.pointerId);
  } else placeDefect(S.tool, [p]);
});
canvas.addEventListener('pointermove', (e) => {
  if (!S.draft) return;
  S.draft.push(pos(e));
  draw();
});
function finishDraft() {
  const d = S.draft;
  S.draft = null;
  R3?.setDraft(null);
  draw();
  if (crackLength(d, T.layout, T.geo.circ) < 0.5) return say(tr('msg.tooShort'));
  placeDefect(S.tool, d.filter((_, i) => i % 2 === 0 || i === d.length - 1));
}
canvas.addEventListener('pointerup', () => {
  if (S.draft) finishDraft();
});
canvas.addEventListener('pointercancel', () => {
  S.draft = null;
  draw();
});
canvas.addEventListener('click', (e) => {
  if (S.tool !== 'view') return;
  const f = pick(e);
  if (f) {
    S.sel = f.id;
    S.ringSel = ringSpan(f)[0];
  } else {
    const n = Math.floor(pos(e).r);
    S.sel = null;
    S.ringSel = T.rings.has(n) ? n : null;
  }
  draw();
  detail();
  table();
  if (f) showDetail();
});
scroller.addEventListener('scroll', draw, { passive: true });

function centerRing(n) {
  scroller.scrollLeft = T.layout.start[n] * S.scale - (scroller.clientWidth - AXIS) / 2;
  draw();
}

function goToFront() {
  // Carte cachee sur un autre ecran : on se placera au front quand elle reviendra.
  if (!scroller.clientWidth) {
    S.front = true;
    return;
  }
  if (T.lastRing) scroller.scrollLeft = T.layout.start[T.lastRing + 1] * S.scale - (scroller.clientWidth - AXIS) * 0.75;
  else scroller.scrollLeft = 0;
  draw();
}

// --- Panneaux ------------------------------------------------------------
function stats() {
  const open = T.defects.filter((f) => f.stat !== 'closed').length;
  const ft = T.defects.filter((f) => f.type === 'crack').reduce((s, f) => s + crackLength(f.pts, T.layout, T.geo.circ), 0);
  const last = T.lastRing;
  $('stats').innerHTML = `<div><b>${T.rings.size} / ${T.total}</b><span>${tr('stat.rings')}</span></div>
    <div><b>${last ? T.clientCh(last) : '–'}</b><span>${tr('stat.front')}</span></div>
    <div><b>${open}</b><span>${tr('stat.open')}</span></div>
    <div><b>${lenText(ft)}</b><span>${tr('stat.cracks')}</span></div>`;
}

function keyOptions(v) {
  return Array.from({ length: P.keyPositions }, (_, i) => i + 1)
    .map((k) => `<option value="${k}"${k === v ? ' selected' : ''}>K${k}</option>`).join('');
}

function ringDetail(r) {
  const label = T.layout.label(r.n);
  const n = T.defects.filter((f) => {
    const [a, b] = ringSpan(f);
    return r.n >= a && r.n <= b;
  }).length;
  return `<h2>${tr('d.ring')} ${r.n}</h2>
    <dl class="kv"><dt>${tr('col.station')}</dt><dd>${T.clientCh(r.n)}</dd><dt>${tr('col.tunnelCh')}</dt><dd>${T.tunnelCh(r.n)}</dd>
    <dt>${tr('col.type')}</dt><dd>${esc(label)}, ${tr('mat.' + T.typeOf(label).material)}, ${lenText(T.layout.width(r.n))}</dd>
    <dt>${tr('d.keySet')}</dt><dd>K${esc(r.key)}</dd>${r.opt && r.opt !== r.key ? `<dt>${tr('d.keyOpt')}</dt><dd>K${esc(r.opt)}</dd>` : ''}
    <dt>${tr('d.laid')}</dt><dd>${esc(r.date) || '–'}</dd><dt>${tr('d.source')}</dt><dd>${tr(r.source === 'rfr' ? 'src.rfr' : 'src.manual')}</dd>
    <dt>${tr('d.defects')}</dt><dd>${n}</dd></dl>
    ${S.v3d ? '' : `<button class="btn primary" id="d3d" type="button">${tr('d.view3d')}</button>`}
    ${r.source === 'rfr' ? '' : `<label class="f">${tr('d.fixKey')} <select id="rK">${keyOptions(r.key)}</select></label>`}`;
}

// Defauts dont un point tombe sur ce segment.
function segDefects(n, i) {
  const key = T.rings.get(n).key;
  return T.defects.filter((f) => f.pts.some((p) => Math.floor(p.r) === n && T.geo.segIndex(key, p.d, p.r - n, T.layout.label(n)) === i));
}

function segDetail(r, i) {
  const b = T.geo.bounds(r.key);
  const list = segDefects(r.n, i);
  return `<h2>${tr('d.ring')} ${r.n} · ${esc(T.geo.names[i])}</h2>
    <dl class="kv"><dt>${tr('col.segment')}</dt><dd>${esc(T.geo.names[i])}</dd><dt>${tr('col.position')}</dt><dd>${clock((b[i] + b[i + 1]) / 2)}</dd>
    <dt>${tr('col.station')}</dt><dd>${T.clientCh(r.n)}</dd><dt>${tr('col.tunnelCh')}</dt><dd>${T.tunnelCh(r.n)}</dd><dt>${tr('d.keySet')}</dt><dd>K${esc(r.key)}</dd>
    <dt>${tr('d.defects')}</dt><dd>${list.length}</dd></dl>
    <div class="switch">${list.map((f) => `<button class="btn" type="button" data-def="${esc(f.id)}">${esc(tr('tool.' + f.type))}</button>`).join('')}</div>
    <p class="empty">${tr('d.segHint')}</p>`;
}

function defectForm(f) {
  const row = defectRow(f, T);
  const types = Object.keys(TYPES).filter((k) => !!TYPES[k].line === !!TYPES[f.type].line);
  const opts = (list, cur, label) => list.map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(label(v))}</option>`).join('');
  return `<h2>${esc(row.type)}</h2>
    <dl class="kv"><dt>${tr('col.ring')}</dt><dd>${row.rings}</dd><dt>${tr('col.station')}</dt><dd>${row.station}</dd><dt>${tr('col.tunnelCh')}</dt><dd>${row.tunnelCh}</dd>
    <dt>${tr('col.segment')}</dt><dd>${esc(row.segment)}</dd><dt>${tr('col.position')}</dt><dd>${row.position}</dd>
    ${row.lengthText ? `<dt>${tr('col.length')}</dt><dd>${row.lengthText}</dd>` : ''}</dl>
    ${types.length > 1 ? `<label class="f">${tr('col.type')} <select id="dT">${opts(types, f.type, (k) => tr('tool.' + k))}</select></label>` : ''}
    <div class="row2"><label class="f">${tr('col.severity')} <select id="dG">${opts([1, 2, 3], f.g, (g) => tr('sev.' + g))}</select></label>
    <label class="f">${tr('col.status')} <select id="dS">${opts(STATUS, f.stat, (s) => tr('st.' + s))}</select></label></div>
    <div class="row2"><label class="f">${tr('d.date')} <input id="dD" type="date" value="${esc(f.date)}"></label>
    <label class="f">${tr('d.by')} <input id="dB" value="${esc(f.by)}"></label></div>
    <label class="f">${tr('col.note')} <textarea id="dN" rows="2">${esc(f.note)}</textarea></label>
    ${qcFormHtml(f, T, 'd', esc)}
    <div class="thumbs" id="dThumbs"></div>
    <label class="btn primary center"><span>${tr('d.addPhotos')}</span><input id="dPhoto" type="file" accept="image/*" multiple class="vh"></label>
    <div class="switch">${S.v3d ? '' : `<button class="btn" id="d3d" type="button">${tr('d.view3d')}</button>`}<button class="btn" id="dMove" type="button">${tr(TYPES[f.type].line ? 'd.moveLine' : 'd.movePoint')}</button>
    <button class="btn danger" id="dDel" type="button">${tr('d.delete')}</button></div>`;
}

// La suppression est gardee comme une fiche : la fusion ne fait pas revenir le defaut.
async function deleteDefect(f) {
  if (!confirm(tr('msg.confirmDelete'))) return;
  f.deleted = true;
  await saveDefect(f);
  for (const p of await store.photosOf(f.id)) await deletePhoto(p);
  T.defects = T.defects.filter((x) => x !== f);
  if (S.sel === f.id) S.sel = null;
  refresh();
  say(tr('msg.deleted'));
}

function detail() {
  const f = T.defects.find((x) => x.id === S.sel);
  const box = $('detail');
  if (f) {
    box.innerHTML = defectForm(f);
    const save = async () => {
      await saveDefect(f);
      stats();
      table();
      draw();
    };
    const bind = (id, apply) => {
      const e = $(id);
      if (e) e.onchange = () => { apply(e.value); save(); };
    };
    if ($('dT')) $('dT').onchange = (e) => { f.type = e.target.value; save().then(detail); };
    bind('dG', (v) => (f.g = Number(v)));
    // Changement de statut : une etape s'ajoute au suivi des reparations (lu par l'app Preparation).
    $('dS').onchange = (e) => {
      const v = e.target.value;
      if (v === f.stat) return;
      // Point d'arret EOR (option du projet) : statut refuse tant que le visa manque.
      if (holdBlocks(f, T, v)) {
        e.target.value = f.stat;
        return say(tr('q.hold'));
      }
      f.history = [...(f.history ?? []), { date: new Date().toISOString().slice(0, 10), stat: v, by: S.author, note: '', at: new Date().toISOString() }];
      f.stat = v;
      save().then(detail);
    };
    bindQcForm(f, 'd', { $, save: () => save().then(detail), author: () => S.author, say });
    bind('dD', (v) => (f.date = v));
    bind('dB', (v) => (f.by = v));
    bind('dN', (v) => (f.note = v));
    $('dMove').onclick = () => {
      S.moving = f.id;
      setTool(f.type);
      say(tr(TYPES[f.type].line ? 'msg.lineHint' : 'msg.moveHint'));
    };
    $('dDel').onclick = () => deleteDefect(f);
    if ($('d3d')) $('d3d').onclick = () => open3D(ringSpan(f)[0], f.pts[0].d);
    $('dPhoto').onchange = (e) => addPhotos(f, [...e.target.files]);
    showThumbs(f);
    return;
  }
  const r = T.rings.get(S.ringSel);
  if (r && S.seg?.n === r.n) {
    box.innerHTML = segDetail(r, S.seg.i);
    box.querySelectorAll('[data-def]').forEach((e) => (e.onclick = () => selectDefect(T.defects.find((x) => x.id === e.dataset.def))));
    return;
  }
  if (r) {
    box.innerHTML = ringDetail(r);
    if ($('d3d')) $('d3d').onclick = () => open3D(r.n, 0);
    const k = $('rK');
    if (k) k.onchange = async (e) => {
      r.key = Number(e.target.value);
      r.updatedAt = new Date().toISOString();
      await store.saveRings([r]);
      draw();
      table();
      say(tr('msg.keyFixed'));
    };
    return;
  }
  box.innerHTML = `<h2>${tr('d.ring')}</h2><p class="empty">${tr('d.ringEmpty')}</p>`;
}

function table() {
  const a = $('fType').value;
  const b = $('fStat').value;
  const list = sortDefects(T.defects).filter((f) => (!a || f.type === a) && (!b || f.stat === b));
  $('count').textContent = tr(list.length > 1 ? 'reg.countN' : 'reg.count1', { n: list.length });
  $('rows').innerHTML = list.map((f) => {
    const r = defectRow(f, T);
    const c = (key, html) => `<td data-label="${esc(tr('col.' + key))}">${html}</td>`;
    return `<tr data-id="${esc(f.id)}" class="${f.id === S.sel ? 'on' : ''}">${c('ring', r.rings)}${c('station', r.station)}${c('tunnelCh', r.tunnelCh)}${c('segment', esc(r.segment))}${c('position', r.position)}
      ${c('type', `<i class="dot" style="background:var(--${f.type})"></i>${esc(r.type)}`)}
      ${c('severity', `<span class="pill g${esc(f.g)}">${esc(r.severity)}</span>`)}${c('length', r.lengthText ?? '–')}${c('status', esc(r.status))}${c('photos', r.photos || '–')}${c('date', esc(r.date))}${c('by', esc(r.by))}${c('note', esc(r.note))}
      <td class="acts"><button class="btn mini" type="button" data-act="edit">${tr('act.edit')}</button><button class="btn mini danger" type="button" data-act="delete">${tr('act.delete')}</button></td></tr>`;
  }).join('') || `<tr><td colspan="14" class="empty">${tr('reg.empty')}</td></tr>`;
}

const onSmallScreen = () => matchMedia('(max-width: 900px)').matches;
const showDetail = () => onSmallScreen() && $('detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });

function selectDefect(f) {
  S.sel = f.id;
  S.seg = null;
  markSeg();
  S.ringSel = ringSpan(f)[0];
  setTool('view');
  showScreen('ring');
  centerRing(S.ringSel);
  detail();
  table();
  showDetail();
}

// Sur telephone et tablette, un seul ecran a la fois. La carte cachee perd son defilement.
function showScreen(name) {
  if (scroller.clientWidth) S.scrollX = scroller.scrollLeft;
  S.screen = name;
  document.body.dataset.screen = name;
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.screen === name));
  if (name === 'tun') openTunnel();
  if (!T || !scroller.clientWidth) return;
  resize();
  if (S.front) {
    S.front = false;
    goToFront();
  } else scroller.scrollLeft = S.scrollX;
  draw();
}
$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-screen]');
  if (b) {
    showScreen(b.dataset.screen);
    scrollTo(0, 0);
  }
});

$('rows').addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-id]');
  if (!row) return;
  const f = T.defects.find((x) => x.id === row.dataset.id);
  if (e.target.closest('[data-act="delete"]')) deleteDefect(f);
  else selectDefect(f);
});

function poseForm() {
  const next = T.lastRing + 1;
  $('addN').value = next <= T.total ? next : tr('pose.done');
  $('addKey').innerHTML = keyOptions(P.keyPositions);
  $('addDate').value = today();
  $('offset').textContent = T.clientStart == null ? tr('pose.noOffset') : tr('pose.offset', { v: `${T.clientCh(1)} (${tr(T.clientDir < 0 ? 'ch.down' : 'ch.up')})` });
}

function refresh() {
  stats();
  detail();
  table();
  poseForm();
  draw();
}

function setTool(k) {
  S.tool = k;
  if (k === 'view') S.moving = null;
  document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === k));
  canvas.classList.toggle('drawing', k !== 'view');
  if (S.v3d) R3.request(); // reperes de calage seulement en consultation
}

let toastTimer;
function say(msg) {
  const e = $('toast');
  e.textContent = msg;
  e.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (e.hidden = true), 3500);
}

function saveFile(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// --- Photos --------------------------------------------------------------
async function showThumbs(f) {
  const photos = await store.photosOf(f.id);
  const box = $('dThumbs');
  if (!box || S.sel !== f.id) return;
  box.innerHTML = photos.map((p) => `<figure><img alt="" src="${esc(p.data)}" data-open="${esc(p.id)}"><button class="btn mini danger" type="button" data-del="${esc(p.id)}" aria-label="${tr('act.delete')}">×</button></figure>`).join('');
  box.onclick = async (e) => {
    const shown = photos.find((p) => p.id === e.target.dataset.open);
    if (shown) {
      $('bigPhoto').src = shown.data;
      $('photoDlg').showModal();
    }
    const gone = photos.find((p) => p.id === e.target.dataset.del);
    if (gone && confirm(tr('msg.confirmPhoto'))) {
      await deletePhoto(gone);
      f.photos = Math.max(0, (f.photos ?? 1) - 1);
      await saveDefect(f);
      table();
      showThumbs(f);
    }
  };
}

async function deletePhoto(p) {
  await store.savePhoto({ ...p, data: '', deleted: true, updatedAt: new Date().toISOString() });
}

async function addPhotos(f, files) {
  let done = 0;
  for (const file of files) {
    try {
      const now = new Date().toISOString();
      await store.savePhoto({
        id: crypto.randomUUID(), defect: f.id, tunnel: f.tunnel, data: await compressImage(file),
        by: S.author, createdAt: now, updatedAt: now,
      });
      done++;
    } catch {
      say(tr('msg.photoFail'));
    }
  }
  if (!done) return;
  f.photos = (f.photos ?? 0) + done;
  await saveDefect(f);
  table();
  showThumbs(f);
  say(tr('msg.photoAdded', { n: done }));
}
$('photoDlg').onclick = () => $('photoDlg').close();

// --- Vue 3D --------------------------------------------------------------
const c3 = $('c3d');
const fingers = new Map();
let gesture = null;

function paint3D(ctx, fromFt, toFt, w, h) {
  drawStrip(ctx, {
    layout: T.layout, rings: T.rings, defects: T.defects, geo: T.geo, typeOf: T.typeOf,
    fromFt, toFt, scale: w / (toFt - fromFt), x0: 0, top: 0, H: h, c: colors,
    selRing: S.ringSel, selId: S.sel, k: 2, overlay: R3?.mode === 'ar', cut: -180,
  });
}

function markSeg() {
  if (!S.v3d) return;
  const r = S.seg && T.rings.get(S.seg.n);
  if (!r) return R3.setSegment(null);
  const { n, i } = S.seg;
  const b = T.geo.bounds(r.key);
  const O = T.geo.offsetsOf(T.layout.label(n));
  R3.setSegment({ from: T.layout.start[n], to: T.layout.start[n + 1], a: b[i], b: b[i + 1], oa: O[i], ob: O[i + 1] });
}

function show3D(n, deg) {
  const a = Math.max(1, n - 1);
  const b = Math.min(T.total, n + 1);
  const s = T.layout.start;
  S.ringSel = n;
  S.range = [a, b];
  R3.setRange(s[a], s[b + 1], s[n], s[n + 1], T.geo.circ / (2 * Math.PI));
  markSeg();
  if (deg !== undefined) R3.look(deg);
  $('v3dTitle').textContent = `${tr('d.ring')} ${n}`;
  $('v3dPrev').disabled = !T.rings.has(n - 1);
  $('v3dNext').disabled = !T.rings.has(n + 1);
  detail();
  table();
}

async function open3D(n, deg) {
  try {
    R3 ??= await Ring3D.create(c3, paint3D);
    R3.after = drawPins;
  } catch {
    say(tr('msg.no3d'));
    return;
  }
  S.v3d = true;
  $('v3d').hidden = false;
  $('side3d').append($('detail'));
  R3.resize();
  show3D(n, deg);
  setMode3D('model');
}

function setMode3D(mode) {
  stopCamera();
  R3.setMode(mode);
  document.querySelectorAll('[data-m3d]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m3d === mode));
  $('v3d').dataset.mode = mode;
  showHelp3D();
  showFreeze();
  if (mode === 'ar') startCamera();
}

// --- Camera et gyroscope -------------------------------------------------
const video = $('arVideo');
const still = $('arStill');

function onOrientation(e) {
  if (e.alpha !== null && S.v3d) R3.setDevice(e.alpha, e.beta, e.gamma, screen.orientation?.angle ?? 0);
}

function showFreeze() {
  $('arFreeze').textContent = tr(R3.frozen ? 'ar.resume' : 'ar.freeze');
}

async function startCamera() {
  window.addEventListener('deviceorientation', onOrientation);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false });
    if (R3.mode !== 'ar') {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
  } catch {
    say(tr('msg.noCamera'));
  }
}

function stopCamera() {
  window.removeEventListener('deviceorientation', onOrientation);
  video.srcObject?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  video.hidden = true;
  still.hidden = true;
  clearPins();
  if (R3) R3.frozen = false;
}

// Figer l'image : le gabarit ne bouge plus, on dessine calmement, et la photo est gardee.
// Reprendre la video abandonne le calage, fait pour l'image figee.
function freezeCamera() {
  if (R3.frozen) {
    R3.frozen = false;
    still.hidden = true;
    clearPins();
    video.play().catch(() => {});
  } else {
    if (!video.videoWidth) return say(tr('msg.noCamera'));
    video.pause();
    R3.frozen = true;
  }
  showFreeze();
}

$('arFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  still.src = await compressImage(file);
  await still.decode();
  still.hidden = false;
  video.pause();
  clearPins();
  R3.frozen = true;
  showFreeze();
});

// --- Calage par points ---------------------------------------------------
// Chaque point relie un croisement de joints du gabarit a sa place sur la photo, en pixels de l'image :
// le calage tient meme si la vue change de taille. L'appareil peut etre loin de l'axe.
const pinsCanvas = $('arPins');
S.pins = [];
let pinDrag = null; // { pin, dx, dy, x, y } pendant qu'un point suit le doigt

function arImage() {
  if (!still.hidden && still.naturalWidth) return { source: still, iw: still.naturalWidth, ih: still.naturalHeight };
  if (video.videoWidth) return { source: video, iw: video.videoWidth, ih: video.videoHeight };
  return null;
}

// Croisements des joints longitudinaux avec les faces des anneaux montes de la vue.
function jointCorners() {
  if (!S.range) return [];
  const out = new Map();
  const s = T.layout.start;
  for (let n = S.range[0]; n <= S.range[1]; n++) {
    const r = T.rings.get(n);
    if (!r) continue;
    const b = T.geo.bounds(r.key);
    const O = T.geo.offsetsOf(T.layout.label(n));
    for (let i = 0; i < T.geo.n; i++) {
      for (const c of [{ ft: s[n], d: wrapDeg(b[i] + O[i]) }, { ft: s[n + 1], d: wrapDeg(b[i] - O[i]) }]) {
        out.set(`${c.ft.toFixed(3)}|${c.d.toFixed(1)}`, c); // joints alignes de deux anneaux : un seul croisement
      }
    }
  }
  return [...out.values()];
}

function clearPins() {
  S.pins = [];
  S.poseBase = null;
  pinDrag = null;
  if (!R3) return;
  R3.setPose(null);
  showHelp3D();
}

function showHelp3D() {
  if (!R3) return;
  let text = tr('help.' + R3.mode);
  if (R3.mode === 'ar' && S.pins.length) {
    const img = arImage();
    const e = img ? Math.round((S.rms ?? 0) * R3.coverScale(img.iw, img.ih)) : 0;
    text = tr('help.arPins', { n: S.pins.length, e }) + ' ' + tr(S.pins.length < 5 ? 'help.arMore' : 'help.arGood');
  }
  $('v3dHelp').textContent = text;
  $('arReset').disabled = !S.pins.length;
}

function solvePins() {
  const img = arImage();
  if (!img || !S.pins.length) return;
  const pins = S.pins.map((p) => ({ X: R3.world(p.ft, p.d), at: p.at }));
  const res = solvePose({ pins, iw: img.iw, ih: img.ih, start: R3.pose ?? S.poseBase, prior: S.poseBase, radius: R3.radius });
  S.rms = res.rms;
  R3.setPose({ q: res.q, t: res.t, F: res.F, iw: img.iw, ih: img.ih });
  showHelp3D();
}

function viewPoint(e) {
  const b = c3.getBoundingClientRect();
  return [e.clientX - b.left, e.clientY - b.top];
}
const toImage = ([x, y], img) => {
  const k = R3.coverScale(img.iw, img.ih);
  return [img.iw / 2 + (x - c3.clientWidth / 2) / k, img.ih / 2 + (y - c3.clientHeight / 2) / k];
};
const fromImage = ([x, y], img) => {
  const k = R3.coverScale(img.iw, img.ih);
  return [c3.clientWidth / 2 + (x - img.iw / 2) * k, c3.clientHeight / 2 + (y - img.ih / 2) * k];
};

// Un doigt pose sur un point deja cale le reprend ; pres d'un rond du gabarit, il cree un point.
function grabPin(e) {
  if (R3.mode !== 'ar' || S.tool !== 'view' || fingers.size > 1) return false;
  const at = viewPoint(e);
  const near = (p, limit) => p && Math.hypot(p[0] - at[0], p[1] - at[1]) < limit;
  let img = arImage();
  const pinned = img && S.pins.find((p) => near(fromImage(p.at, img), 30));
  if (pinned) {
    const s = fromImage(pinned.at, img);
    pinDrag = { pin: pinned, dx: s[0] - at[0], dy: s[1] - at[1], x: at[0], y: at[1] };
    R3.request();
    return true;
  }
  let best = null;
  let bestD = 40;
  for (const c of jointCorners()) {
    const s = R3.toScreen(R3.world(c.ft, c.d));
    const d = s ? Math.hypot(s[0] - at[0], s[1] - at[1]) : Infinity;
    if (d < bestD) [best, bestD] = [{ ...c, s }, d];
  }
  if (!best) return false;
  if (!R3.frozen) {
    if (!video.videoWidth) {
      say(tr('msg.noCamera'));
      return true;
    }
    freezeCamera();
  }
  img = arImage();
  S.poseBase ??= R3.currentPose(img.iw, img.ih);
  S.pins = S.pins.filter((p) => !(p.ft === best.ft && p.d === best.d));
  const pin = { ft: best.ft, d: best.d, at: toImage(best.s, img) };
  S.pins.push(pin);
  pinDrag = { pin, dx: best.s[0] - at[0], dy: best.s[1] - at[1], x: at[0], y: at[1] };
  showHelp3D();
  R3.request();
  return true;
}

function movePin(e) {
  const img = arImage();
  const [x, y] = viewPoint(e);
  Object.assign(pinDrag, { x, y });
  pinDrag.pin.at = toImage([x + pinDrag.dx, y + pinDrag.dy], img);
  solvePins();
}

// Ronds blancs : croisements du gabarit a attraper. Points oranges : places sur la photo, reliees au gabarit.
function drawPins() {
  const c = pinsCanvas;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const [w, h] = [c.clientWidth, c.clientHeight];
  if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr);
  if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr);
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!S.v3d || R3.mode !== 'ar' || S.tool !== 'view') return;
  const img = arImage();
  const key = (p) => `${p.ft}|${p.d}`;
  const pinned = new Set(S.pins.map(key));
  ctx.lineWidth = 2;
  for (const corner of jointCorners()) {
    if (pinned.has(key(corner))) continue;
    const s = R3.toScreen(R3.world(corner.ft, corner.d));
    if (!s || s[0] < -20 || s[1] < -20 || s[0] > w + 20 || s[1] > h + 20) continue;
    ctx.beginPath();
    ctx.arc(s[0], s[1], 9, 0, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (!img) return;
  for (const pin of S.pins) {
    const p = fromImage(pin.at, img);
    const s = R3.toScreen(R3.world(pin.ft, pin.d));
    if (s) {
      ctx.beginPath();
      ctx.moveTo(s[0], s[1]);
      ctx.lineTo(p[0], p[1]);
      ctx.strokeStyle = '#FFD23F';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(p[0], p[1], 7, 0, 2 * Math.PI);
    ctx.fillStyle = pinDrag?.pin === pin ? '#FFD23F' : '#E8541E';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (pinDrag) drawLoupe(ctx, img, w);
}

// Loupe au-dessus du doigt : le croisement de la photo se place sous la croix, sans etre cache.
function drawLoupe(ctx, img, w) {
  const R = 64;
  const zoom = 3;
  const p = fromImage(pinDrag.pin.at, img);
  const cx = Math.max(R + 4, Math.min(w - R - 4, pinDrag.x));
  const cy = pinDrag.y - R - 56 > R + 4 ? pinDrag.y - R - 56 : pinDrag.y + R + 56;
  const half = R / zoom / R3.coverScale(img.iw, img.ih); // demi-cote vu, en pixels de l'image
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, 2 * Math.PI);
  ctx.fillStyle = '#23282D';
  ctx.fill();
  ctx.clip();
  try {
    ctx.drawImage(img.source, pinDrag.pin.at[0] - half, pinDrag.pin.at[1] - half, 2 * half, 2 * half, cx - R, cy - R, 2 * R, 2 * R);
  } catch {
    // image pas encore lisible : la loupe reste vide
  }
  // Gabarit autour du point, agrandi comme la photo.
  const s = R3.toScreen(R3.world(pinDrag.pin.ft, pinDrag.pin.d));
  if (s) {
    ctx.beginPath();
    ctx.arc(cx + (s[0] - p[0]) * zoom, cy + (s[1] - p[1]) * zoom, 9, 0, 2 * Math.PI);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(cx - 14, cy);
  ctx.lineTo(cx + 14, cy);
  ctx.moveTo(cx, cy - 14);
  ctx.lineTo(cx, cy + 14);
  ctx.strokeStyle = '#E8541E';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, 2 * Math.PI);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.stroke();
}

$('arReset').onclick = () => clearPins();

async function attachFrozenPhoto(f) {
  if (!S.v3d || R3.mode !== 'ar' || !R3.frozen) return;
  const source = still.hidden ? video : still;
  const [w, h] = still.hidden ? [video.videoWidth, video.videoHeight] : [still.naturalWidth, still.naturalHeight];
  const now = new Date().toISOString();
  await store.savePhoto({ id: crypto.randomUUID(), defect: f.id, tunnel: f.tunnel, data: R3.snapshot(source, w, h), by: S.author, createdAt: now, updatedAt: now });
  f.photos = (f.photos ?? 0) + 1;
  await saveDefect(f);
}

document.querySelectorAll('[data-m3d]').forEach((b) => (b.onclick = async () => {
  // iOS exige que l'autorisation du gyroscope soit demandee directement au toucher.
  if (b.dataset.m3d === 'ar' && DeviceOrientationEvent?.requestPermission) {
    await DeviceOrientationEvent.requestPermission().catch(() => say(tr('msg.noGyro')));
  }
  setMode3D(b.dataset.m3d);
}));
$('arFreeze').onclick = freezeCamera;

function close3D() {
  S.v3d = false;
  S.draft = null;
  S.seg = null;
  fingers.clear();
  R3.setDraft(null);
  R3.setSegment(null);
  stopCamera();
  $('v3d').hidden = true;
  document.querySelector('.side').prepend($('detail'));
  setTool('view');
  refresh();
}

function hit3D(e, solid) {
  const h = R3.hit(e.clientX, e.clientY, solid);
  return h && { r: T.layout.rOf(Math.max(0, Math.min(T.layout.length - 0.001, h.ft))), d: Math.max(-180, Math.min(180, h.d)), outside: h.outside };
}

const draft3D = () => R3.setDraft(S.draft.map((p) => [T.layout.ftOf(p.r), p.d]));

// Distance en pieds entre un toucher et chaque defaut, pour la selection en 3D.
function pick3D(p) {
  const px = T.layout.ftOf(p.r);
  const py = 0;
  const xy = (q) => [T.layout.ftOf(q.r), (wrapDeg(q.d - p.d) / 360) * T.geo.circ];
  let best = null;
  let bestD = 1;
  for (const f of T.defects) {
    const pts = f.pts.map(xy);
    pts.forEach(([ax, ay], i) => {
      const [bx, by] = pts[i + 1] ?? [ax, ay];
      const l = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const u = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l));
      const dist = Math.hypot(ax + u * (bx - ax) - px, ay + u * (by - ay) - py);
      if (dist < bestD) {
        bestD = dist;
        best = f;
      }
    });
  }
  return best;
}

const centroid = () => {
  const v = [...fingers.values()];
  return [v.reduce((s, p) => s + p[0], 0) / v.length, v.reduce((s, p) => s + p[1], 0) / v.length];
};
const spread = () => {
  const [a, b] = [...fingers.values()];
  return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
};
const angle = () => {
  const [a, b] = [...fingers.values()];
  return b ? (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI : 0;
};

c3.addEventListener('pointerdown', (e) => {
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  c3.setPointerCapture(e.pointerId);
  gesture = { at: centroid(), spread: spread(), angle: angle(), moved: false };
  if (fingers.size > 1) {
    S.draft = null;
    R3.setDraft(null);
    if (pinDrag) {
      pinDrag = null;
      R3.request();
    }
    return;
  }
  if (grabPin(e)) {
    gesture.moved = true; // pas de selection de segment au lacher
    return;
  }
  if (S.tool === 'view') return;
  const p = hit3D(e);
  if (!p) return;
  if (!isBuilt(p)) return say(tr('msg.notLaid'));
  if (TYPES[S.tool].line) S.draft = [p];
  else placeDefect(S.tool, [p]);
});
c3.addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinDrag) return movePin(e);
  if (S.draft) {
    const p = hit3D(e);
    if (p) S.draft.push(p);
    draft3D();
    return;
  }
  if (S.tool !== 'view' && fingers.size < 2) return;
  if (R3.pose) return; // gabarit cale sur la photo : on ne le bouge plus a la main
  const [x, y] = centroid();
  const [dx, dy] = [x - gesture.at[0], y - gesture.at[1]];
  if (Math.hypot(dx, dy) > 3) gesture.moved = true;
  R3.orbit(dx, dy);
  if (fingers.size === 2 && gesture.spread) {
    R3.zoom(spread() / gesture.spread);
    R3.twist(angle() - gesture.angle);
    gesture.spread = spread();
    gesture.angle = angle();
    gesture.moved = true;
  }
  gesture.at = [x, y];
});
function release(e) {
  fingers.delete(e.pointerId);
  if (pinDrag) {
    pinDrag = null;
    R3.request();
    return;
  }
  if (S.draft && !fingers.size) return finishDraft();
  if (fingers.size) {
    gesture = { at: centroid(), spread: spread(), angle: angle(), moved: true };
    return;
  }
  if (S.tool !== 'view' || gesture?.moved) return;
  const p = hit3D(e, true);
  if (!p) return;
  const f = p.outside ? null : pick3D(p);
  S.sel = f?.id ?? null;
  const n = f ? ringSpan(f)[0] : Math.floor(p.r);
  const r = !f && T.rings.get(n);
  const i = r ? T.geo.segIndex(r.key, p.d, p.r - n, T.layout.label(n)) : null;
  // Un second toucher sur le meme segment le deselectionne.
  S.seg = r && !(S.seg?.n === n && S.seg.i === i) ? { n, i } : null;
  if (T.rings.has(n) && n !== S.ringSel) show3D(n);
  else {
    markSeg();
    draw();
    detail();
    table();
  }
}
c3.addEventListener('pointerup', release);
c3.addEventListener('pointercancel', release);
c3.addEventListener('wheel', (e) => {
  e.preventDefault();
  R3.zoom(e.deltaY < 0 ? 1.1 : 0.9);
}, { passive: false });
$('v3dClose').onclick = close3D;
$('v3dPrev').onclick = () => { S.sel = null; S.seg = null; show3D(S.ringSel - 1); };
$('v3dNext').onclick = () => { S.sel = null; S.seg = null; show3D(S.ringSel + 1); };
new ResizeObserver(() => S.v3d && R3.resize()).observe(c3);

// --- Tunnel 3D -----------------------------------------------------------
const cT = $('cTun');
const tFingers = new Map();
let tGesture = null;

function buildTunnel() {
  const last = T.lastRing;
  $('tunEmpty').hidden = !!last;
  $('tunRing').max = Math.max(1, last);
  $('tunRing').value = Math.max(1, last);
  $('tunLabel').textContent = last ? `${tr('d.ring')} ${last}` : '';
  $('tunNoAxis').hidden = !!T.axis;
  TUN.build(T, colors);
  if (T.axis) TUN.view('all');
  else if (last) TUN.focusRing(last);
}

async function openTunnel() {
  if (!T) return;
  try {
    TUN ??= await Tunnel3D.create(cT, $('tunOver'));
  } catch {
    say(tr('msg.no3d'));
    return;
  }
  $('tunBox').hidden = false;
  S.tun = true;
  TUN.resize();
  buildTunnel();
}

$('tun3dOpen').onclick = openTunnel;
$('tunRing').oninput = (e) => {
  const n = Number(e.target.value);
  $('tunLabel').textContent = `${tr('d.ring')} ${n}`;
  if (T.lastRing) TUN.focusRing(n);
};
document.querySelectorAll('[data-tunview]').forEach((b) => (b.onclick = () => TUN.view(b.dataset.tunview)));
const tCentre = () => {
  const v = [...tFingers.values()];
  return [v.reduce((s, p) => s + p[0], 0) / v.length, v.reduce((s, p) => s + p[1], 0) / v.length];
};
const tSpread = () => {
  const [a, b] = [...tFingers.values()];
  return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
};
cT.addEventListener('pointerdown', (e) => {
  tFingers.set(e.pointerId, [e.clientX, e.clientY]);
  cT.setPointerCapture(e.pointerId);
  tGesture = { at: tCentre(), spread: tSpread(), moved: tFingers.size > 1 };
});
cT.addEventListener('pointermove', (e) => {
  if (!tFingers.has(e.pointerId)) return;
  tFingers.set(e.pointerId, [e.clientX, e.clientY]);
  const [x, y] = tCentre();
  const [dx, dy] = [x - tGesture.at[0], y - tGesture.at[1]];
  if (Math.hypot(dx, dy) > 3) tGesture.moved = true;
  TUN.orbit(dx, dy);
  if (tFingers.size === 2 && tGesture.spread) {
    TUN.zoom(tSpread() / tGesture.spread);
    tGesture.spread = tSpread();
  }
  tGesture.at = [x, y];
});
function tRelease(e) {
  tFingers.delete(e.pointerId);
  if (tFingers.size) {
    tGesture = { at: tCentre(), spread: tSpread(), moved: true };
    return;
  }
  if (tGesture?.moved) return;
  const h = TUN.hit(e.clientX, e.clientY);
  const r = h && T.rings.get(h.n);
  if (!r) return;
  const b = T.geo.bounds(r.key);
  S.sel = null;
  S.seg = h;
  showScreen('ring');
  centerRing(h.n);
  open3D(h.n, (b[h.i] + b[h.i + 1]) / 2);
}
cT.addEventListener('pointerup', tRelease);
cT.addEventListener('pointercancel', () => tFingers.clear());
cT.addEventListener('wheel', (e) => {
  e.preventDefault();
  TUN.zoom(e.deltaY < 0 ? 1.15 : 0.87);
}, { passive: false });
new ResizeObserver(() => S.tun && TUN.resize()).observe(cT);

// --- Ecran Projet --------------------------------------------------------
const dlg = $('projDlg');
const fileName = (p, suffix) => `${p.name.replace(/[^\w -]+/g, '_')}${suffix}`;

// Les projets se preparent dans l'app Preparation (PC). Ici on importe le fichier projet ou le paquet du bureau.
function openProject() {
  $('pErr').textContent = '';
  $('pCancel').hidden = !P;
  $('pDelete').hidden = !P;
  dlg.showModal();
}

async function removeProject() {
  if (!P || !confirm(tr('msg.confirmProject', { p: P.name }))) return;
  await store.deleteProject(P.id);
  PROJECTS = PROJECTS.filter((x) => x !== P);
  await store.setMeta('projects', PROJECTS);
  P = null;
  T = null;
  if (PROJECTS.length) {
    dlg.close();
    await loadProject(PROJECTS[0].id);
  } else openProject();
}

async function addProject(p) {
  const i = PROJECTS.findIndex((x) => x.id === p.id);
  if (i >= 0) PROJECTS[i] = p;
  else PROJECTS.push(p);
  await store.setMeta('projects', PROJECTS);
  await loadProject(p.id);
}

$('pCancel').onclick = () => dlg.close();
$('pDelete').onclick = removeProject;
// Un nouvel appareil peut aussi demarrer avec le paquet envoye par le bureau : il contient le projet.
$('pImport').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    await receiveFile(file);
    dlg.close();
  } catch (err) {
    $('pErr').textContent = err instanceof SyntaxError ? tr('err.notProject') : message(err);
  }
});
$('bNewProject').onclick = () => openProject();
$('project').onchange = (e) => loadProject(e.target.value);

// --- Actions -------------------------------------------------------------
document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => {
  S.moving = null;
  setTool(b.dataset.tool);
}));
$('tunnels').addEventListener('click', (e) => {
  const b = e.target.closest('[data-t]');
  if (b) loadTunnel(b.dataset.t);
});
$('tunnels').addEventListener('change', (e) => e.target.id === 'tunSel' && loadTunnel(e.target.value));
$('fType').onchange = table;
$('fStat').onchange = table;
$('lang').onchange = async (e) => {
  prefs.lang = e.target.value;
  await store.setMeta('lang', prefs.lang);
  applyI18n();
  if (S.v3d) {
    showHelp3D();
    showFreeze();
  }
  if (T) refresh();
};
$('unit').onchange = async (e) => {
  prefs.unit = e.target.value;
  await store.setMeta('unit', prefs.unit);
  if (T) refresh();
};
$('zoom').oninput = (e) => {
  const centre = (scroller.scrollLeft + (scroller.clientWidth - AXIS) / 2) / S.scale;
  S.scale = Number(e.target.value);
  spacer.style.width = T.layout.length * S.scale + AXIS + 'px';
  scroller.scrollLeft = centre * S.scale - (scroller.clientWidth - AXIS) / 2;
  draw();
};
$('goForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const n = Number($('goN').value);
  if (!(n >= 1 && n <= T.total)) return say(tr('msg.ringLimit', { n: T.total }));
  S.ringSel = T.rings.has(n) ? n : null;
  S.sel = null;
  centerRing(n);
  detail();
});
$('author').onchange = (e) => {
  S.author = e.target.value.trim();
  store.setMeta('author', S.author);
};
$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const n = T.lastRing + 1;
  if (n > T.total) return;
  const r = {
    tunnel: T.key, n, key: Number($('addKey').value), opt: 0, pm: null,
    date: $('addDate').value, by: S.author, source: 'saisie', updatedAt: new Date().toISOString(),
  };
  await store.saveRings([r]);
  T.rings.set(n, r);
  S.ringSel = n;
  S.sel = null;
  refresh();
  goToFront();
  say(tr('msg.ringSaved', { n, k: r.key }));
});
$('rfr').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const parsed = parseRFR(await file.text(), P.rfr, P.keyPositions);
    if (parsed.rings[parsed.rings.length - 1].n > T.total) throw new Error(tr('msg.rfrTooLong', { n: T.total }));
    const m = mergeRFR([...T.rings.values()], parsed, T.key, new Date().toISOString());
    await store.saveRings(m.rings);
    m.rings.forEach((r) => T.rings.set(r.n, r));
    if (parsed.offsetM != null) {
      T.offsetM = parsed.offsetM;
      await store.setMeta('offset-' + T.key, parsed.offsetM);
    }
    refresh();
    goToFront();
    say(tr('msg.rfrRead', { n: m.rings.length, a: m.added }) + (m.corrected.length ? tr('msg.rfrFixed', { n: m.corrected.length }) : ''));
  } catch (err) {
    say(message(err));
  }
});
$('bPrint').onclick = async () => {
  await buildReport($('report'), T, S.author);
  await Promise.all([...document.querySelectorAll('#report img')].map((i) => i.decode().catch(() => {})));
  window.print();
};
$('bExcel').onclick = () => exportExcel(T);
$('bBackup').onclick = async () => {
  const data = await store.exportProject(P, { by: S.author });
  saveFile(fileName(P, ` ${S.author || 'data'} ${today()}.json`), JSON.stringify(data), 'application/json');
  say(tr('msg.backup'));
};

// --- Echanges avec le bureau ---------------------------------------------
// Fichier recu, reconnu a son contenu : fichier projet, ou paquet du bureau qui porte aussi le projet.
async function receiveFile(file) {
  const r = await receiveData(await readJSON(file), PROJECTS);
  await addProject(r.project);
  if (r.kind === 'project') return say(tr('msg.projectSaved'));
  say(tr('msg.restored', { r: r.rings, d: r.defects })
    + (r.updated ? ` ${tr('msg.projectUpdated')}` : '')
    + (r.rejected ? ` ${tr('msg.rejected', { n: r.rejected })}` : ''));
}

$('restore').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    await receiveFile(file);
  } catch (err) {
    say(err instanceof SyntaxError ? tr('err.notData') : message(err));
  }
});

// Sur PC, un fichier recu se depose sur la fenetre.
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
window.addEventListener('drop', async (e) => {
  const file = e.dataTransfer?.files[0];
  if (!file) return;
  e.preventDefault();
  try {
    await receiveFile(file);
    if (dlg.open) dlg.close();
  } catch (err) {
    say(err instanceof SyntaxError ? tr('err.notData') : message(err));
  }
});

// Vers le bureau : anneaux, defauts, et seulement les photos nouvelles depuis le dernier envoi.
$('bSend').onclick = async () => {
  if (!P) return;
  const since = await store.getMeta('sent-' + P.id, '');
  const started = new Date().toISOString();
  const data = await store.exportProject(P, { kind: 'to-office', photosSince: since, by: S.author });
  const stamp = new Date().toTimeString().slice(0, 5).replace(':', '');
  const file = packetFile(data, `${P.name} ${S.author || tr('send.field')} ${today()} ${stamp}`);
  const sent = await offerFile(file, {
    title: tr('send.titleOffice'),
    info: tr('send.infoOffice', {
      s: (file.size / 1e6).toFixed(1), r: data.rings.length, d: data.defects.filter((f) => !f.deleted).length, p: data.photos.filter((x) => !x.deleted).length,
    }),
  });
  if (!sent) return;
  await store.setMeta('sent-' + P.id, started);
  say(tr('msg.sent'));
};
window.addEventListener('resize', resize);

(async () => {
  prefs.lang = await store.getMeta('lang', 'fr');
  prefs.unit = await store.getMeta('unit', 'ft');
  $('lang').value = prefs.lang;
  $('unit').value = prefs.unit;
  $('version').textContent = APP_VERSION;
  applyI18n();
  S.author = await store.getMeta('author', '');
  $('author').value = S.author;
  setTool('view');
  navigator.storage?.persist?.(); // limite l'effacement des photos par le navigateur
  PROJECTS = await store.getMeta('projects', []);
  showScreen(PROJECTS.length ? 'ring' : 'data');
  if (PROJECTS.length) await loadProject(await store.getMeta('project'));
  else openProject(null);
  if ('serviceWorker' in navigator) {
    const updating = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => updating && say(tr('msg.updated', { v: APP_VERSION })));
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
