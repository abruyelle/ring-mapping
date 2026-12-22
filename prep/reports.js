// Onglet Rapports (PC) : en-tete du document, contenu, filtres, apercu page par page, impression PDF
// et classeur Excel detaille. Rapports d'inspection, periodique (jour / semaine) et statistiques.
import { STATUS, TYPES } from '../js/config.js';
import { store } from '../js/store.js';
import { lenNumber, t as tr, unitName } from '../js/i18n.js';
import { defectRow, ringSpan, sortDefects, stripImage } from '../js/report.js';
import { bars, columns } from './charts.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const today = () => iso(new Date());
const RINGS_PER_STRIP = 100;
const CONTENT = ['cover', 'map', 'table', 'photos', 'stats', 'rings'];
const DEFAULTS = {
  inspection: { cover: true, map: true, table: true, photos: true, stats: false, rings: false },
  periodic: { cover: true, map: true, table: true, photos: false, stats: false, rings: true },
  stats: { cover: true, map: false, table: false, photos: false, stats: true, rings: false },
};
const HEAD = ['title', 'client', 'doc', 'rev', 'author', 'checker'];

/** Debut et fin (inclus, AAAA-MM-JJ) d'une periode type ; null : pas de limite. */
export function periodRange(kind, from, to, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const add = (x, n) => new Date(x.getFullYear(), x.getMonth(), x.getDate() + n);
  const monday = add(d, -((d.getDay() + 6) % 7));
  switch (kind) {
    case 'today': return [iso(d), iso(d)];
    case 'yesterday': return [iso(add(d, -1)), iso(add(d, -1))];
    case 'd7': return [iso(add(d, -6)), iso(d)];
    case 'week': return [iso(monday), iso(add(monday, 6))];
    case 'lastWeek': return [iso(add(monday, -7)), iso(add(monday, -1))];
    case 'month': return [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
    case 'lastMonth': return [iso(new Date(d.getFullYear(), d.getMonth() - 1, 1)), iso(new Date(d.getFullYear(), d.getMonth(), 0))];
    case 'custom': return [from || null, to || null];
    default: return [null, null];
  }
}
const inRange = (date, [a, b]) => !!date && (!a || date >= a) && (!b || date <= b);

/** Date de cloture d'un defaut : derniere etape "clos" du suivi, sinon sa derniere modification s'il est clos. */
export function closedOn(f) {
  const h = [...(f.history ?? [])].reverse().find((x) => x.stat === 'closed');
  if (h) return h.date;
  return f.stat === 'closed' ? (f.updatedAt ?? '').slice(0, 10) || null : null;
}

// Lundi de la semaine d'une date (tendance hebdomadaire).
const weekOf = (date) => {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return iso(d);
};

/** Donnees des graphiques d'un tunnel (aussi utilisees par les tests). */
export function statsOf(T, list) {
  const count = (keys, key) => keys.map((k) => ({ label: k.label, value: list.filter((f) => key(f) === k.k).length }));
  const byType = count(Object.keys(TYPES).map((k) => ({ k, label: tr('tool.' + k) })), (f) => f.type);
  const bySev = count([1, 2, 3].map((g) => ({ k: g, label: tr('sev.' + g) })), (f) => f.g);
  const byStat = count(STATUS.map((s) => ({ k: s, label: tr('st.' + s) })), (f) => f.stat);
  const segOf = (f) => {
    const ring = T.rings.get(ringSpan(f)[0]);
    return ring ? T.geo.segAt(ring.key, f.pts[0].d) : null;
  };
  const bySeg = count(T.geo.names.map((k) => ({ k, label: k })), segOf);
  const byClock = Array.from({ length: 12 }, (_, i) => ({
    label: (i === 0 ? 12 : i) + 'h',
    value: list.filter((f) => Math.round((((f.pts[0].d % 360) + 360) % 360) / 30) % 12 === i).length,
  }));
  const last = Math.max(T.lastRing, ...list.map((f) => ringSpan(f)[1]), 1);
  const step = [10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => last / s <= 14) ?? 2000;
  const byRange = Array.from({ length: Math.ceil(last / step) }, (_, i) => ({
    label: String(i * step + 1),
    value: list.filter((f) => Math.floor((ringSpan(f)[0] - 1) / step) === i).length,
  }));
  const dated = list.map((f) => f.date).filter(Boolean).sort();
  const byWeek = [];
  if (dated.length) {
    let w = weekOf(dated[0]);
    const end = weekOf(dated[dated.length - 1]);
    let guard = 0;
    while (w <= end && guard++ < 160) {
      const ww = w;
      byWeek.push({ label: ww.slice(5), value: list.filter((f) => f.date && weekOf(f.date) === ww).length });
      const d = new Date(w + 'T12:00:00');
      d.setDate(d.getDate() + 7);
      w = iso(d);
    }
  }
  return { byType, bySev, byStat, bySeg, byClock, byRange, byWeek, step };
}

// Image reduite (logos) : PNG, transparence gardee.
function logoData(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('rp.e.logo'));
    };
    img.src = url;
  });
}

