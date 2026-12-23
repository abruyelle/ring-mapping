// Ring Mapping Preparation : l'app du bureau (PC). Elle prepare les projets, importe le guidage RFR,
// envoie les paquets aux telephones et tablettes, recoit et fusionne leurs releves, edite les rapports.
// Meme code que l'app Terrain (../js), mais sa propre base sur l'appareil.
import { useDatabase, store } from '../js/store.js';
import { normalizeProject } from '../js/project.js';
import { mergeRFR, parseRFR } from '../js/rfr.js';
import { addStrings, applyI18n, prefs, t as tr } from '../js/i18n.js';
import { buildReport, defectRow, exportExcel } from '../js/report.js';
import { loadTunnelState } from '../js/tunnel.js';
import { offerFile, packetFile, readJSON, receiveData, safeName } from '../js/exchange.js';
import { Wizard } from '../js/wizard.js';
import { FR, EN } from './strings.js';
import { FR as FR2, EN as EN2 } from './strings-tabs.js';
import { DataTab } from './data.js';
import { parseMeasure, qcCounts, qcOn, shown, measureUnit } from '../js/qc.js';
import { ReportsTab } from './reports.js';

useDatabase('ring-mapping-prep');
addStrings(FR, EN);
addStrings(FR2, EN2);

const APP_VERSION = 'p10'; // garder en phase avec VERSION dans prep/sw.js
const HISTORY = 40;
const RECENT = 25;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const message = (err) => (String(err.message).includes('.') && !err.message.includes(' ') ? tr(err.message) : err.message);
const when = (iso) => (iso ? new Date(iso).toLocaleString(prefs.lang === 'fr' ? 'fr-FR' : 'en-US', { dateStyle: 'short', timeStyle: 'short' }) : '–');

let PROJECTS = [];
let P = null;
let TUNNELS = []; // etat de chaque tunnel du projet courant
let author = '';
let TAB = 'board';

// --- Messages --------------------------------------------------------------
let toastTimer;
function say(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4500);
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// --- Projets ---------------------------------------------------------------
async function saveProjects() {
  await store.setMeta('projects', PROJECTS);
}

async function addProject(p) {
  const i = PROJECTS.findIndex((x) => x.id === p.id);
  if (i >= 0) PROJECTS[i] = p;
  else PROJECTS.push(p);
  await saveProjects();
}

async function loadProject(id) {
  P = PROJECTS.find((p) => p.id === id) ?? PROJECTS[0] ?? null;
  if (P) await store.setMeta('project', P.id);
  await refresh();
}

async function refresh() {
  $('welcome').hidden = !!P;
  $('ppTabs').hidden = !P;
  for (const id of ['board', 'data', 'reports']) $(id).hidden = !P || TAB !== id;
  $('prep').classList.toggle('xp-wide', !!P && TAB === 'data');
  $('bEdit').hidden = !P;
  $('project').hidden = !PROJECTS.length;
  $('project').innerHTML = PROJECTS.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  if (!P) {
    $('title').textContent = 'Ring Mapping';
    return;
  }
  $('project').value = P.id;
  $('title').textContent = P.name;
  TUNNELS = await Promise.all(P.tunnels.map((t) => loadTunnelState(P, t)));
  tunnelTable();
  recentTable();
  qcPanel();
  await history();
  const sent = await store.getMeta('sentField-' + P.id);
  $('lastSent').textContent = sent ? tr('prep.lastSent', { d: when(sent.at), r: sent.rings, f: sent.defects }) : tr('prep.neverSent');
  if (TAB === 'data') data.show();
  if (TAB === 'reports') await reports.show();
}

// --- Onglets : Projet, Donnees, Rapports ---------------------------------------
const app = {
  project: () => P,
  tunnels: () => TUNNELS,
  author: () => author,
  say: (m) => say(m),
};
const data = new DataTab(app);
const reports = new ReportsTab(app);

function placeholders() {
  document.querySelectorAll('[data-i18n-ph]').forEach((e) => (e.placeholder = tr(e.dataset.i18nPh)));
  data.labels();
}

async function showTab(id) {
  TAB = id;
  document.querySelectorAll('#ppTabs [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
  for (const x of ['board', 'data', 'reports']) $(x).hidden = !P || x !== id;
  $('prep').classList.toggle('xp-wide', !!P && id === 'data');
  if (!P) return;
  if (id === 'board') {
    tunnelTable();
    recentTable();
  } else if (id === 'data') data.show();
  else await reports.show();
}
$('ppTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) showTab(b.dataset.tab);
});

