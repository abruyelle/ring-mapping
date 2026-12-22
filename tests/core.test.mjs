import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AxisPath, Layout, clock, crackLength, fmtLen, fmtStation, makeGeometry, toFt } from '../js/geometry.js';
import { mergeRFR, parseRFR, stationFt } from '../js/rfr.js';
import { TEMPLATE, cleanImport, newerProject, normalizeProject } from '../js/project.js';

const fixture = normalizeProject(JSON.parse(readFileSync(new URL('./fixture.project.json', import.meta.url), 'utf8')));
const geo = makeGeometry(fixture);
const widthOf = (p) => (l) => p.ringTypes[l].width;

test('la cle tombe sur son heure, K12 a la crown et K6 a l invert', () => {
  assert.equal(geo.segAt(12, 0), 'K');
  assert.equal(geo.segAt(3, 90), 'K');
  assert.equal(geo.segAt(6, 180), 'K');
  assert.equal(geo.segAt(6, -180), 'K');
  assert.equal(geo.segAt(9, -90), 'K');
});

test('les segments suivent la cle dans le sens horaire', () => {
  assert.deepEqual([0, 60, 120, 180, -120, -60].map((d) => geo.segAt(12, d)), ['K', 'D', 'E', 'A', 'B', 'C']);
  assert.equal(geo.bounds(12).length, 7);
});

test('cle etroite et nombre de positions libres', () => {
  const p = normalizeProject({
    ...fixture, id: 'x', keyPositions: 16, segments: [{ name: 'K', deg: 20 }, { name: 'A', deg: 170 }, { name: 'B', deg: 170 }],
  });
  const g = makeGeometry(p);
  assert.equal(g.segAt(16, 9), 'K');
  assert.equal(g.segAt(16, 11), 'A');
  assert.equal(g.segAt(4, 90), 'K');
  assert.equal(g.segAt(4, 105), 'A');
});

test('segment sous un point, joint biseaute et passage de -180 a 180 compris', () => {
  const edge = (u) => geo.bounds(12)[1] + geo.offsets[1] * (1 - 2 * u);
  for (const u of [0, 0.5, 1]) {
    assert.equal(geo.segIndex(12, edge(u) - 0.01, u), 0);
    assert.equal(geo.segIndex(12, edge(u) + 0.01, u), 1);
  }
  assert.equal(geo.segIndex(6, 180), 0);
  assert.equal(geo.segIndex(6, -180), 0);
  assert.deepEqual([0, 60, 120, 180, -120, -60].map((d) => geo.names[geo.segIndex(12, d)]), ['K', 'D', 'E', 'A', 'B', 'C']);
});

test('longueur d une fissure qui passe par l invert', () => {
  const layout = { ftOf: () => 0 };
  const circ = 360;
  assert.equal(crackLength([{ r: 1, d: 175 }, { r: 1, d: -175 }], layout, circ), 10);
  assert.equal(crackLength([{ r: 1, d: -5 }, { r: 1, d: 5 }], layout, circ), 10);
});

test('fichier d echange : seules les fiches conformes passent', () => {
  const project = normalizeProject(fixture);
  const tunnel = `${project.id}/${project.tunnels[0].id}`;
  const at = '2026-01-01T00:00:00.000Z';
  const ring = { tunnel, n: 1, key: 3, source: 'rfr', date: '', updatedAt: at };
  const defect = { id: 'a-1', tunnel, type: 'leak', g: 2, stat: 'open', pts: [{ r: 1.5, d: -170 }], updatedAt: at };
  const photo = { id: 'p-1', defect: 'a-1', tunnel, data: 'data:image/jpeg;base64,AAAA', createdAt: at, updatedAt: at };
  const out = cleanImport({
    rings: [ring, { ...ring, n: 3, source: 'saisie', opt: null, pm: null }, { ...ring, n: 2, key: '<img>' }, { ...ring, n: 1e9 }],
    defects: [
      defect, { ...defect, deleted: true, id: 'a-2' }, { ...defect, g: '1"><img>' }, { ...defect, type: '__proto__' },
      { ...defect, pts: [] }, { ...defect, tunnel: 'autre/T1' },
    ],
    photos: [photo, { ...photo, id: 'p-2', data: '', deleted: true }, { ...photo, data: 'x" onerror="y' }, { ...photo, data: 'data:text/html;base64,AAAA' }],
    meta: [{ k: `offset-${tunnel}`, v: 12.5 }, { k: 'lang', v: 'xx' }, { k: 'projects', v: [] }],
  }, project);
  assert.deepEqual(out.rings.map((r) => r.n), [1, 3]);
  assert.deepEqual(out.defects.map((f) => f.id), ['a-1', 'a-2']);
  assert.deepEqual(out.photos.map((p) => p.id), ['p-1', 'p-2']);
  assert.deepEqual(out.meta.map((m) => m.k), [`offset-${tunnel}`]);
  assert.equal(out.rejected, 2 + 4 + 2 + 2);
  assert.throws(() => cleanImport({ rings: 'x', defects: [] }, project), /err.notData/);
});

