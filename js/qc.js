// Controle des reparations : OPTION du projet (P.qc), absente par defaut. Mesures des defauts, seuils de reparation,
// echeance (avance du tunnelier), point d'arret EOR facultatif. Les valeurs viennent du cahier des charges du chantier
// (ex. spec. 02425 sur PRT), jamais du code : l'app reste valable pour tout chantier de tunnel. Partage par les deux apps.
// Mesures stockees en mm (surface en m2) ; affichees en pouces / pi2 quand l'unite d'affichage est le pied.
import { FLOW } from './config.js';
import { addStrings, lenText, prefs, t as tr } from './i18n.js';

/** Mesures utiles par type de defaut. */
export const MEASURES = { crack: ['w'], spall: ['dp', 'a'], lip: ['st'], leak: ['flow'] };
export { FLOW };

const MM_PER_IN = 25.4;
const M2_PER_FT2 = 0.09290304;
const imperial = () => prefs.unit === 'ft';

export const measureUnit = (k) => (k === 'a' ? (imperial() ? 'ft²' : 'm²') : imperial() ? 'in' : 'mm');

/** Valeur stockee (mm, m2) -> nombre affiche. */
export function shown(k, v) {
  if (v == null || !Number.isFinite(v)) return '';
  const x = k === 'a' ? (imperial() ? v / M2_PER_FT2 : v) : imperial() ? v / MM_PER_IN : v;
  const dec = k === 'a' ? (imperial() ? 1 : 2) : imperial() ? (k === 'w' ? 3 : 2) : k === 'w' ? 2 : 1;
  return Number(x.toFixed(dec));
}

/** Saisie dans l'unite affichee -> valeur stockee. Vide : null ; invalide : undefined. */
export function parseMeasure(k, s) {
  const t = String(s ?? '').trim().replace(',', '.');
  if (!t) return null;
  const x = Number(t);
  if (!Number.isFinite(x) || x < 0) return undefined;
  const v = k === 'a' ? (imperial() ? x * M2_PER_FT2 : x) : imperial() ? x * MM_PER_IN : x;
  return Number(v.toFixed(k === 'a' ? 4 : 3));
}

/** Texte court des mesures d'un defaut : « 0.012 in », « 25 mm · 0.5 ft² », « Goutte à goutte ». */
export function measureText(f) {
  const m = f.m ?? {};
  return (MEASURES[f.type] ?? []).map((k) => (k === 'flow' ? (m.flow ? tr('q.flow.' + m.flow) : '') : m[k] != null ? `${shown(k, m[k])} ${measureUnit(k)}` : ''))
    .filter(Boolean).join(' · ');
}

