// Onglet Donnees (PC) : verifier et corriger les releves recus, en saisir (carte, formulaire, Excel),
// suivre les reparations. Les fiches gardent le format commun : elles repartent vers les appareils.
import { wrapDeg } from '../js/geometry.js';
import { STATUS, TYPES } from '../js/config.js';
import { store } from '../js/store.js';
import { prefs, t as tr } from '../js/i18n.js';
import { defectRow, ringSpan, sortDefects } from '../js/report.js';
import { compressImage } from '../js/photos.js';
import { RingMap } from './map.js';
import { FIELDS, Inset3D, VIEWS, chartsHtml, chipsHtml, clockText, drawOverview, listsHtml, loadViews, saveViews, setQcTunnel, valueOfDefect } from './expert.js';
import { bindQcForm, holdBlocks, qcFormHtml, qcOn } from '../js/qc.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const when = (iso) => (iso ? new Date(iso).toLocaleString(prefs.lang === 'fr' ? 'fr-FR' : 'en-US', { dateStyle: 'short', timeStyle: 'short' }) : '');
const STAGES = ['found', 'repair', 'after'];

// Position saisie : 3h, 3h30, 3:30, 3 (heures) ou 105° (degres depuis la crown, sens horaire).
export function parsePosition(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(',', '.');
  let m = /^(-?\d+(?:\.\d+)?)\s*°$/.exec(s);
  if (m) return wrapDeg(Number(m[1]));
  m = /^(\d{1,2})(?:\s*[h:]\s*(\d{1,2})?)?$/.exec(s);
  if (m && Number(m[1]) <= 12 && (!m[2] || Number(m[2]) < 60)) return wrapDeg((Number(m[1]) % 12) * 30 + (Number(m[2] || 0) / 60) * 30);
  return null;
}

// Libelle ou code -> code (types, statuts, gravites), dans les deux langues.
function codeOf(v, codes, label) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  const keep = prefs.lang;
  try {
    for (const lang of ['fr', 'en']) {
      prefs.lang = lang;
      const hit = codes.find((c) => String(c).toLowerCase() === s || label(c).toLowerCase() === s);
      if (hit !== undefined) return hit;
    }
  } finally {
    prefs.lang = keep;
  }
  return null;
}
const typeOf = (v) => codeOf(v, Object.keys(TYPES), (k) => tr('tool.' + k));
const statOf = (v) => codeOf(v, STATUS, (k) => tr('st.' + k)) ?? (v ? null : 'open');
const sevOf = (v) => codeOf(v, [1, 2, 3], (g) => tr('sev.' + g)) ?? (String(v ?? '').trim() ? null : 1);

/** Points d'un defaut saisi par anneau et position ; fin pour les fissures et zones. */
export function pointsOf(type, n1, d1, n2, d2) {
  if (!TYPES[type].line) return [{ r: n1 + 0.5, d: d1 }];
  if (n2 == null || d2 == null) return null;
  if (!TYPES[type].closed) return [{ r: n1 + 0.5, d: d1 }, { r: n2 + 0.5, d: d2 }];
  const [a, b] = [Math.min(n1, n2), Math.max(n1, n2) + 0.98];
  return [{ r: a, d: d1 }, { r: b, d: d1 }, { r: b, d: d2 }, { r: a, d: d2 }];
}

/** Lignes collees depuis Excel : anneau, position, type, gravite, statut, date, par, note, anneau fin, position fin. */
export function parsePaste(text, total) {
  const out = [];
  const errors = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const c = line.split(/\t|;/).map((x) => x.trim());
    if (i === 0 && !/^\d/.test(c[0])) return; // ligne d'en-tete
    const n = Number(c[0]);
    const d = parsePosition(c[1]);
    const type = typeOf(c[2]);
    const g = sevOf(c[3]);
    const stat = statOf(c[4]);
    const n2 = c[8] ? Number(c[8]) : null;
    const d2 = c[9] ? parsePosition(c[9]) : null;
    const bad = !(Number.isInteger(n) && n >= 1 && n <= total) ? 'dt.e.ring' : d == null ? 'dt.e.pos' : !type ? 'dt.e.type' : g == null ? 'dt.e.sev' : !stat ? 'dt.e.stat'
      : TYPES[type].line && !(Number.isInteger(n2) && n2 >= 1 && n2 <= total && d2 != null) ? 'dt.e.end' : null;
    if (bad) return errors.push(tr(bad, { l: i + 1 }));
    out.push({ type, pts: pointsOf(type, n, d, n2, d2), g, stat, date: c[5] || today(), by: c[6] || '', note: c[7] || '' });
  });
  return { rows: out, errors };
}