test('trace du fichier projet refuse s il n est pas numerique', () => {
  assert.throws(() => normalizeProject({ ...fixture, axis: { points: [[0, 0, 0], ['x', 1, 2]] } }), /err.number/);
});

test('projet en metres converti en interne', () => {
  const p = normalizeProject({ ...fixture, id: 'y', unit: 'm', circumference: 20, ringTypes: { L: { material: 'concrete', width: 1.5 }, M: { material: 'fiber', width: 1.2 } } });
  assert.ok(Math.abs(makeGeometry(p).circ - 65.617) < 0.001);
  assert.ok(Math.abs(toFt(1.5, 'm') - 4.92126) < 0.001);
});

test('trace : abscisse, centre au-dessus de l axe et coordonnees du guidage', () => {
  const a = new AxisPath({ points: [[100, 200, 10], [100, 300, 10], [200, 300, 10]], height: 9, coordScale: 2 });
  assert.equal(a.length, 200);
  assert.deepEqual(a.at(50), [-100 + 100, 9 - 0 + 0 + 0, -(250 - 300)].map((v, i) => (i === 0 ? -0 + 0 : v)).map((v) => v + 0));
  assert.deepEqual(a.tangent(50), [0, 0, -1]);
  assert.deepEqual(a.tangent(150), [1, 0, 0]);
  assert.deepEqual(a.fromSurvey([50, 150, 5]), [0, 0, -0]);
});

test('RFR : coordonnees des anneaux conservees', () => {
  const p = parseRFR('AnnNum,PM,CeX,CeY,CeZ,CleOpt,ClePil\n1,0,10,20,30,1,1\n2,1,NaN,NaN,NaN,1,1\n', TEMPLATE.rfr);
  assert.deepEqual(p.rings[0].ce, [10, 20, 30]);
  assert.equal(p.rings[1].ce, undefined);
});

test('position horaire', () => {
  assert.equal(clock(0), '12h');
  assert.equal(clock(90), '3h');
  assert.equal(clock(-90), '9h');
  assert.equal(clock(180), '6h');
});

test('plan : types et longueur cumulee', () => {
  const t = fixture.tunnels[0];
  const l = new Layout(t.plan, t.total, widthOf(fixture));
  assert.equal(l.label(1), 'L');
  assert.equal(l.label(100), 'M');
  assert.equal(l.label(119), 'M');
  assert.equal(l.label(120), 'L');
  assert.equal(l.length, 300 * 5 - 20);
  assert.equal(l.maxWidth, 5);
});

test('conversion anneau <-> pieds avec largeurs mixtes', () => {
  const l = new Layout([[1, 'L'], [3, 'M'], [5, 'L']], 6, widthOf(fixture));
  assert.equal(l.ftOf(3), 10);
  assert.equal(l.ftOf(4.5), 16);
  assert.equal(l.ftOf(5), 18);
  assert.equal(l.ringAtFt(17.9), 4);
  assert.equal(l.ringAtFt(18), 5);
  assert.ok(Math.abs(l.rOf(l.ftOf(4.25)) - 4.25) < 1e-9);
});

test('longueur de fissure sur le developpe', () => {
  const l = new Layout([[1, 'L']], 10, widthOf(fixture));
  assert.ok(Math.abs(crackLength([{ r: 1, d: 0 }, { r: 2, d: 0 }], l, 60) - 5) < 1e-9);
  assert.ok(Math.abs(crackLength([{ r: 1, d: 0 }, { r: 1, d: 180 }], l, 60) - 30) < 1e-9);
});