/** Reglages du projet, nettoyes (fichier projet). Absent ou desactive : la fonction n'apparait pas. */
export function cleanQc(raw) {
  if (!raw || typeof raw !== 'object' || raw.on !== true) return undefined;
  const out = { on: true };
  if (typeof raw.spec === 'string' && raw.spec.trim()) out.spec = raw.spec.trim().slice(0, 40);
  for (const k of ['crack', 'spall', 'step', 'withinFt']) {
    const v = raw[k];
    if (v === null || v === undefined || v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error('err.number');
    out[k] = n;
  }
  if (raw.eor === true) out.eor = true;
  return out;
}

const LIMIT_OF = { crack: ['crack', 'w'], spall: ['spall', 'dp'], lip: ['step', 'st'] };

/** Fonction activee sur ce projet (tunnel). */
export const qcOn = (T) => T?.qc?.on === true;

/** Titre de la fonction, avec la reference du projet : « Contrôle des réparations (02425) ». */
export const qcTitle = (T) => tr('q.title') + (T?.qc?.spec ? ` (${T.qc.spec})` : '');

/**
 * Etat d'un defaut dans son tunnel (T.qc, T.layout, T.lastRing). Fonction desactivee : toujours none.
 * level : late (echeance depassee), soon (dernier tiers), eor (attend le visa), req (a reparer), done (repare), none.
 */
export function qcCheck(f, T) {
  const L = T?.qc ?? {};
  const reasons = [];
  if (!qcOn(T)) return { repair: false, reasons, hold: false, dueRing: null, left: null, level: 'none' };
  if (f.req) reasons.push('req');
  const lim = LIMIT_OF[f.type];
  if (lim) {
    const [lk, mk] = lim;
    const v = f.m?.[mk];
    if (L[lk] != null && v != null && v > L[lk]) reasons.push(lk);
  }
  const repair = reasons.length > 0;
  const closed = f.stat === 'closed';
  const hold = repair && L.eor === true && !f.eor && !closed;
  let dueRing = null;
  let left = null;
  let level = 'none';
  if (repair) {
    level = closed ? 'done' : hold ? 'eor' : 'req';
    if (L.withinFt && T?.layout) {
      const startFt = T.layout.ftOf(Math.min(...f.pts.map((p) => p.r)));
      const dueFt = startFt + L.withinFt;
      dueRing = dueFt < T.layout.length ? T.layout.ringAtFt(dueFt) : null;
      const front = T.lastRing ? T.layout.start[T.lastRing + 1] : 0;
      left = dueFt - front;
      if (!closed && left <= 0) level = 'late';
      else if (!closed && left <= L.withinFt / 3) level = 'soon';
    }
  }
  return { repair, reasons, hold, dueRing, left, level };
}

export const QC_LEVELS = ['late', 'soon', 'eor', 'req', 'done', 'none'];

/** Point d'arret (si le projet l'a active) : pas de « en reparation » ni « clos » sans visa EOR. */
export const holdBlocks = (f, T, stat) => stat !== 'open' && qcCheck(f, T).hold;

/** Raisons et echeance, en clair. */
export function qcText(q, T) {
  if (!q.repair) return '';
  const L = T?.qc ?? {};
  const why = q.reasons.map((r) => (r === 'req' ? tr('q.r.req') : tr('q.r.' + r, { v: `${shown(LIMIT_OF[r === 'step' ? 'lip' : r][1], L[r])} ${measureUnit(LIMIT_OF[r === 'step' ? 'lip' : r][1])}` }))).join(', ');
  return [why, dueText(q)].filter(Boolean).join(' · ');
}

export function dueText(q) {
  if (q.left == null || q.level === 'done') return '';
  const ring = q.dueRing ? tr('q.dueRing', { n: q.dueRing }) : tr('q.dueEnd');
  return `${ring} (${q.left > 0 ? tr('q.left', { d: lenText(q.left) }) : tr('q.over', { d: lenText(-q.left) })})`;
}

/** Champs de la fiche (les deux apps) : mesures du type, a reparer, visa EOR. ids prefixes par p. */
export function qcFormHtml(f, T, p, esc, withNcr = false) {
  if (!qcOn(T)) return '';
  const m = f.m ?? {};
  const q = qcCheck(f, T);
  const inputs = (MEASURES[f.type] ?? []).map((k) => (k === 'flow'
    ? `<label class="f">${tr('q.flow')} <select id="${p}Mflow"><option value=""></option>${FLOW.map((v) => `<option value="${v}"${m.flow === v ? ' selected' : ''}>${tr('q.flow.' + v)}</option>`).join('')}</select></label>`
    : `<label class="f">${tr('q.' + k)} (${measureUnit(k)}) <input id="${p}M${k}" inputmode="decimal" value="${esc(shown(k, m[k]))}"></label>`)).join('');
  const badge = q.level !== 'none' ? `<p class="qc-line"><span class="qc-badge ${q.level}">${tr('q.l.' + q.level)}</span> ${esc(qcText(q, T))}</p>` : '';
  return `<div class="qc-box"><h3>${esc(qcTitle(T))}</h3>
    ${inputs ? `<div class="row2">${inputs}</div>` : ''}
    <label class="qc-check"><input type="checkbox" id="${p}Req"${f.req ? ' checked' : ''}> ${tr('q.reqManual')}</label>
    ${badge}
    ${(T.qc.eor && q.repair) || f.eor ? `<label class="qc-check"><input type="checkbox" id="${p}Eor"${f.eor ? ' checked' : ''}> ${tr('q.eorGive')}${f.eor ? ` <span class="empty small">${esc(tr('q.eorBy', { b: f.eor.by || '–', d: (f.eor.at || '').slice(0, 10) }))}</span>` : ''}</label>` : ''}
    ${withNcr && f.eor ? `<label class="f">${tr('q.eorNote')} <input id="${p}EorN" value="${esc(f.eor?.note)}"${f.eor ? '' : ' disabled'}></label>` : ''}
    ${withNcr ? `<div class="row2"><label class="qc-check"><input type="checkbox" id="${p}Ncr"${f.ncr ? ' checked' : ''}> ${tr('q.ncr')}</label>
      <label class="f">${tr('q.ncrRef')} <input id="${p}NcrR" value="${esc(f.ncr?.ref)}"${f.ncr ? '' : ' disabled'}></label></div>
      ${f.ncr ? `<p class="empty small">${esc(tr('q.ncrBy', { b: f.ncr.by || '–', d: (f.ncr.at || '').slice(0, 10) }))}</p>` : ''}` : ''}</div>`;
}

/**
 * Branche les champs de qcFormHtml. save() enregistre la fiche ; author() donne le nom.
 * Retourne false si une mesure est invalide (message via say).
 */
export function bindQcForm(f, p, { $, save, author, say }) {
  for (const k of MEASURES[f.type] ?? []) {
    const e = $(`${p}M${k}`);
    if (!e) continue;
    e.onchange = () => {
      const v = k === 'flow' ? e.value || null : parseMeasure(k, e.value);
      if (v === undefined) return say(tr('q.bad'));
      const m = { ...(f.m ?? {}) };
      if (v == null) delete m[k];
      else m[k] = v;
      if (Object.keys(m).length) f.m = m;
      else delete f.m;
      save();
    };
  }
  const box = (id, on, off) => {
    const e = $(id);
    if (e) e.onchange = () => { (e.checked ? on : off)(); save(); };
  };
  box(`${p}Req`, () => (f.req = true), () => delete f.req);
  box(`${p}Eor`, () => (f.eor = { by: author(), at: new Date().toISOString(), note: '' }), () => delete f.eor);
  box(`${p}Ncr`, () => (f.ncr = { by: author(), at: new Date().toISOString(), ref: '' }), () => delete f.ncr);
  const text = (id, obj, key) => {
    const e = $(id);
    if (e) e.onchange = () => { if (f[obj]) { f[obj] = { ...f[obj], [key]: e.value.trim() }; save(); } };
  };
  text(`${p}EorN`, 'eor', 'note');
  text(`${p}NcrR`, 'ncr', 'ref');
}

/** Comptes pour un tunnel : en retard, bientot, attente visa. */
export function qcCounts(T) {
  const c = { late: 0, soon: 0, eor: 0, req: 0 };
  for (const f of T.defects) {
    const l = qcCheck(f, T).level;
    if (l in c) c[l]++;
  }
  return c;
}

addStrings({
  'q.title': 'Contrôle des réparations', 'q.w': 'Largeur', 'q.dp': 'Profondeur', 'q.a': 'Surface', 'q.st': 'Désaffleurement', 'q.flow': 'Débit',
  'q.flow.dry': 'Sec', 'q.flow.damp': 'Humide', 'q.flow.drip': 'Goutte à goutte', 'q.flow.flow': 'Écoulement',
  'q.reqManual': 'Réparation obligatoire (décision)', 'q.r.req': 'décision', 'q.r.crack': 'largeur > {v}', 'q.r.spall': 'profondeur > {v}', 'q.r.step': 'désaffleurement > {v}',
  'q.dueRing': 'à réparer avant l’anneau {n}', 'q.dueEnd': 'à réparer avant la fin du tunnel', 'q.left': 'reste {d}', 'q.over': 'dépassée de {d}',
  'q.l.late': 'En retard', 'q.l.soon': 'Échéance proche', 'q.l.eor': 'Attente visa EOR', 'q.l.req': 'À réparer', 'q.l.done': 'Réparé', 'q.l.none': 'Sans objet',
  'q.eor': 'Visa EOR', 'q.eorGive': 'Visa EOR reçu (inspection avant réparation)', 'q.eorBy': 'visa de {b}, {d}', 'q.eorNote': 'Remarque de l’EOR',
  'q.ncr': 'Non-conformité signalée à l’EOR / client', 'q.ncrRef': 'Réf. NCR', 'q.ncrBy': 'Signalée par {b}, {d}',
  'q.hold': 'Visa EOR requis avant réparation (réglage du projet) : cochez « Visa EOR reçu » d’abord.',
  'q.bad': 'Mesure non valide : nombre positif attendu.', 'q.measure': 'Mesure', 'q.due': 'Échéance de réparation', 'q.state': 'Contrôle des réparations',
  'q.alert': '{l} en retard · {s} proche(s) · {e} attente visa EOR',
  'q.limits': 'Contrôle des réparations (option)', 'q.on': 'Activer sur ce projet : mesures, seuils, échéances', 'q.spec': 'Référence du cahier des charges (facultatif, ex. 02425)',
  'q.limitsHelp': 'Option propre au chantier, désactivée par défaut. Les valeurs viennent du cahier des charges du projet. Seuil vide : pas de contrôle automatique sur cette mesure. Les réglages partent vers les appareils avec le projet.',
  'q.lCrack': 'Fissure à réparer si largeur >', 'q.lSpall': 'Épaufrure à réparer si profondeur >', 'q.lStep': 'Désaffleurement à réparer si >', 'q.lWithin': 'Réparer avant que le tunnelier avance de',
  'q.lEor': 'Point d’arrêt : visa EOR obligatoire avant réparation', 'q.lSave': 'Enregistrer', 'q.saved': 'Réglages enregistrés : ils partent avec le prochain envoi aux appareils.',
}, {
  'q.title': 'Repair control', 'q.w': 'Width', 'q.dp': 'Depth', 'q.a': 'Area', 'q.st': 'Step', 'q.flow': 'Flow',
  'q.flow.dry': 'Dry', 'q.flow.damp': 'Damp', 'q.flow.drip': 'Dripping', 'q.flow.flow': 'Flowing',
  'q.reqManual': 'Repair required (decision)', 'q.r.req': 'decision', 'q.r.crack': 'width > {v}', 'q.r.spall': 'depth > {v}', 'q.r.step': 'step > {v}',
  'q.dueRing': 'repair before ring {n}', 'q.dueEnd': 'repair before the end of the tunnel', 'q.left': '{d} left', 'q.over': 'overdue by {d}',
  'q.l.late': 'Overdue', 'q.l.soon': 'Due soon', 'q.l.eor': 'Awaiting EOR', 'q.l.req': 'To repair', 'q.l.done': 'Repaired', 'q.l.none': 'Not applicable',
  'q.eor': 'EOR approval', 'q.eorGive': 'EOR approval received (inspection before repair)', 'q.eorBy': 'approved by {b}, {d}', 'q.eorNote': 'EOR remark',
  'q.ncr': 'Nonconformance reported to EOR / Owner', 'q.ncrRef': 'NCR ref.', 'q.ncrBy': 'Reported by {b}, {d}',
  'q.hold': 'EOR approval required before repair (project setting): tick "EOR approval received" first.',
  'q.bad': 'Invalid measurement: a positive number is expected.', 'q.measure': 'Measurement', 'q.due': 'Repair deadline', 'q.state': 'Repair control',
  'q.alert': '{l} overdue · {s} due soon · {e} awaiting EOR',
  'q.limits': 'Repair control (option)', 'q.on': 'Enable on this project: measurements, thresholds, deadlines', 'q.spec': 'Specification reference (optional, e.g. 02425)',
  'q.limitsHelp': 'Site-specific option, off by default. Values come from the project specification. Empty threshold: no automatic check on that measurement. Settings travel to the devices with the project.',
  'q.lCrack': 'Repair crack if width >', 'q.lSpall': 'Repair spall if depth >', 'q.lStep': 'Repair step if >', 'q.lWithin': 'Repair before the TBM advances',
  'q.lEor': 'Hold point: EOR approval required before repair', 'q.lSave': 'Save', 'q.saved': 'Settings saved: they go with the next send to the devices.',
});