// Doublons possibles : meme type, anneaux voisins, moins de 15 degres d'ecart.
function duplicates(list) {
  const dup = new Set();
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i];
    const b = list[j];
    if (a.type !== b.type) continue;
    if (Math.abs(a.pts[0].r - b.pts[0].r) < 1 && Math.abs(wrapDeg(a.pts[0].d - b.pts[0].d)) < 15) {
      dup.add(a.id);
      dup.add(b.id);
    }
  }
  return dup;
}

export class DataTab {
  /** app : { project(), tunnels(), author(), say(msg), reload() } */
  constructor(app) {
    this.app = app;
    // Champs des listes (stat, g, type, ver, by) : plusieurs valeurs possibles, vide = tout.
    this.F = { tunnel: '', type: [], stat: [], g: [], ver: [], by: [], qc: [], from: '', to: '', r1: '', r2: '', q: '', dup: false };
    this.sel = null;
    this.checked = new Set();
    this.moving = null;
    this.views = loadViews();
    this.map = new RingMap($('dtScroller'), {
      pick: (f, n) => this.select(f?.id ?? null, !!f, n),
      place: (type, pts) => this.place(type, pts),
      brush: (a, b) => this.setRings(a, b),
      hover: (p) => this.status(p),
      view: () => this.onView(),
    });
    this.v3d = new Inset3D($('xp3d'), $('xp3dMsg'));
    this.bind();
    this.applyViews();
  }

  // --- zones de l'ecran ------------------------------------------------------------
  applyViews() {
    for (const k of VIEWS) document.querySelectorAll(`#data [data-view="${k}"]`).forEach((el) => (el.hidden = !this.views[k]));
    $('xpViewList').querySelectorAll('input[data-v]').forEach((i) => (i.checked = !!this.views[i.dataset.v]));
    $('data').classList.toggle('xp-nofilters', !this.views.filters);
    $('data').classList.toggle('xp-nodetail', !this.views.detail);
    if (this.T && $('data').hidden === false) this.refresh();
  }

  setView(k, on) {
    this.views[k] = on;
    saveViews(this.views);
    this.applyViews();
  }

  setRings(a, b) {
    this.F.r1 = String(a);
    this.F.r2 = String(b);
    $('dtR1').value = this.F.r1;
    $('dtR2').value = this.F.r2;
    this.refresh();
  }

  // Position sous le pointeur, dans la barre d'etat et l'etiquette du reticule.
  status(p) {
    const T = this.T;
    if (!T || !p) {
      this.map.label = '';
      $('xpCursor').textContent = '';
      return;
    }
    const n = Math.floor(p.r);
    const ring = T.rings.get(n);
    const seg = ring ? T.geo.segAt(ring.key, p.d) : '–';
    this.map.label = `${n} · ${clockText(p.d)} · ${seg}`;
    $('xpCursor').textContent = tr('xp.cursor', { n, p: clockText(p.d), s: seg, c: T.clientCh(n), t: T.tunnelCh(n) });
  }

  // La carte a bouge : vue d'ensemble et 3D suivent (la 3D attend que le defilement s'arrete).
  onView() {
    if (this.views.overview) this.overview();
    if (!this.views.v3d || this.T?.defects.some((f) => f.id === this.sel)) return;
    clearTimeout(this.follow);
    this.follow = setTimeout(() => this.show3D(), 180);
  }

  overview() {
    const T = this.T;
    if (!T || !this.list) return;
    drawOverview($('xpOverview'), T, T.defects, this.list, this.map.visible(), this.map.band);
  }

  show3D() {
    const T = this.T;
    if (!T || !this.views.v3d || $('data').hidden) return;
    const f = T.defects.find((x) => x.id === this.sel);
    const v = this.map.visible();
    const ring = f ? Math.floor(f.pts[0].r) : v ? Math.round((v[0] + v[1]) / 2) : 1;
    $('xp3dRing').textContent = tr('xp.ring3d', { n: ring });
    this.v3d.show({ T, list: this.list, ring, sel: this.sel, c: this.map.c });
  }