test('format de station et unites', () => {
  assert.equal(fmtStation(17594.52053), '175+94.52');
  assert.equal(fmtStation(17599.999), '176+00.00');
  assert.equal(fmtStation(5.4), '0+05.40');
  assert.equal(fmtStation(17594.52053, 'm'), '5+362.82');
  assert.equal(fmtStation(32.8083, 'm'), '0+010.00');
  assert.equal(fmtLen(5, 'ft'), '5 ft');
  assert.equal(fmtLen(5, 'm'), '1.52 m');
});

test('fichier projet : erreurs lisibles', () => {
  assert.throws(() => normalizeProject({}), /err.notProject/);
  assert.throws(() => normalizeProject({ ...fixture, name: ' ' }), /err.name/);
  assert.throws(() => normalizeProject({ ...fixture, segments: [{ name: 'A', deg: 100 }, { name: 'B', deg: 100 }, { name: 'C', deg: 100 }] }), /err.segments/);
  assert.throws(() => normalizeProject({ ...fixture, tunnels: [{ id: 'W', name: 'W', total: 5, plan: [[1, 'Z']] }] }), /err.tunnels/);
});

test('projet recu : la version modifiee le plus recemment l emporte', () => {
  const old = normalizeProject({ ...fixture, updatedAt: '2026-12-01T10:00:00.000Z' });
  const neu = normalizeProject({ ...fixture, name: 'Renomme', updatedAt: '2026-12-22T10:00:00.000Z' });
  assert.equal(newerProject(neu, old), neu);
  assert.equal(newerProject(old, neu), old.updatedAt > neu.updatedAt ? old : neu);
  assert.equal(newerProject(neu, fixture), neu, 'un projet sans date est plus ancien');
  assert.equal(newerProject(fixture, undefined), fixture, 'projet inconnu : on le prend');
  assert.equal(normalizeProject({ ...fixture, updatedAt: 'pas une date' }).updatedAt, undefined);
});

test('identifiant tire du nom', () => {
  assert.equal(normalizeProject({ ...TEMPLATE, name: 'Été 2027 / Lot A' }).id, 'ete-2027-lot-a');
});

const cols = TEMPLATE.rfr;

test('RFR : point-virgule, virgule decimale, arret aux anneaux non poses', () => {
  const p = parseRFR('AnnNum;PM;CleOpt;ClePil;RingState\n1;-12,1;6;12;0\n2;-10,6;7;7;0\n3;0;0;0;0\n', cols);
  assert.equal(p.rings.length, 2);
  assert.deepEqual(p.rings[0], { n: 1, key: 12, opt: 6, pm: -12.1 });
  assert.equal(p.offsetM, null);
});

test('RFR : colonnes propres au projet', () => {
  const p = parseRFR('Ring,Chain,Prop,Built\n1,10,2,3\n', { ring: 'Ring', pm: 'Chain', keyProposed: 'Prop', key: 'Built' });
  assert.deepEqual(p.rings, [{ n: 1, key: 3, opt: 2, pm: 10 }]);
});

test('RFR : erreurs lisibles', () => {
  assert.throws(() => parseRFR('a,b\n1,2\n', cols), /err.rfrColumns/);
  assert.throws(() => parseRFR('AnnNum,PM,CleOpt,ClePil\n1,0,1,1\n3,3,1,1\n', cols), /err.rfrGap/);
  assert.throws(() => parseRFR('AnnNum,PM,CleOpt,ClePil\n', cols), /err.rfrNone/);
});

test('fusion RFR : le guidage corrige la cle et garde date et auteur', () => {
  const old = [{ n: 1, key: 4, date: '2026-10-30', by: 'QC', opt: 0, pm: null }];
  const r = mergeRFR(old, { rings: [{ n: 1, key: 5, opt: 5, pm: 1 }, { n: 2, key: 7, opt: 7, pm: 2 }] }, 'p/N', 't');
  assert.deepEqual(r.corrected, [1]);
  assert.equal(r.added, 1);
  assert.equal(r.rings[0].key, 5);
  assert.equal(r.rings[0].date, '2026-10-30');
  assert.equal(r.rings[1].date, '');
});

const REAL = process.env.RFR_FILE;
test('fichier de guidage reel (RFR_FILE)', { skip: !REAL }, () => {
  const p = parseRFR(readFileSync(REAL, 'utf8'), cols);
  assert.ok(p.rings.length >= 1);
  assert.ok(p.offsetM != null);
  console.log('station anneau 1 :', fmtStation(stationFt(p.rings[0].pm, p.offsetM)));
});