function tunnelTable() {
  $('tunRows').innerHTML = TUNNELS.map((T) => {
    const built = T.lastRing;
    const open = T.defects.filter((f) => f.stat === 'open').length;
    const last = T.rings.get(built);
    const pct = Math.round((100 * built) / T.total);
    return `<tr>
      <td><strong>${esc(T.name)}</strong> <span class="empty small">${esc(T.id)}</span>${T.tbm ? `<br><span class="empty small">TBM : ${esc(T.tbm)}</span>` : ''}</td>
      <td class="r">${built} / ${T.total}<span class="pp-bar"><i style="width:${pct}%"></i></span></td>
      <td class="r">${built ? `${esc(T.clientCh(built))}<br><span class="empty small">${esc(T.tunnelCh(built))}</span>` : '–'}</td>
      <td>${last ? esc([last.date, 'K' + last.key].filter(Boolean).join(' · ')) : '–'}</td>
      <td class="r">${open} / ${T.defects.length}${qcAlert(T)}</td>
      <td><label class="btn"><span>${tr('prep.rfrImport')}</span><input type="file" accept=".csv,text/csv" class="vh" data-rfr="${esc(T.id)}"></label>
        <span class="empty small">${T.clientStart == null ? tr('prep.noOffset') : tr('pose.offset', { v: `${T.clientCh(1)} (${tr(T.clientDir < 0 ? 'ch.down' : 'ch.up')})` })}</span></td>
      <td><div class="switch"><button class="btn" type="button" data-pdf="${esc(T.id)}">${tr('exp.pdf')}</button><button class="btn" type="button" data-xls="${esc(T.id)}">${tr('exp.excel')}</button></div></td>
    </tr>`;
  }).join('');
}

// Controle des reparations (option) : alertes du tunnel, vides si l'option est desactivee ou rien a signaler.
function qcAlert(T) {
  if (!qcOn(T)) return '';
  const c = qcCounts(T);
  return c.late + c.soon + c.eor ? `<br><span class="small ${c.late ? 'pp-late' : 'empty'}">${esc(tr('q.alert', { l: c.late, s: c.soon, e: c.eor }))}</span>` : '';
}

const QC_INPUTS = [['qcCrack', 'crack', 'w'], ['qcSpall', 'spall', 'dp'], ['qcStep', 'step', 'st']];
const FT_PER_M = 3937 / 1200;

function qcPanel() {
  const q = P.qc ?? {};
  $('qcOn').checked = !!q.on;
  $('qcFields').hidden = !q.on;
  $('qcSpec').value = q.spec ?? '';
  for (const [id, k, mk] of QC_INPUTS) $(id).value = shown(mk, q[k]);
  $('qcWithin').value = q.withinFt != null ? Number((prefs.unit === 'm' ? q.withinFt / FT_PER_M : q.withinFt).toFixed(2)) : '';
  $('qcEor').checked = !!q.eor;
  document.querySelectorAll('[data-qcu]').forEach((e) => (e.textContent = e.dataset.qcu === 'len' ? prefs.unit : measureUnit(e.dataset.qcu)));
}

$('qcOn').onchange = (e) => ($('qcFields').hidden = !e.target.checked);
$('qcSave').onclick = async () => {
  const raw = { on: $('qcOn').checked, spec: $('qcSpec').value, eor: $('qcEor').checked };
  for (const [id, k, mk] of QC_INPUTS) {
    const v = parseMeasure(mk, $(id).value);
    if (v === undefined) return say(tr('q.bad'));
    if (v != null) raw[k] = v;
  }
  const w = $('qcWithin').value.trim().replace(',', '.');
  if (w) {
    const x = Number(w);
    if (!(x >= 0)) return say(tr('q.bad'));
    raw.withinFt = Number((prefs.unit === 'm' ? x * FT_PER_M : x).toFixed(3));
  }
  // Nouvelle date de modification : le projet a jour remplace l'ancien sur les appareils au prochain envoi.
  const p = normalizeProject({ ...P, qc: raw, updatedAt: new Date().toISOString() });
  await addProject(p);
  P = p;
  await refresh();
  say(tr('q.saved'));
};