  get T() {
    return this.app.tunnels().find((t) => t.id === this.F.tunnel) ?? this.app.tunnels()[0];
  }

  // --- affichage ---------------------------------------------------------------
  show() {
    const P = this.app.project();
    if (!P) return;
    const tunnels = this.app.tunnels();
    if (!tunnels.some((t) => t.id === this.F.tunnel)) this.F.tunnel = tunnels[0]?.id ?? '';
    $('dtTunnel').innerHTML = tunnels.map((t) => `<option value="${esc(t.id)}">${esc(t.tbm ? `${t.tbm} · ${t.name}` : t.name)}</option>`).join('');
    $('dtTunnel').value = this.F.tunnel;
    const T = this.T;
    $('dtR1').max = $('dtR2').max = T.total;
    $('nN1').max = $('nN2').max = T.total;
    this.refresh();
  }

  // Defauts retenus par tous les filtres, sauf eventuellement un champ des listes (pour leurs comptes).
  filtered(skip = null, known = null) {
    const F = this.F;
    const T = this.T;
    setQcTunnel(T);
    if (!qcOn(T)) F.qc = [];
    const dup = known ?? duplicates(T.defects);
    this.dup = dup;
    const q = F.q.trim().toLowerCase();
    return sortDefects(T.defects).filter((f) => {
      const [a, b] = ringSpan(f);
      return FIELDS.every((k) => k === skip || !F[k].length || F[k].includes(valueOfDefect[k](f)))
        && (!F.from || (f.date || '') >= F.from) && (!F.to || (f.date || '') <= F.to)
        && (!F.r1 || b >= Number(F.r1)) && (!F.r2 || a <= Number(F.r2))
        && (!F.dup || dup.has(f.id)) && (!q || `${f.note} ${f.by}`.toLowerCase().includes(q));
    });
  }

  // Une valeur des listes ou d'un graphique : ajoutee ou retiree de la selection.
  toggle(field, raw) {
    const v = field === 'g' ? Number(raw) : raw;
    const cur = this.F[field];
    this.F[field] = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    this.refresh();
  }

  clearChip(k) {
    const F = this.F;
    if (FIELDS.includes(k)) F[k] = [];
    if (k === 'rings') F.r1 = F.r2 = '';
    if (k === 'dates') F.from = F.to = '';
    if (k === 'q') F.q = '';
    if (k === 'dup') F.dup = false;
    this.syncInputs();
    this.refresh();
  }

  syncInputs() {
    const F = this.F;
    for (const [id, k] of [['dtFrom', 'from'], ['dtTo', 'to'], ['dtR1', 'r1'], ['dtR2', 'r2'], ['dtQ', 'q']]) $(id).value = F[k];
    $('dtDup').checked = F.dup;
  }