export class ReportsTab {
  /** app : { project(), tunnels(), author(), say(msg) } */
  constructor(app) {
    this.app = app;
    this.S = null;
    this.bind();
  }

  // --- reglages ---------------------------------------------------------------
  async show() {
    const P = this.app.project();
    if (!P) return;
    const saved = await store.getMeta('report-' + P.id, null);
    this.S = {
      head: { title: '', client: '', doc: '', rev: 'A', author: this.app.author(), checker: '', logo1: '', logo2: '', ...(saved?.head ?? {}) },
      kind: saved?.kind ?? 'inspection',
      content: { ...DEFAULTS[saved?.kind ?? 'inspection'], ...(saved?.content ?? {}) },
      period: saved?.period ?? 'all', from: saved?.from ?? '', to: saved?.to ?? '',
      r1: saved?.r1 ?? '', r2: saved?.r2 ?? '',
      tunnels: saved?.tunnels ?? [], types: saved?.types ?? [], stats: saved?.stats ?? [], verified: !!saved?.verified,
    };
    this.fill();
    this.preview();
  }

  fill() {
    const S = this.S;
    for (const k of HEAD) $('rh-' + k).value = S.head[k] ?? '';
    for (const i of [1, 2]) {
      const src = S.head['logo' + i];
      $('rhLogo' + i).innerHTML = src ? `<img alt="" src="${esc(src)}"><button class="btn mini" type="button" data-unlogo="${i}">${tr('act.delete')}</button>` : `<span class="empty small">${tr('rp.noLogo')}</span>`;
    }
    $('rpKind').value = S.kind;
    $('rpPeriod').value = S.period;
    $('rpFrom').value = S.from;
    $('rpTo').value = S.to;
    $('rpCustom').hidden = S.period !== 'custom';
    $('rpR1').value = S.r1;
    $('rpR2').value = S.r2;
    $('rpVer').checked = S.verified;
    const box = (name, items, on) => items.map(([v, label]) => `<label class="pp-check"><input type="checkbox" name="${name}" value="${esc(v)}"${on(v) ? ' checked' : ''}> ${esc(label)}</label>`).join('');
    const tunnels = this.app.tunnels();
    $('rpTunnels').innerHTML = box('tun', tunnels.map((T) => [T.id, T.tbm ? `${T.tbm} · ${T.name}` : T.name]), (v) => !S.tunnels.length || S.tunnels.includes(v));
    $('rpTypes').innerHTML = box('type', Object.keys(TYPES).map((k) => [k, tr('tool.' + k)]), (v) => !S.types.length || S.types.includes(v));
    $('rpStats').innerHTML = box('stat', STATUS.map((s) => [s, tr('st.' + s)]), (v) => !S.stats.length || S.stats.includes(v));
    $('rpContent').innerHTML = box('content', CONTENT.map((k) => [k, tr('rp.c.' + k)]), (v) => S.content[v]);
  }

  read() {
    const S = this.S;
    for (const k of HEAD) S.head[k] = $('rh-' + k).value.trim();
    S.kind = $('rpKind').value;
    S.period = $('rpPeriod').value;
    S.from = $('rpFrom').value;
    S.to = $('rpTo').value;
    S.r1 = $('rpR1').value;
    S.r2 = $('rpR2').value;
    S.verified = $('rpVer').checked;
    const picked = (name) => [...document.querySelectorAll(`#reports input[name="${name}"]`)].filter((i) => i.checked).map((i) => i.value);
    const all = (name) => document.querySelectorAll(`#reports input[name="${name}"]`).length;
    const keep = (name) => {
      const p = picked(name);
      return p.length === all(name) ? [] : p.length ? p : ['-'];
    };
    S.tunnels = keep('tun');
    S.types = keep('type');
    S.stats = keep('stat');
    const content = picked('content');
    S.content = Object.fromEntries(CONTENT.map((k) => [k, content.includes(k)]));
    $('rpCustom').hidden = S.period !== 'custom';
  }