function recentTable() {
  const rows = TUNNELS.flatMap((T) => T.defects.map((f) => ({ f, T })))
    .sort((a, b) => (b.f.updatedAt ?? '').localeCompare(a.f.updatedAt ?? ''))
    .slice(0, RECENT);
  $('recent').innerHTML = rows.length ? rows.map(({ f, T }) => {
    const r = defectRow(f, T);
    return `<tr><td>${esc(when(f.updatedAt))}</td><td>${esc(T.name)}</td><td>${r.rings}</td><td>${esc(r.type)}</td><td class="g${f.g}">${esc(r.severity)}</td>
      <td>${esc(r.status)}</td><td>${r.photos || ''}</td><td>${esc(r.by)}</td><td>${esc(r.note)}</td></tr>`;
  }).join('') : `<tr><td class="empty" colspan="9">${tr('prep.noDefects')}</td></tr>`;
}

async function history() {
  const list = await store.getMeta('received-' + P.id, []);
  $('history').innerHTML = list.length ? list.map((h) => `<li><span>${esc(h.by || tr('send.field'))} · ${tr('prep.logLine', { r: h.rings, d: h.defects, p: h.photos })}</span><time>${esc(when(h.at))}</time></li>`).join('')
    : `<li class="empty">${tr('prep.noHistory')}</li>`;
}

// --- Assistant de projet ----------------------------------------------------
const wizard = new Wizard($('wiz'), {
  ids: () => PROJECTS.map((p) => p.id),
  project: (id) => PROJECTS.find((p) => p.id === id),
  async save(raw) {
    // L'assistant ne connait pas le controle des reparations : on garde les reglages du projet.
    const p = normalizeProject({ ...raw, qc: raw.qc ?? PROJECTS.find((x) => x.id === raw.id)?.qc });
    await addProject(p);
    await loadProject(p.id);
    say(tr('msg.projectSaved'));
  },
  async remove(id) {
    return removeProject(PROJECTS.find((p) => p.id === id));
  },
  close: () => {},
  notify: say,
  loadDraft: () => store.getMeta('draft'),
  saveDraft: (D) => store.setMeta('draft', D),
});

async function removeProject(p) {
  if (!p || !confirm(tr('msg.confirmProject', { p: p.name }))) return false;
  await store.deleteProject(p.id);
  PROJECTS = PROJECTS.filter((x) => x.id !== p.id);
  await saveProjects();
  await loadProject(PROJECTS[0]?.id);
  return true;
}

// --- Fichiers recus ---------------------------------------------------------
// Fichier projet (cree ici ou ailleurs) ou paquet d'un appareil : reconnu a son contenu.
async function receiveFiles(files) {
  let last = null;
  const notes = [];
  for (const file of files) {
    try {
      const r = await receiveData(await readJSON(file), PROJECTS);
      await addProject(r.project);
      last = r.project.id;
      if (r.kind === 'project') {
        notes.push(tr('msg.projectSaved'));
        continue;
      }
      const list = await store.getMeta('received-' + r.project.id, []);
      list.unshift({ at: new Date().toISOString(), sentAt: r.sentAt, by: r.by, packet: r.packet, rings: r.rings, defects: r.defects, photos: r.photos, file: file.name });
      await store.setMeta('received-' + r.project.id, list.slice(0, HISTORY));
      notes.push(tr('prep.merged', { b: r.by || tr('send.field'), r: r.rings, d: r.defects, p: r.photos })
        + (r.rejected ? ` ${tr('msg.rejected', { n: r.rejected })}` : ''));
    } catch (err) {
      notes.push(`${file.name} : ${err instanceof SyntaxError ? tr('err.notData') : message(err)}`);
    }
  }
  if (last) await loadProject(last);
  if (notes.length) say(notes.join(' · '));
}

$('receive').addEventListener('change', (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) receiveFiles(files);
});

const importProject = (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) receiveFiles(files);
};
$('pImport').addEventListener('change', importProject);
$('pImport2').addEventListener('change', importProject);

// Les fichiers recus (Quick Share, Teams, e-mail) se deposent sur la fenetre.
window.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault(); // sinon le navigateur ouvre le fichier a la place de l'app
  if ($('wiz').hidden) $('dropZone').classList.add('over');
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('dropZone').classList.remove('over');
});
window.addEventListener('drop', (e) => {
  $('dropZone').classList.remove('over');
  const files = [...(e.dataTransfer?.files ?? [])];
  if (!files.length) return;
  e.preventDefault();
  if ($('wiz').hidden) receiveFiles(files);
});