  refresh() {
    const T = this.T;
    if (!T) return;
    const list = this.filtered();
    this.list = list;
    const F = this.F;
    this.map.band = F.r1 || F.r2 ? [Number(F.r1) || 1, Number(F.r2) || T.total] : null;
    this.map.set(T, list);
    this.map.sel = this.sel;
    this.map.draw();
    const todo = T.defects.filter((f) => !f.verified).length;
    $('dtCount').textContent = tr('dt.count', { n: list.length, t: T.defects.length, v: todo, d: this.dup.size });
    $('xpChips').innerHTML = chipsHtml(F);
    $('xpSelN').textContent = tr('xp.selN', { n: list.length, t: T.defects.length });
    if (this.views.filters) $('xpLists').innerHTML = listsHtml(T, F, (k) => this.filtered(k, this.dup));
    if (this.views.charts) $('xpCharts').innerHTML = chartsHtml(list, F);
    if (this.views.overview) this.overview();
    if (this.views.v3d) this.show3D();
    const qc = qcOn(T);
    $('dtRows').innerHTML = list.map((f) => {
      const r = defectRow(f, T);
      const qcCells = qc ? `<td>${esc(r.measure)}</td><td>${r.qc ? `<span class="qc-badge ${r.qcLevel}" title="${esc(r.due)}">${esc(r.qc)}</span>` : ''}</td>` : '';
      const on = f.id === this.sel ? ' class="on"' : '';
      return `<tr data-id="${esc(f.id)}"${on}><td><input type="checkbox" data-chk="${esc(f.id)}"${this.checked.has(f.id) ? ' checked' : ''} aria-label="${esc(tr('dt.check'))}"></td>
        <td>${r.rings}</td><td>${esc(r.station)}</td><td>${esc(r.segment)}</td><td>${r.position}</td>
        <td><i class="dot" style="background:var(--${f.type})"></i>${esc(r.type)}${this.dup.has(f.id) ? ` <span class="pp-badge warn">${tr('dt.dup')}</span>` : ''}</td>
        <td><span class="pill g${esc(f.g)}">${esc(r.severity)}</span></td><td>${esc(r.status)}</td>${qcCells}
        <td>${f.verified ? `<span class="pp-badge ok" title="${esc(`${f.verified.by || ''} ${when(f.verified.at)}`)}">✓</span>` : ''}</td>
        <td>${r.photos || ''}</td><td>${esc(r.date)}</td><td>${esc(r.by)}</td><td class="pp-note">${esc(r.note)}</td><td class="small empty">${esc(when(f.updatedAt))}</td></tr>`;
    }).join('') || `<tr><td colspan="${qc ? 16 : 14}" class="empty">${tr('dt.none')}</td></tr>`;
    document.querySelectorAll('#data th[data-qc]').forEach((th) => (th.hidden = !qc));
    $('dtBulk').hidden = !this.checked.size;
    $('dtBulkN').textContent = tr('dt.checked', { n: this.checked.size });
    this.detail();
  }

