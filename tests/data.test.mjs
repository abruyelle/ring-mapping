// Onglets Donnees et Rapports de l'app Preparation : fonctions sans interface.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePaste, parsePosition, pointsOf } from '../prep/data.js';
import { closedOn, periodRange, statsOf } from '../prep/reports.js';
import { columns, niceTicks } from '../prep/charts.js';
import { cleanImport } from '../js/project.js';
import { prefs } from '../js/i18n.js';
import { chartsHtml, clockText, listState, weekStart, weekly } from '../prep/expert.js';

test('position horaire ou en degres', () => {
  assert.equal(parsePosition('3h'), 90);
  assert.equal(parsePosition('3h30'), 105);
  assert.equal(parsePosition('3:30'), 105);
  assert.equal(parsePosition('12'), 0);
  assert.equal(parsePosition('6h'), -180);
  assert.equal(parsePosition('105°'), 105);
  assert.equal(parsePosition('270°'), -90);
  assert.equal(parsePosition('13h'), null);
  assert.equal(parsePosition('abc'), null);
});

test('points : point, fissure, zone', () => {
  assert.deepEqual(pointsOf('leak', 12, 90), [{ r: 12.5, d: 90 }]);
  assert.deepEqual(pointsOf('crack', 12, 90, 14, 120), [{ r: 12.5, d: 90 }, { r: 14.5, d: 120 }]);
  assert.equal(pointsOf('crack', 12, 90), null);
  const z = pointsOf('zone', 14, 60, 12, 120);
  assert.equal(z.length, 4);
  assert.equal(Math.floor(Math.min(...z.map((p) => p.r))), 12);
  assert.equal(Math.floor(Math.max(...z.map((p) => p.r))), 14);
});

test('collage Excel : en-tete ignore, libelles FR ou EN, erreurs par ligne', () => {
  prefs.lang = 'fr';
  const text = 'Anneau\tPosition\tType\tGravité\n12\t3h\tInfiltration\tMajeure\tOuvert\t2026-12-01\tAB\tgoutte\n'
    + '13\t9h\tspall\t1\n14\t2h\tFissure\tMineure\t\t\t\t\t15\t3h\n20\t3h\tFissure\n999\t3h\tleak\n';
  const r = parsePaste(text, 100);
  assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows[0], { type: 'leak', pts: [{ r: 12.5, d: 90 }], g: 3, stat: 'open', date: '2026-12-01', by: 'AB', note: 'goutte' });
  assert.equal(r.rows[1].type, 'spall');
  assert.equal(r.rows[1].g, 1);
  assert.equal(r.rows[2].pts.length, 2);
  assert.equal(r.errors.length, 2);
});