  async save() {
    await store.setMeta('report-' + this.app.project().id, this.S);
  }

  // --- selection -------------------------------------------------------------------
  range() {
    const S = this.S;
    const r = periodRange(S.period, S.from, S.to);
    return S.kind === 'periodic' && !r[0] && !r[1] ? periodRange('week') : r;
  }

  tunnels() {
    const S = this.S;
    return this.app.tunnels().filter((T) => !S.tunnels.length || S.tunnels.includes(T.id));
  }

  // Defauts retenus par les filtres (hors periode pour le rapport periodique, qui la traite lui-meme).
  pick(T, withPeriod = true, anyStatus = false) {
    const S = this.S;
    const r1 = Number(S.r1) || 1;
    const r2 = Number(S.r2) || Infinity;
    const range = this.range();
    return sortDefects(T.defects).filter((f) => {
      const [a, b] = ringSpan(f);
      return (!S.types.length || S.types.includes(f.type)) && (anyStatus || !S.stats.length || S.stats.includes(f.stat))
        && (!S.verified || f.verified) && b >= r1 && a <= r2 && (!withPeriod || !(range[0] || range[1]) || inRange(f.date, range));
    });
  }

  ringsIn(T) {
    const S = this.S;
    const r1 = Number(S.r1) || 1;
    const r2 = Number(S.r2) || Infinity;
    return [...T.rings.values()].filter((r) => r.n >= r1 && r.n <= r2).sort((a, b) => a.n - b.n);
  }

  // --- contenu -------------------------------------------------------------------
  periodText() {
    const [a, b] = this.range();
    if (!a && !b) return tr('rp.allDates');
    return a === b ? a : `${a ?? '…'} → ${b ?? '…'}`;
  }

  async blocks() {
    const S = this.S;
    const P = this.app.project();
    const C = S.content;
    const out = [];
    const tunnels = this.tunnels();
    const periodic = S.kind === 'periodic';
    const range = this.range();
    if (C.cover) out.push({ cover: true });
    if (periodic) out.push(...this.periodSummary(tunnels, range));
    else if (tunnels.length > 1 || S.kind === 'stats') out.push(...this.summary(tunnels));
    for (const [i, T] of tunnels.entries()) {
      const list = periodic ? this.pick(T, false).filter((f) => inRange(f.date, range)) : this.pick(T);
      const rings = periodic ? this.ringsIn(T).filter((r) => inRange(r.date, range)) : this.ringsIn(T);
      out.push({ html: `<h2 class="rp-h2">${esc(T.tbm ? `${T.tbm} · ${T.name}` : T.name)}</h2>`, brk: i > 0, keepNext: true });
      out.push({ html: this.tunnelLine(T, list) });
      if (periodic) out.push(...this.periodTunnel(T, list, rings, range));
      if (C.map) out.push(...this.maps(T, list, rings, periodic));
      if (C.table) out.push(this.defectTable(T, list, periodic ? tr('rp.newDefects') : tr('rp.defects')));
      if (periodic) {
        const closed = this.pick(T, false, true).filter((f) => inRange(closedOn(f), range));
        out.push(this.defectTable(T, closed, tr('rp.closedDefects')));
        out.push(this.historyTable(T, range));
      }
      if (C.photos) out.push(...(await this.cards(T, list)));
      if (C.stats && list.length) out.push(...this.charts(T, list));
      if (C.rings) out.push(this.ringTable(T, rings));
    }
    if (!tunnels.length) out.push({ html: `<p class="empty">${tr('rp.noTunnel')}</p>` });
    return { blocks: out, P };
  }

  summary(tunnels) {
    const rows = tunnels.map((T) => {
      const list = this.pick(T);
      const n = (s) => list.filter((f) => f.stat === s).length;
      return `<tr><td>${esc(T.name)}</td><td>${esc(T.tbm ?? '')}</td><td class="r">${T.lastRing} / ${T.total}</td><td class="r">${Math.round((100 * T.lastRing) / T.total)} %</td>
        <td class="r">${esc(T.lastRing ? T.clientCh(T.lastRing) : '–')}</td><td class="r">${list.length}</td><td class="r">${n('open')}</td><td class="r">${n('repair')}</td><td class="r">${n('closed')}</td><td class="r">${list.filter((f) => f.verified).length}</td></tr>`;
    });
    return [{ html: `<h2 class="rp-h2">${tr('rp.summary')}</h2>`, keepNext: true }, {
      head: `<tr><th>${tr('x.tunnel')}</th><th>TBM</th><th class="r">${tr('stat.rings')}</th><th class="r">%</th><th class="r">${tr('stat.front')}</th><th class="r">${tr('rp.defects')}</th><th class="r">${tr('st.open')}</th><th class="r">${tr('st.repair')}</th><th class="r">${tr('st.closed')}</th><th class="r">${tr('dt.verified')}</th></tr>`,
      rows,
    }];
  }