  select(id, fromMap = false, ring = null) {
    this.sel = id;
    this.map.sel = id;
    this.refresh();
    const f = this.T.defects.find((x) => x.id === id);
    if (f && !fromMap) this.map.center(ringSpan(f)[0]);
    if (f) $('dtRows').querySelector(`tr[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
    if (!f && ring) $('nN1').value = ring;
  }

  // --- fiche -----------------------------------------------------------------------
  detail() {
    const box = $('dtDetail');
    const T = this.T;
    const f = T.defects.find((x) => x.id === this.sel);
    if (!f) {
      box.innerHTML = `<h2>${tr('dt.detail')}</h2><p class="empty">${tr('dt.pickHint')}</p>`;
      return;
    }
    const r = defectRow(f, T);
    const types = Object.keys(TYPES).filter((k) => !!TYPES[k].line === !!TYPES[f.type].line);
    const opts = (list, cur, label) => list.map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(label(v))}</option>`).join('');
    const hist = f.history ?? [];
    box.innerHTML = `<h2>${esc(r.type)} · ${tr('col.ring')} ${r.rings}</h2>
      <dl class="kv"><dt>${tr('col.station')}</dt><dd>${esc(r.station)}</dd><dt>${tr('col.tunnelCh')}</dt><dd>${esc(T.tunnelCh(ringSpan(f)[0]))}</dd>
      <dt>${tr('col.segment')}</dt><dd>${esc(r.segment)}</dd><dt>${tr('col.position')}</dt><dd>${r.position}</dd>
      ${r.lengthText ? `<dt>${tr('col.length')}</dt><dd>${r.lengthText}</dd>` : ''}<dt>${tr('dt.changed')}</dt><dd>${esc(when(f.updatedAt))}</dd></dl>
      <label class="pp-check"><input type="checkbox" id="xV"${f.verified ? ' checked' : ''}> ${tr('dt.verified')}${f.verified ? ` <span class="empty small">${esc(tr('dt.verifiedBy', { b: f.verified.by || '–', d: when(f.verified.at) }))}</span>` : ''}</label>
      ${types.length > 1 ? `<label class="f">${tr('col.type')} <select id="xT">${opts(types, f.type, (k) => tr('tool.' + k))}</select></label>` : ''}
      <div class="row2"><label class="f">${tr('col.severity')} <select id="xG">${opts([1, 2, 3], f.g, (g) => tr('sev.' + g))}</select></label>
      <label class="f">${tr('col.status')} <select id="xS">${opts(STATUS, f.stat, (s) => tr('st.' + s))}</select></label></div>
      <div class="row2"><label class="f">${tr('d.date')} <input id="xD" type="date" value="${esc(f.date)}"></label>
      <label class="f">${tr('d.by')} <input id="xB" value="${esc(f.by)}"></label></div>
      <label class="f">${tr('col.note')} <textarea id="xN" rows="2">${esc(f.note)}</textarea></label>
      ${qcFormHtml(f, T, 'x', esc, true)}
      <h3>${tr('dt.photos')}</h3>
      <div class="thumbs pp-thumbs" id="xThumbs"></div>
      <div class="row2"><select id="xStage" aria-label="${esc(tr('dt.stage'))}">${STAGES.map((s) => `<option value="${s}">${tr('dt.stage.' + s)}</option>`).join('')}</select>
      <label class="btn"><span>${tr('d.addPhotos')}</span><input id="xPhoto" type="file" accept="image/*" multiple class="vh"></label></div>
      <h3>${tr('dt.history')}</h3>
      <ol class="pp-hist">${hist.length ? hist.map((h) => `<li><b>${esc(h.date)}</b> · ${esc(tr('st.' + h.stat))}${h.by ? ` · ${esc(h.by)}` : ''}${h.note ? `<br><span class="empty">${esc(h.note)}</span>` : ''}</li>`).join('') : `<li class="empty">${tr('dt.noHistory')}</li>`}</ol>
      <form id="xHist" class="box flat"><div class="row2"><label class="f">${tr('d.date')} <input id="hD" type="date" value="${today()}"></label>
        <label class="f">${tr('col.status')} <select id="hS">${opts(STATUS, f.stat === 'open' ? 'repair' : f.stat, (s) => tr('st.' + s))}</select></label></div>
        <label class="f">${tr('col.note')} <input id="hN" placeholder="${esc(tr('dt.histPh'))}"></label>
        <button class="btn" type="submit">${tr('dt.histAdd')}</button></form>
      <div class="switch"><button class="btn" id="xMove" type="button">${tr(TYPES[f.type].line ? 'd.moveLine' : 'd.movePoint')}</button>
      <button class="btn danger" id="xDel" type="button">${tr('d.delete')}</button></div>`;
    const change = (id, apply) => ($(id).onchange = async (e) => {
      apply(e.target.value);
      await this.save(f);
    });
    if ($('xT')) change('xT', (v) => (f.type = v));
    change('xG', (v) => (f.g = Number(v)));
    change('xS', (v) => this.setStat(f, v, ''));
    change('xD', (v) => (f.date = v));
    change('xB', (v) => (f.by = v));
    change('xN', (v) => (f.note = v));
    bindQcForm(f, 'x', { $, save: () => this.save(f), author: () => this.app.author(), say: (m) => this.app.say(m) });
    $('xV').onchange = async (e) => {
      if (e.target.checked) f.verified = { by: this.app.author(), at: new Date().toISOString() };
      else delete f.verified;
      await this.save(f);
    };
    $('xHist').onsubmit = async (e) => {
      e.preventDefault();
      this.setStat(f, $('hS').value, $('hN').value.trim(), $('hD').value || today());
      await this.save(f);
    };
    $('xPhoto').onchange = (e) => this.addPhotos(f, [...e.target.files], $('xStage').value);
    $('xMove').onclick = () => {
      this.moving = f.id;
      this.tool(f.type);
      this.app.say(tr(TYPES[f.type].line ? 'msg.lineHint' : 'msg.moveHint'));
    };
    $('xDel').onclick = () => this.remove([f]);
    this.thumbs(f);
  }

  // Changement de statut : une etape s'ajoute au suivi des reparations.
  // Point d'arret EOR (option du projet) : refuse tant que le visa manque. Retourne false si refuse.
  setStat(f, stat, note, date = today()) {
    if (stat === f.stat && !note) return true;
    if (stat !== f.stat && holdBlocks(f, this.T, stat)) {
      this.app.say(tr('q.hold'));
      return false;
    }
    f.history = [...(f.history ?? []), { date, stat, by: this.app.author(), note, at: new Date().toISOString() }];
    f.stat = stat;
    return true;
  }