test('periodes', () => {
  const now = new Date(2026, 11, 23); // mercredi 23/12/2026
  assert.deepEqual(periodRange('today', '', '', now), ['2026-12-23', '2026-12-23']);
  assert.deepEqual(periodRange('week', '', '', now), ['2026-12-21', '2026-12-27']);
  assert.deepEqual(periodRange('lastWeek', '', '', now), ['2026-12-14', '2026-12-20']);
  assert.deepEqual(periodRange('month', '', '', now), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(periodRange('lastMonth', '', '', now), ['2026-11-01', '2026-11-30']);
  assert.deepEqual(periodRange('d7', '', '', now), ['2026-12-17', '2026-12-23']);
  assert.deepEqual(periodRange('all', '', '', now), [null, null]);
  assert.deepEqual(periodRange('custom', '2026-01-01', '', now), ['2026-01-01', null]);
});

test('date de cloture : suivi des reparations, sinon derniere modification', () => {
  assert.equal(closedOn({ stat: 'closed', history: [{ stat: 'repair', date: '2026-12-01' }, { stat: 'closed', date: '2026-12-05' }] }), '2026-12-05');
  assert.equal(closedOn({ stat: 'closed', updatedAt: '2026-12-07T10:00:00Z' }), '2026-12-07');
  assert.equal(closedOn({ stat: 'open' }), null);
});

test('statistiques et graphique', () => {
  prefs.lang = 'fr';
  const T = {
    lastRing: 30,
    rings: new Map([[10, { n: 10, key: 1 }]]),
    geo: { names: ['K', 'A', 'B'], segAt: (key, d) => (Math.abs(d) < 20 ? 'K' : d > 0 ? 'A' : 'B') },
  };
  const f = (r, d, type, g, stat, date) => ({ pts: [{ r: r + 0.5, d }], type, g, stat, date });
  const list = [f(10, 0, 'leak', 1, 'open', '2026-12-01'), f(10, 90, 'leak', 2, 'closed', '2026-12-02'), f(25, -90, 'crack', 3, 'open', '2026-12-09')];
  const s = statsOf(T, list);
  assert.equal(s.byType.find((x) => x.label === 'Infiltration').value, 2);
  assert.deepEqual(s.bySev.map((x) => x.value), [1, 1, 1]);
  assert.deepEqual(s.bySeg.map((x) => x.value), [1, 1, 0]);
  assert.equal(s.byClock[0].value, 1);
  assert.equal(s.byClock[3].value, 1);
  assert.equal(s.byClock[9].value, 1);
  assert.equal(s.byWeek.length, 2);
  assert.deepEqual(s.byWeek.map((x) => x.value), [2, 1]);
  assert.deepEqual(niceTicks(7), [0, 2, 4, 6, 8]);
  const svg = columns({ title: 'T', data: s.byClock });
  assert.match(svg, /<svg/);
  assert.equal((svg.match(/<path/g) ?? []).length, 3);
});

test('import : suivi et verification conformes seulement', () => {
  const project = { id: 'p', keyPositions: 8, tunnels: [{ id: 't', total: 50 }] };
  const base = { id: 'd1', tunnel: 'p/t', type: 'leak', g: 1, stat: 'open', pts: [{ r: 3.5, d: 10 }], date: '2026-12-01', by: 'A', note: '', updatedAt: '2026-12-01T00:00:00Z' };
  const ok = { ...base, history: [{ date: '2026-12-02', stat: 'repair', by: 'B', note: 'x' }], verified: { by: 'C', at: '2026-12-03T00:00:00Z' } };
  const bad1 = { ...base, id: 'd2', history: 'oops' };
  const bad2 = { ...base, id: 'd3', history: [{ date: '2026-12-02', stat: 'bad' }] };
  const bad3 = { ...base, id: 'd4', verified: 'yes' };
  const r = cleanImport({ rings: [], defects: [ok, bad1, bad2, bad3] }, project);
  assert.deepEqual(r.defects.map((d) => d.id), ['d1']);
  assert.equal(r.rejected, 3);
});

test('vue experte : position, listes liees, semaines, graphiques cliquables', () => {
  assert.equal(clockText(200), '6h40');
  assert.equal(clockText(0), '12h00');
  assert.equal(clockText(-90), '9h00');
  assert.equal(clockText(359.9), '12h00');
  const pool = [{ stat: 'open' }, { stat: 'open' }, { stat: 'repair' }];
  assert.deepEqual(listState('stat', ['open', 'repair', 'closed'], ['repair'], pool).map((x) => [x.v, x.n, x.state]),
    [['open', 2, 'ok'], ['repair', 1, 'on'], ['closed', 0, 'off']]);
  assert.equal(weekStart('2026-12-23'), '2026-12-21');
  assert.equal(weekStart('2026-12-27'), '2026-12-21');
  const w = weekly([{ date: '2026-12-22' }, { date: '2026-12-15' }, { date: '2025-01-01' }, {}], 3, new Date('2026-12-23T12:00:00Z'));
  assert.deepEqual(w, [{ start: '2026-12-07', n: 0 }, { start: '2026-12-14', n: 1 }, { start: '2026-12-21', n: 1 }]);
  prefs.lang = 'fr';
  const list = [{ type: 'crack', g: 2, pts: [{ r: 3.5, d: 90 }], date: '2026-12-22' }, { type: 'leak', g: 3, pts: [{ r: 5.5, d: -170 }] }];
  const html = chartsHtml(list, { g: [3], type: [], from: '', to: '' });
  assert.equal((html.match(/<figure/g) || []).length, 4);
  assert.match(html, /data-f="g" data-v="3"/);
  assert.match(html, /data-f="type" data-v="crack"/);
  assert.match(html, /#0A8A4A/); // G3 choisie : barre en vert
});