  periodSummary(tunnels, range) {
    const rows = tunnels.map((T) => {
      const rings = this.ringsIn(T).filter((r) => inRange(r.date, range));
      const fresh = this.pick(T, false).filter((f) => inRange(f.date, range));
      const closed = T.defects.filter((f) => inRange(closedOn(f), range)).length;
      const moves = T.defects.filter((f) => (f.history ?? []).some((h) => h.stat === 'repair' && inRange(h.date, range))).length;
      const first = rings[0];
      const last = rings[rings.length - 1];
      return `<tr><td>${esc(T.name)}</td><td class="r">${rings.length}</td><td class="r">${first ? `${first.n}–${last.n}` : '–'}</td>
        <td class="r">${first ? `${esc(T.clientCh(first.n))} → ${esc(T.clientCh(last.n))}` : '–'}</td><td class="r">${T.lastRing} / ${T.total} (${Math.round((100 * T.lastRing) / T.total)} %)</td>
        <td class="r">${fresh.length}</td><td class="r">${moves}</td><td class="r">${closed}</td><td class="r">${T.defects.filter((f) => f.stat !== 'closed').length}</td></tr>`;
    });
    return [{ html: `<h2 class="rp-h2">${tr('rp.periodSummary', { p: this.periodText() })}</h2>`, keepNext: true }, {
      head: `<tr><th>${tr('x.tunnel')}</th><th class="r">${tr('rp.ringsBuilt')}</th><th class="r">${tr('col.ring')}</th><th class="r">${tr('col.station')}</th><th class="r">${tr('rp.progress')}</th><th class="r">${tr('rp.new')}</th><th class="r">${tr('rp.repairs')}</th><th class="r">${tr('rp.closed')}</th><th class="r">${tr('rp.openNow')}</th></tr>`,
      rows,
    }];
  }

  tunnelLine(T, list) {
    const counts = Object.keys(TYPES).map((k) => [k, list.filter((f) => f.type === k).length]).filter(([, n]) => n)
      .map(([k, n]) => `${tr('tool.' + k)} ${n}`).join(' · ');
    return `<p class="rp-line">${tr('rp.tunnelLine', { b: T.lastRing, t: T.total, f: T.lastRing ? T.clientCh(T.lastRing) : '–', n: list.length })}${counts ? ` — ${esc(counts)}` : ''}</p>`;
  }

  periodTunnel(T, list, rings, range) {
    const out = [];
    const [a, b] = range;
    if (a && b) {
      const days = [];
      for (let d = new Date(a + 'T12:00:00'); iso(d) <= b && days.length < 62; d.setDate(d.getDate() + 1)) days.push(iso(d));
      if (days.length > 1) {
        out.push({ html: `<div class="rp-charts">${columns({ title: tr('rp.ch.ringsDay'), data: days.map((d) => ({ label: d.slice(8), value: rings.filter((r) => r.date === d).length })), w: 980, h: 190 })}</div>` });
      }
    }
    return out;
  }

  maps(T, list, rings, periodic) {
    const out = [];
    if (!rings.length) return [{ html: `<p class="empty">${tr(periodic ? 'rp.noRingsPeriod' : 'r.none')}</p>` }];
    const view = { ...T, defects: list };
    const lo = rings[0].n;
    const hi = rings[rings.length - 1].n;
    for (let a = lo; a <= hi; a += RINGS_PER_STRIP) {
      const b = Math.min(hi, a + RINGS_PER_STRIP - 1);
      out.push({ html: `<figure class="rp-strip"><figcaption>${esc(tr('r.strip', { a, b, s: T.clientCh(a), e: T.clientCh(b) }))}</figcaption><img alt="" width="1800" height="420" src="${stripImage(view, a, b)}"></figure>` });
    }
    return out;
  }