  async thumbs(f) {
    const photos = await store.photosOf(f.id);
    const box = $('xThumbs');
    if (!box || this.sel !== f.id) return;
    box.innerHTML = photos.map((p) => `<figure><img alt="" src="${esc(p.data)}" data-open="${esc(p.id)}"><figcaption>${tr('dt.stage.' + (p.stage ?? 'found'))}</figcaption>
      <button class="btn mini danger" type="button" data-del="${esc(p.id)}" aria-label="${tr('act.delete')}">×</button></figure>`).join('');
    box.onclick = async (e) => {
      const shown = photos.find((p) => p.id === e.target.dataset.open);
      if (shown) {
        $('ppPhoto').src = shown.data;
        $('ppPhotoDlg').showModal();
      }
      const gone = photos.find((p) => p.id === e.target.dataset.del);
      if (gone && confirm(tr('msg.confirmPhoto'))) {
        await store.savePhoto({ ...gone, data: '', deleted: true, updatedAt: new Date().toISOString() });
        f.photos = Math.max(0, (f.photos ?? 1) - 1);
        await this.save(f);
      }
    };
  }

  async addPhotos(f, files, stage) {
    let done = 0;
    for (const file of files) {
      try {
        const now = new Date().toISOString();
        await store.savePhoto({ id: crypto.randomUUID(), defect: f.id, tunnel: f.tunnel, data: await compressImage(file), by: this.app.author(), stage, createdAt: now, updatedAt: now });
        done++;
      } catch {
        this.app.say(tr('msg.photoFail'));
      }
    }
    if (!done) return;
    f.photos = (f.photos ?? 0) + done;
    await this.save(f);
    this.app.say(tr('msg.photoAdded', { n: done }));
  }

  // --- enregistrement ------------------------------------------------------------
  async save(f) {
    f.updatedAt = new Date().toISOString();
    await store.saveDefect(f);
    this.refresh();
  }

  async create(rows) {
    const T = this.T;
    const made = rows.map((x) => ({ id: crypto.randomUUID(), tunnel: T.key, type: x.type, pts: x.pts, g: x.g, stat: x.stat, date: x.date, by: x.by || this.app.author(), note: x.note, updatedAt: new Date().toISOString() }));
    for (const f of made) await store.saveDefect(f);
    T.defects.push(...made);
    return made;
  }

  async place(type, pts) {
    const T = this.T;
    const moving = T.defects.find((f) => f.id === this.moving);
    this.tool('view');
    if (moving) {
      moving.pts = pts;
      this.moving = null;
      this.sel = moving.id;
      await this.save(moving);
      return this.app.say(tr('msg.moved'));
    }
    const [f] = await this.create([{ type, pts, g: 1, stat: STATUS[0], date: today(), by: '', note: '' }]);
    this.sel = f.id;
    this.refresh();
    this.app.say(tr('msg.saved', { type: tr('tool.' + type) }));
  }

  async remove(list) {
    if (!list.length || !confirm(list.length > 1 ? tr('dt.confirmDel', { n: list.length }) : tr('msg.confirmDelete'))) return;
    const T = this.T;
    for (const f of list) {
      f.deleted = true;
      f.updatedAt = new Date().toISOString();
      await store.saveDefect(f);
      for (const p of await store.photosOf(f.id)) await store.savePhoto({ ...p, data: '', deleted: true, updatedAt: f.updatedAt });
      this.checked.delete(f.id);
    }
    T.defects = T.defects.filter((f) => !f.deleted);
    if (list.some((f) => f.id === this.sel)) this.sel = null;
    this.refresh();
    this.app.say(tr('msg.deleted'));
  }