// --- Guidage RFR, rapports ---------------------------------------------------
$('tunRows').addEventListener('change', async (e) => {
  const input = e.target.closest('[data-rfr]');
  if (!input) return;
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const T = TUNNELS.find((x) => x.id === input.dataset.rfr);
  try {
    const parsed = parseRFR(await file.text(), P.rfr, P.keyPositions);
    if (parsed.rings[parsed.rings.length - 1].n > T.total) throw new Error(tr('msg.rfrTooLong', { n: T.total }));
    const m = mergeRFR([...T.rings.values()], parsed, T.key, new Date().toISOString());
    await store.saveRings(m.rings);
    if (parsed.offsetM != null) await store.setMeta('offset-' + T.key, parsed.offsetM);
    await refresh();
    say(`${T.name} : ${tr('msg.rfrRead', { n: m.rings.length, a: m.added })}${m.corrected.length ? tr('msg.rfrFixed', { n: m.corrected.length }) : ''}`);
  } catch (err) {
    say(message(err));
  }
});

$('tunRows').addEventListener('click', async (e) => {
  const pdf = e.target.closest('[data-pdf]');
  const xls = e.target.closest('[data-xls]');
  if (pdf) {
    const T = TUNNELS.find((x) => x.id === pdf.dataset.pdf);
    await buildReport($('report'), T, author);
    await Promise.all([...document.querySelectorAll('#report img')].map((i) => i.decode().catch(() => {})));
    window.print();
  } else if (xls) {
    exportExcel(TUNNELS.find((x) => x.id === xls.dataset.xls));
  }
});

// --- Envois ------------------------------------------------------------------
// Vers les appareils : projet, anneaux et defauts (sans photos, deja sur les appareils qui les ont prises).
$('bSend').onclick = async () => {
  const data = await store.exportProject(P, { kind: 'to-field', by: author });
  const stamp = new Date().toTimeString().slice(0, 5).replace(':', '');
  const file = packetFile(data, `${P.name} ${tr('send.toField')} ${today()} ${stamp}`);
  const defects = data.defects.filter((f) => !f.deleted).length;
  const sent = await offerFile(file, {
    title: tr('send.titleField'),
    info: tr('send.infoField', { s: (file.size / 1e6).toFixed(1), r: data.rings.length, d: defects }),
  });
  if (!sent) return;
  await store.setMeta('sentField-' + P.id, { at: data.exportedAt, rings: data.rings.length, defects });
  await refresh();
  say(tr('msg.sent'));
};

$('bProjectFile').onclick = () => download(`${safeName(P.name)}.ringproject.json`, JSON.stringify(P, null, 2), 'application/json');

$('bBackup').onclick = async () => {
  const data = await store.exportProject(P, { by: author });
  download(`${safeName(P.name)} ${tr('prep.office')} ${today()}.json`, JSON.stringify(data), 'application/json');
  say(tr('msg.backup'));
};

// --- Commandes ---------------------------------------------------------------
$('bNew').onclick = () => wizard.open(null);
$('bCreate').onclick = () => wizard.open(null);
$('bEdit').onclick = () => P && wizard.open(P);
$('bDelete').onclick = () => removeProject(P);
$('project').onchange = (e) => loadProject(e.target.value);
$('author').onchange = (e) => {
  author = e.target.value.trim();
  store.setMeta('author', author);
};
$('lang').onchange = async (e) => {
  prefs.lang = e.target.value;
  await store.setMeta('lang', prefs.lang);
  applyI18n();
  placeholders();
  if (!$('wiz').hidden) wizard.render();
  await refresh();
};
$('unit').onchange = async (e) => {
  prefs.unit = e.target.value;
  await store.setMeta('unit', prefs.unit);
  await refresh();
};

(async () => {
  prefs.lang = await store.getMeta('lang', 'fr');
  prefs.unit = await store.getMeta('unit', 'ft');
  $('lang').value = prefs.lang;
  $('unit').value = prefs.unit;
  $('version').textContent = APP_VERSION;
  applyI18n();
  placeholders();
  author = await store.getMeta('author', '');
  $('author').value = author;
  navigator.storage?.persist?.();
  PROJECTS = await store.getMeta('projects', []);
  await loadProject(await store.getMeta('project'));
  if ('serviceWorker' in navigator) {
    const updating = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => updating && say(tr('msg.updated', { v: APP_VERSION })));
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
  }
})();