  defectTable(T, list, title) {
    return {
      caption: `${title} (${list.length})`,
      head: `<tr><th>${tr('col.ring')}</th><th>${tr('col.station')}</th><th>${tr('col.tunnelCh')}</th><th>${tr('r.seg')}</th><th>${tr('r.pos')}</th><th>${tr('col.type')}</th><th>${tr('col.severity')}</th><th>${tr('col.length')}</th><th>${tr('col.status')}</th><th>✓</th><th>${tr('col.date')}</th><th>${tr('col.by')}</th><th>${tr('col.note')}</th></tr>`,
      rows: list.map((f) => {
        const r = defectRow(f, T);
        return `<tr><td>${r.rings}</td><td>${esc(r.station)}</td><td>${esc(r.tunnelCh)}</td><td>${esc(r.segment)}</td><td>${r.position}</td><td><i class="dot" style="background:var(--${f.type})"></i>${esc(r.type)}</td><td>${esc(r.severity)}</td><td>${r.lengthText ?? ''}</td><td>${esc(r.status)}</td><td>${f.verified ? '✓' : ''}</td><td>${esc(r.date)}</td><td>${esc(r.by)}</td><td class="rp-note">${esc(r.note)}</td></tr>`;
      }),
      empty: tr('dt.none'),
    };
  }

  historyTable(T, range) {
    const rows = [];
    for (const f of sortDefects(T.defects)) for (const h of f.history ?? []) {
      if (!inRange(h.date, range)) continue;
      const r = defectRow(f, T);
      rows.push([h.date, `<tr><td>${esc(h.date)}</td><td>${r.rings}</td><td>${esc(r.type)}</td><td>${r.position}</td><td>${esc(tr('st.' + h.stat))}</td><td>${esc(h.by)}</td><td class="rp-note">${esc(h.note)}</td></tr>`]);
    }
    rows.sort((a, b) => a[0].localeCompare(b[0]));
    return {
      caption: `${tr('dt.history')} (${rows.length})`,
      head: `<tr><th>${tr('col.date')}</th><th>${tr('col.ring')}</th><th>${tr('col.type')}</th><th>${tr('r.pos')}</th><th>${tr('col.status')}</th><th>${tr('col.by')}</th><th>${tr('col.note')}</th></tr>`,
      rows: rows.map((x) => x[1]),
      empty: tr('dt.noHistory'),
    };
  }

  ringTable(T, rings) {
    return {
      caption: `${tr('rp.c.rings')} (${rings.length})`,
      head: `<tr><th>${tr('col.ring')}</th><th>${tr('col.type')}</th><th>${tr('d.keySet')}</th><th>${tr('d.laid')}</th><th>${tr('col.station')}</th><th>${tr('col.tunnelCh')}</th><th class="r">${tr('rp.defects')}</th></tr>`,
      rows: rings.map((r) => `<tr><td>${r.n}</td><td>${esc(T.layout.label(r.n))}</td><td>K${esc(r.key)}${r.opt ? ` / K${esc(r.opt)}` : ''}</td><td>${esc(r.date ?? '')}</td><td>${esc(T.clientCh(r.n))}</td><td>${esc(T.tunnelCh(r.n))}</td>
        <td class="r">${T.defects.filter((f) => {
          const [a, b] = ringSpan(f);
          return r.n >= a && r.n <= b;
        }).length || ''}</td></tr>`),
      empty: tr('r.none'),
    };
  }