  tool(k) {
    this.map.tool = k;
    this.map.canvas.style.cursor = k === 'view' ? '' : 'crosshair';
    document.querySelectorAll('#dtTools [data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === k));
  }

  // --- commandes -------------------------------------------------------------------
  bind() {
    const F = this.F;
    const filters = { dtTunnel: 'tunnel', dtFrom: 'from', dtTo: 'to', dtR1: 'r1', dtR2: 'r2', dtQ: 'q' };
    for (const [id, k] of Object.entries(filters)) {
      $(id).addEventListener(id === 'dtQ' ? 'input' : 'change', (e) => {
        F[k] = e.target.value;
        if (k === 'tunnel') {
          this.sel = null;
          this.checked.clear();
          return this.show();
        }
        this.refresh();
      });
    }
    $('dtDup').onchange = (e) => {
      F.dup = e.target.checked;
      this.refresh();
    };
    $('dtReset').onclick = () => {
      Object.assign(F, { type: [], stat: [], g: [], ver: [], by: [], qc: [], from: '', to: '', r1: '', r2: '', q: '', dup: false });
      this.syncInputs();
      this.refresh();
    };
    // Listes liees, pastilles et graphiques : un clic filtre tout l'ecran.
    $('xpLists').addEventListener('click', (e) => {
      const clear = e.target.closest('[data-clear]');
      if (clear) return this.clearChip(clear.dataset.clear);
      const b = e.target.closest('[data-f]');
      if (b) this.toggle(b.dataset.f, b.dataset.v);
    });
    $('xpChips').addEventListener('click', (e) => {
      const c = e.target.closest('[data-chip]');
      if (c) this.clearChip(c.dataset.chip);
    });
    $('xpCharts').addEventListener('click', (e) => {
      const g = e.target.closest('[data-f], [data-week]');
      if (!g) return;
      if (g.dataset.f) return this.toggle(g.dataset.f, g.dataset.v);
      const same = F.from === g.dataset.week && F.to === g.dataset.end;
      F.from = same ? '' : g.dataset.week;
      F.to = same ? '' : g.dataset.end;
      this.syncInputs();
      this.refresh();
    });
    // Vue d'ensemble : cliquer ou glisser deplace la carte.
    const ov = $('xpOverview');
    const jump = (e) => {
      const T = this.T;
      if (!T) return;
      const b = ov.getBoundingClientRect();
      const n = Math.max(1, Math.min(T.total, Math.round(1 + ((e.clientX - b.left) / b.width) * T.total)));
      this.map.center(n);
    };
    ov.addEventListener('pointerdown', (e) => {
      ov.setPointerCapture(e.pointerId);
      jump(e);
    });
    ov.addEventListener('pointermove', (e) => e.buttons && jump(e));
    // Ouvrir et fermer les zones de l'ecran.
    $('data').addEventListener('click', (e) => {
      const x = e.target.closest('[data-close]');
      if (x) this.setView(x.dataset.close, false);
    });
    $('xpViewList').addEventListener('change', (e) => {
      if (e.target.dataset.v) this.setView(e.target.dataset.v, e.target.checked);
    });
    $('xpViewList').addEventListener('click', (e) => {
      const all = e.target.closest('[data-all]');
      if (!all) return;
      for (const k of VIEWS) this.views[k] = all.dataset.all === 'on' || k === 'map' || k === 'table';
      saveViews(this.views);
      this.applyViews();
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#xpViews')) $('xpViews').open = false;
    });
    $('xp3dModes').addEventListener('click', (e) => {
      const b = e.target.closest('[data-m3d]');
      if (!b) return;
      $('xp3dModes').querySelectorAll('[data-m3d]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      this.v3d.setMode(b.dataset.m3d);
    });
    $('dtTools').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tool]');
      if (b) {
        this.moving = null;
        this.tool(b.dataset.tool);
      }
    });
    $('dtZoom').oninput = (e) => this.map.zoom(Number(e.target.value));
    $('dtGo').onsubmit = (e) => {
      e.preventDefault();
      const n = Number($('dtGoN').value);
      if (n >= 1 && n <= this.T.total) this.map.center(n);
    };
    $('dtRows').addEventListener('click', (e) => {
      if (e.target.dataset.chk) {
        if (e.target.checked) this.checked.add(e.target.dataset.chk);
        else this.checked.delete(e.target.dataset.chk);
        $('dtBulk').hidden = !this.checked.size;
        $('dtBulkN').textContent = tr('dt.checked', { n: this.checked.size });
        return;
      }
      const tr_ = e.target.closest('tr[data-id]');
      if (tr_) this.select(tr_.dataset.id);
    });
    $('dtAll').onchange = (e) => {
      this.checked = new Set(e.target.checked ? this.list.map((f) => f.id) : []);
      this.refresh();
    };
    const picked = () => this.T.defects.filter((f) => this.checked.has(f.id));
    $('dtBulkVer').onclick = async () => {
      const at = new Date().toISOString();
      for (const f of picked()) {
        f.verified = { by: this.app.author(), at };
        f.updatedAt = at;
        await store.saveDefect(f);
      }
      this.app.say(tr('dt.bulkDone', { n: this.checked.size }));
      this.refresh();
    };
    $('dtBulkStat').onchange = async (e) => {
      if (!e.target.value) return;
      for (const f of picked()) {
        if (!this.setStat(f, e.target.value, '')) continue;
        f.updatedAt = new Date().toISOString();
        await store.saveDefect(f);
      }
      this.app.say(tr('dt.bulkDone', { n: this.checked.size }));
      e.target.value = '';
      this.refresh();
    };
    $('dtBulkDel').onclick = () => this.remove(picked());

