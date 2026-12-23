// Controle des reparations : option du projet, desactivee par defaut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Layout } from '../js/geometry.js';
import { prefs } from '../js/i18n.js';
import { cleanImport, normalizeProject, TEMPLATE } from '../js/project.js';
import { cleanQc, holdBlocks, measureText, parseMeasure, qcCheck, qcFormHtml, shown } from '../js/qc.js';

const esc = (s) => String(s ?? '');
const tunnel = (qc, lastRing = 10) => ({ qc, lastRing, layout: new Layout([[1, 'A']], 1000, () => 5) });
const crack = (w, extra = {}) => ({ id: 'a', type: 'crack', stat: 'open', pts: [{ r: 2.5, d: 0 }, { r: 3.5, d: 10 }], m: { w }, ...extra });

test('option absente : rien ne change pour un chantier sans controle', () => {
  const p = normalizeProject({ ...TEMPLATE, name: 'X' });
  assert.equal(p.qc, undefined);
  assert.equal(normalizeProject({ ...TEMPLATE, name: 'X', qc: { on: false, crack: 0.3 } }).qc, undefined);
  const T = tunnel(null);
  const f = crack(5, { req: true });
  assert.equal(qcCheck(f, T).level, 'none');
  assert.equal(holdBlocks(f, T, 'repair'), false);
  assert.equal(qcFormHtml(f, T, 'x', esc), '');
});

test('reglages du projet nettoyes', () => {
  assert.deepEqual(cleanQc({ on: true, spec: ' 02425 ', crack: '0.3', spall: '', withinFt: 300, eor: true }), { on: true, spec: '02425', crack: 0.3, withinFt: 300, eor: true });
  assert.throws(() => cleanQc({ on: true, crack: -1 }));
  const p = normalizeProject({ ...TEMPLATE, name: 'X', qc: { on: true, step: 6 } });
  assert.deepEqual(p.qc, { on: true, step: 6 });
});

test('seuils, echeance et point d arret', () => {
  const T = tunnel({ on: true, crack: 0.3, withinFt: 300, eor: true }, 10);
  assert.equal(qcCheck(crack(0.2), T).repair, false);
  const q = qcCheck(crack(0.5), T);
  assert.equal(q.repair, true);
  assert.deepEqual(q.reasons, ['crack']);
  assert.equal(q.hold, true);
  assert.equal(q.level, 'eor');
  // defaut a 2.5 anneaux de 5 ft => 7.5 ft + 300 ft : anneau 62 ; front fin anneau 10 = 50 ft
  assert.equal(q.dueRing, 62);
  assert.equal(q.left, 257.5);
  assert.equal(holdBlocks(crack(0.5), T, 'repair'), true);
  assert.equal(holdBlocks(crack(0.5), T, 'open'), false);
  const ok = crack(0.5, { eor: { by: 'E', at: '2026-12-23', note: '' } });
  assert.equal(qcCheck(ok, T).level, 'req');
  assert.equal(holdBlocks(ok, T, 'repair'), false);
  assert.equal(qcCheck(ok, tunnel(T.qc, 62)).level, 'late');
  assert.equal(qcCheck(ok, tunnel(T.qc, 45)).level, 'soon');
  assert.equal(qcCheck({ ...ok, stat: 'closed' }, tunnel(T.qc, 62)).level, 'done');
  // point d'arret non active : pas de blocage
  assert.equal(holdBlocks(crack(0.5), tunnel({ on: true, crack: 0.3 }), 'repair'), false);
  // decision manuelle, sans seuil
  assert.equal(qcCheck({ ...crack(null), req: true }, tunnel({ on: true })).level, 'req');
});

test('mesures : stockees en mm, affichees selon l unite', () => {
  const keep = prefs.unit;
  try {
    prefs.unit = 'ft';
    assert.equal(parseMeasure('w', '0.012'), 0.305);
    assert.equal(shown('w', 0.305), 0.012);
    assert.equal(parseMeasure('w', 'abc'), undefined);
    assert.equal(parseMeasure('w', ''), null);
    prefs.unit = 'm';
    assert.equal(parseMeasure('dp', '25,5'), 25.5);
    assert.equal(measureText({ type: 'spall', m: { dp: 25, a: 0.5 } }), '25 mm · 0.5 m²');
    assert.equal(measureText({ type: 'other', m: { dp: 25 } }), '');
  } finally {
    prefs.unit = keep;
  }
});

test('import : champs du controle verifies', () => {
  const P = normalizeProject({ ...TEMPLATE, name: 'X' });
  const base = { id: 'd1', tunnel: `${P.id}/T1`, type: 'crack', g: 1, stat: 'open', pts: [{ r: 1.5, d: 0 }], updatedAt: '2026-12-23T00:00:00Z' };
  const r = cleanImport({ rings: [], defects: [
    { ...base, m: { w: 0.3 }, req: true, eor: { by: 'E', at: 'x', note: '' }, ncr: { by: 'A', at: 'x', ref: 'NCR-1' } },
    { ...base, id: 'd2', m: { w: -1 } },
    { ...base, id: 'd3', m: { flow: 'torrent' } },
    { ...base, id: 'd4', req: 'oui' },
  ] }, P);
  assert.deepEqual(r.defects.map((f) => f.id), ['d1']);
  assert.equal(r.rejected, 3);
});