  async cards(T, list) {
    const out = [];
    for (const f of list) {
      const photos = await store.photosOf(f.id);
      if (!photos.length) continue;
      const r = defectRow(f, T);
      const order = { found: 0, repair: 1, after: 2 };
      photos.sort((a, b) => (order[a.stage ?? 'found'] - order[b.stage ?? 'found']) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
      for (let i = 0; i < photos.length; i += 3) {
        out.push({ html: `<article class="rp-card"><h3>${esc(r.type)} · ${tr('col.ring')} ${r.rings} · ${esc(r.segment)} · ${r.position} · ${esc(r.severity)} · ${esc(r.status)}</h3>
          <p>${esc(tr('col.station'))} ${esc(r.station)} · ${esc(tr('col.tunnelCh'))} ${esc(r.tunnelCh)} · ${esc(r.date)}${r.by ? ' · ' + esc(r.by) : ''}${r.note ? ' · ' + esc(r.note) : ''}</p>
          <div class="rp-photos">${photos.slice(i, i + 3).map((p) => `<figure><img alt="" src="${esc(p.data)}"><figcaption>${tr('dt.stage.' + (p.stage ?? 'found'))} · ${esc((p.createdAt ?? '').slice(0, 10))}</figcaption></figure>`).join('')}</div></article>` });
      }
    }
    if (out.length) out.unshift({ html: `<h3 class="rp-h3">${tr('r.photos')}</h3>`, keepNext: true });
    return out;
  }

  charts(T, list) {
    const s = statsOf(T, list);
    const w = 490;
    const row = (a, b) => ({ html: `<div class="rp-charts">${a}${b ?? ''}</div>` });
    const out = [
      { html: `<h3 class="rp-h3">${tr('rp.c.stats')} (${list.length})</h3>`, keepNext: true },
      row(bars({ title: tr('rp.ch.type'), data: s.byType, w }), bars({ title: tr('rp.ch.sev'), data: s.bySev, w })),
      row(bars({ title: tr('rp.ch.stat'), data: s.byStat, w }), columns({ title: tr('rp.ch.seg'), data: s.bySeg, w })),
      row(columns({ title: tr('rp.ch.clock'), sub: tr('rp.ch.clockSub'), data: s.byClock, w }), columns({ title: tr('rp.ch.range'), sub: tr('rp.ch.rangeSub', { n: s.step }), data: s.byRange, w })),
    ];
    if (s.byWeek.length > 1) out.push(row(columns({ title: tr('rp.ch.week'), sub: tr('rp.ch.weekSub'), data: s.byWeek, w: 980 })));
    return out;
  }

  // --- pages -----------------------------------------------------------------------
  cover(P) {
    const S = this.S;
    const H = S.head;
    const kinds = { inspection: 'rp.k.inspection', periodic: 'rp.k.periodic', stats: 'rp.k.stats' };
    const tunnels = this.tunnels().map((T) => T.name).join(', ');
    const filters = [
      S.r1 || S.r2 ? tr('rp.f.rings', { a: S.r1 || 1, b: S.r2 || '…' }) : '',
      S.types.length ? S.types.filter((k) => TYPES[k]).map((k) => tr('tool.' + k)).join(', ') : '',
      S.stats.length ? S.stats.filter((k) => STATUS.includes(k)).map((k) => tr('st.' + k)).join(', ') : '',
      S.verified ? tr('rp.verifiedOnly') : '',
    ].filter(Boolean).join(' · ');
    return `<section class="rp-page rp-cover">
      <div class="rp-logos">${H.logo1 ? `<img alt="" src="${esc(H.logo1)}">` : '<span></span>'}${H.logo2 ? `<img alt="" src="${esc(H.logo2)}">` : '<span></span>'}</div>
      <div class="rp-ctitle"><p class="rp-kind">${tr(kinds[S.kind])}</p><h1>${esc(H.title || tr(kinds[S.kind]))}</h1><p class="rp-proj">${esc(P.name)}</p>
        ${H.client ? `<p>${esc(tr('rp.h.client'))} : ${esc(H.client)}</p>` : ''}<p>${esc(tunnels)}</p><p>${esc(this.periodText())}${filters ? ` · ${esc(filters)}` : ''}</p></div>
      <table class="rp-sign"><tr><th>${tr('rp.h.doc')}</th><th>${tr('rp.h.rev')}</th><th>${tr('rp.h.date')}</th><th>${tr('rp.h.author')}</th><th>${tr('rp.h.checker')}</th></tr>
        <tr><td>${esc(H.doc || '–')}</td><td>${esc(H.rev || '–')}</td><td>${today()}</td><td>${esc(H.author || '')}<div class="rp-sig"></div></td><td>${esc(H.checker || '')}<div class="rp-sig"></div></td></tr></table>
    </section>`;
  }

  frame(P) {
    const H = this.S.head;
    const pg = document.createElement('section');
    pg.className = 'rp-page';
    pg.innerHTML = `<header class="rp-ph">${H.logo1 ? `<img alt="" src="${esc(H.logo1)}">` : ''}<div><b>${esc(H.title || P.name)}</b><span>${esc(P.name)}${H.client ? ' · ' + esc(H.client) : ''}</span></div>
      <div class="rp-ref">${esc([H.doc, H.rev ? `${tr('rp.h.rev')} ${H.rev}` : ''].filter(Boolean).join(' · '))}</div>${H.logo2 ? `<img alt="" src="${esc(H.logo2)}">` : ''}</header>
      <div class="rp-body"></div><footer class="rp-pf"><span>${today()}${H.author ? ' · ' + esc(H.author) : ''}${H.checker ? ' / ' + esc(H.checker) : ''}</span><span class="rp-no"></span></footer>`;
    return pg;
  }

  // Les blocs remplissent les pages une a une ; un tableau trop long continue sur la page suivante, en-tete repete.
  paginate(blocks, P) {
    const host = $('rpMeasure');
    host.innerHTML = '';
    const pages = [];
    let body = null;
    const open = () => {
      const pg = this.frame(P);
      host.append(pg);
      pages.push(pg);
      body = pg.querySelector('.rp-body');
    };
    const fits = () => body.scrollHeight <= body.clientHeight + 1;
    const add = (html) => {
      const t = document.createElement('template');
      t.innerHTML = html.trim();
      const el = t.content.firstElementChild;
      body.append(el);
      return el;
    };
    let held = null; // titre qui doit rester avec le bloc suivant
    for (const b of blocks) {
      if (b.cover) {
        const t = document.createElement('template');
        t.innerHTML = this.cover(P).trim();
        const el = t.content.firstElementChild;
        host.append(el);
        pages.push(el);
        body = null;
        continue;
      }
      if (!body || (b.brk && body.children.length)) open();
      if (b.html) {
        const el = add(b.html);
        if (!fits() && body.children.length > 1) {
          el.remove();
          const keep = held && held.parentNode === body ? held : null;
          keep?.remove();
          open();
          if (keep) body.append(keep);
          body.append(el);
        }
        held = b.keepNext ? el : null;
        continue;
      }
      // Tableau
      const table = () => add(`<div class="rp-tbl">${b.caption ? `<h4>${esc(b.caption)}</h4>` : ''}<table><thead>${b.head}</thead><tbody></tbody></table></div>`);
      let wrap = table();
      if (!b.rows.length) wrap.querySelector('tbody').innerHTML = `<tr><td colspan="20" class="empty">${esc(b.empty ?? '')}</td></tr>`;
      if (!fits() && body.children.length > 1) {
        wrap.remove();
        const keep = held && held.parentNode === body ? held : null;
        keep?.remove();
        open();
        if (keep) body.append(keep);
        wrap = table();
      }
      held = null;
      for (const row of b.rows) {
        let tb = wrap.querySelector('tbody');
        tb.insertAdjacentHTML('beforeend', row);
        if (fits()) continue;
        tb.lastElementChild.remove();
        open();
        wrap = table();
        wrap.querySelector('h4')?.append(` ${tr('rp.cont')}`);
        tb = wrap.querySelector('tbody');
        tb.insertAdjacentHTML('beforeend', row);
      }
    }
    pages.forEach((pg, i) => {
      const no = pg.querySelector('.rp-no');
      if (no) no.textContent = tr('rp.page', { i: i + 1, n: pages.length });
    });
    return pages;
  }

  async preview() {
    if (!this.S) return;
    $('rpPages').innerHTML = `<p class="empty">${tr('rp.building')}</p>`;
    const { blocks, P } = await this.blocks();
    const pages = this.paginate(blocks, P);
    const box = $('rpPages');
    box.innerHTML = '';
    box.append(...pages);
    $('rpMeasure').innerHTML = '';
    $('rpInfo').textContent = tr('rp.pages', { n: pages.length });
  }

  async print() {
    await this.preview();
    const R = $('report');
    R.innerHTML = $('rpPages').innerHTML;
    R.classList.add('rp-print');
    const style = document.createElement('style');
    style.textContent = '@page{size:A4 landscape;margin:0}';
    document.head.append(style);
    const done = () => {
      style.remove();
      R.classList.remove('rp-print');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    await Promise.all([...R.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
    window.print();
  }

  // --- Excel detaille --------------------------------------------------------------
  excel() {
    const X = window.XLSX;
    const P = this.app.project();
    const u = ` (${unitName()})`;
    const tunnels = this.tunnels();
    const synth = [];
    const defects = [];
    const rings = [];
    const hist = [];
    for (const T of tunnels) {
      const list = this.pick(T);
      const n = (s) => list.filter((f) => f.stat === s).length;
      synth.push({
        [tr('x.tunnel')]: T.name, TBM: T.tbm ?? '', [tr('stat.rings')]: T.lastRing, [tr('rp.total')]: T.total, '%': Math.round((100 * T.lastRing) / T.total),
        [tr('stat.front')]: T.lastRing ? T.clientCh(T.lastRing) : '', [tr('rp.defects')]: list.length,
        [tr('st.open')]: n('open'), [tr('st.repair')]: n('repair'), [tr('st.closed')]: n('closed'), [tr('dt.verified')]: list.filter((f) => f.verified).length,
        ...Object.fromEntries(Object.keys(TYPES).map((k) => [tr('tool.' + k), list.filter((f) => f.type === k).length])),
      });
      for (const f of list) {
        const r = defectRow(f, T);
        defects.push({
          [tr('x.id')]: r.id, [tr('x.tunnel')]: T.name, [tr('col.ring')]: r.rings, [tr('col.station')]: r.station, [tr('col.tunnelCh')]: r.tunnelCh,
          [tr('col.segment')]: r.segment, [tr('col.position')]: r.position, [tr('col.type')]: r.type, [tr('col.severity')]: r.severity,
          [tr('col.length') + u]: r.length, [tr('col.status')]: r.status, [tr('col.photos')]: r.photos, [tr('col.date')]: r.date, [tr('col.by')]: r.by,
          [tr('dt.verified')]: f.verified ? (f.verified.at ?? '').slice(0, 10) : '', [tr('rp.verifiedBy')]: f.verified?.by ?? '',
          [tr('rp.closedOn')]: closedOn(f) ?? '', [tr('col.note')]: r.note, [tr('dt.changed')]: f.updatedAt ?? '',
        });
        for (const h of f.history ?? []) {
          hist.push({ [tr('x.id')]: r.id, [tr('x.tunnel')]: T.name, [tr('col.ring')]: r.rings, [tr('col.type')]: r.type, [tr('col.date')]: h.date, [tr('col.status')]: tr('st.' + h.stat), [tr('col.by')]: h.by ?? '', [tr('col.note')]: h.note ?? '' });
        }
      }
      for (const r of this.ringsIn(T)) {
        const label = T.layout.label(r.n);
        rings.push({
          [tr('x.tunnel')]: T.name, [tr('col.ring')]: r.n, [tr('col.station')]: T.clientCh(r.n), [tr('col.tunnelCh')]: T.tunnelCh(r.n), [tr('x.pm')]: r.pm ?? null,
          [tr('col.type')]: label, [tr('x.width') + u]: lenNumber(T.layout.width(r.n)), [tr('d.keySet')]: 'K' + r.key, [tr('d.keyOpt')]: r.opt ? 'K' + r.opt : '',
          [tr('d.laid')]: r.date ?? '', [tr('x.src')]: tr(r.source === 'rfr' ? 'src.rfr' : 'src.manual'),
          [tr('x.count')]: T.defects.filter((f) => {
            const [a, b] = ringSpan(f);
            return r.n >= a && r.n <= b;
          }).length,
        });
      }
    }
    const wb = X.utils.book_new();
    const sheet = (rows, name) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{ '': '' }]), name);
    sheet(synth, tr('rp.x.synth'));
    sheet(defects, tr('x.defects'));
    sheet(rings, tr('x.rings'));
    sheet(hist, tr('dt.history'));
    X.writeFile(wb, tr('rp.x.file', { p: P.name, d: today() }));
  }

  // --- commandes ---------------------------------------------------------------------
  bind() {
    let timer;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => this.preview(), 350);
    };
    $('reports').addEventListener('change', async (e) => {
      if (!this.S || e.target.type === 'file' || e.target.id === 'rpZoom') return;
      const kind = this.S.kind;
      this.read();
      if (this.S.kind !== kind) {
        this.S.content = { ...DEFAULTS[this.S.kind] };
        if (this.S.kind === 'periodic' && this.S.period === 'all') this.S.period = 'week';
        this.fill();
      }
      await this.save();
      later();
    });
    $('reports').addEventListener('click', async (e) => {
      const i = e.target.dataset.unlogo;
      if (!i) return;
      this.S.head['logo' + i] = '';
      await this.save();
      this.fill();
      later();
    });
    for (const i of [1, 2]) {
      $('rhLogoIn' + i).onchange = async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
          this.S.head['logo' + i] = await logoData(file);
          await this.save();
          this.fill();
          later();
        } catch {
          this.app.say(tr('rp.e.logo'));
        }
      };
    }
    $('rpPreview').onclick = () => this.preview();
    $('rpPrint').onclick = () => this.print();
    $('rpExcel').onclick = () => this.excel();
    $('rpZoom').oninput = (e) => $('rpPages').style.setProperty('--z', e.target.value);
  }
}