    // Saisie par formulaire.
    const syncEnd = () => {
      const line = !!TYPES[$('nT').value]?.line;
      $('nEnd').hidden = !line;
    };
    $('nT').onchange = syncEnd;
    $('dtNew').onsubmit = async (e) => {
      e.preventDefault();
      const T = this.T;
      const type = $('nT').value;
      const n1 = Number($('nN1').value);
      const d1 = parsePosition($('nP1').value);
      const n2 = $('nN2').value ? Number($('nN2').value) : null;
      const d2 = parsePosition($('nP2').value);
      const err = !(n1 >= 1 && n1 <= T.total) ? 'dt.e.ring' : d1 == null ? 'dt.e.pos' : TYPES[type].line && !(n2 >= 1 && n2 <= T.total && d2 != null) ? 'dt.e.end' : null;
      if (err) return this.app.say(tr(err, { l: '' }));
      const [f] = await this.create([{ type, pts: pointsOf(type, n1, d1, n2, d2), g: Number($('nG').value), stat: $('nS').value, date: $('nD').value || today(), by: $('nB').value.trim(), note: $('nNote').value.trim() }]);
      $('nNote').value = '';
      this.sel = f.id;
      this.refresh();
      this.map.center(n1);
      this.app.say(tr('msg.saved', { type: tr('tool.' + type) }));
    };
    $('dtPaste').oninput = () => {
      const r = parsePaste($('dtPaste').value, this.T.total);
      this.pasted = r.rows;
      $('dtPasteInfo').innerHTML = esc(tr('dt.pasteInfo', { n: r.rows.length, e: r.errors.length })) + (r.errors.length ? `<br>${r.errors.slice(0, 6).map(esc).join('<br>')}` : '');
      $('dtPasteGo').disabled = !r.rows.length;
    };
    $('dtPasteGo').onclick = async () => {
      const made = await this.create(this.pasted ?? []);
      $('dtPaste').value = '';
      $('dtPasteInfo').textContent = '';
      $('dtPasteGo').disabled = true;
      this.refresh();
      this.app.say(tr('dt.pasted', { n: made.length }));
    };
    $('ppPhotoDlg').onclick = () => $('ppPhotoDlg').close();
    syncEnd();
  }

  // Textes des listes (apres un changement de langue).
  labels() {
    const types = Object.keys(TYPES);
    $('xpViewList').innerHTML = VIEWS.map((k) => `<label class="pp-check"><input type="checkbox" data-v="${k}"${this.views?.[k] ? ' checked' : ''}> ${tr('xp.v.' + k)}</label>`).join('')
      + `<div class="switch"><button class="btn mini" type="button" data-all="on">${tr('xp.allOn')}</button><button class="btn mini" type="button" data-all="min">${tr('xp.minimal')}</button></div>`;
    $('dtBulkStat').innerHTML = `<option value="">${tr('dt.bulkStat')}</option>` + STATUS.map((s) => `<option value="${s}">${tr('st.' + s)}</option>`).join('');
    $('nT').innerHTML = types.map((k) => `<option value="${k}">${tr('tool.' + k)}</option>`).join('');
    $('nG').innerHTML = [1, 2, 3].map((g) => `<option value="${g}">${tr('sev.' + g)}</option>`).join('');
    $('nS').innerHTML = STATUS.map((s) => `<option value="${s}">${tr('st.' + s)}</option>`).join('');
    $('nD').value ||= today();
    if (this.T && !$('data').hidden) this.refresh();
    $('nT').onchange();
  }
}
