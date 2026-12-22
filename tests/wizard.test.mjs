import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeProject } from '../js/project.js';
import { makeGeometry } from '../js/geometry.js';
import { tunnelState } from '../js/tunnel.js';
import { blankDraft, buildProject, check, draftOf } from '../js/wizard.js';

const fixture = normalizeProject(JSON.parse(readFileSync(new URL('./fixture.project.json', import.meta.url), 'utf8')));
const errors = (D, ids) => check(D, ids).flatMap((r) => r.err);
const warnings = (D) => check(D).flatMap((r) => r.warn);

test('ouvrir puis enregistrer un projet le rend a l identique, identifiant compris', () => {
  const p = { ...fixture, id: 'ancien-id', name: 'Nom change depuis' };
  const back = normalizeProject(buildProject(draftOf(p)));
  assert.deepEqual(back, normalizeProject(p));
  assert.equal(back.id, 'ancien-id');
});

test('biseau par type d anneau, saisi en pouces (projet en pieds) ou en mm (projet en metres)', () => {
  const ft = draftOf({ ...fixture, unit: 'ft', keyTaper: 0.0625 });
  assert.deepEqual(ft.types.map((t) => t.taper), ['0.75', '0.75']);
  ft.types[1].taper = '0.6'; // anneaux de 4 ft : biseau different
  const p = normalizeProject(buildProject(ft));
  assert.equal(p.keyTaper, 0.0625);
  assert.equal(p.ringTypes.L.keyTaper, undefined, 'meme biseau que le projet : rien a ajouter');
  assert.equal(p.ringTypes.M.keyTaper, 0.05);
  assert.deepEqual(draftOf(p).types.map((t) => t.taper), ['0.75', '0.6']);
  const m = draftOf({ ...fixture, unit: 'm', keyTaper: 0.02 });
  assert.equal(m.types[0].taper, '20');
  m.types[0].taper = '25';
  m.types[1].taper = '25';
  assert.equal(buildProject(m).keyTaper, 0.025);
  m.types[1].taper = '-1';
  assert.ok(errors(m).some((e) => /biseau/i.test(e)));
  m.types[1].taper = '';
  assert.equal(errors(m).length, 0, 'vide = 0');
});

test('TBM par tunnel : facultatif, garde a l aller-retour', () => {
  const D = draftOf(fixture);
  D.tunnels[0].tbm = ' TBM 1 ';
  const p = normalizeProject(buildProject(D));
  assert.equal(p.tunnels[0].tbm, 'TBM 1');
  assert.equal('tbm' in p.tunnels[1], false);
  assert.equal(draftOf(p).tunnels[0].tbm, 'TBM 1');
});

test('nom deja pris : erreur, la meme que pour un nouveau projet', () => {
  const N = { ...blankDraft(), name: 'Projet exemple' };
  assert.ok(errors(N, ['projet-exemple']).some((e) => /plusieurs tunnels/.test(e)));
});

test('Client Chainage de l anneau 1 : saisi en 175+94.52 ou en nombre, garde avec son sens', () => {
  const D = draftOf(fixture);
  D.tunnels[0].clientStart = '175+94.52';
  D.tunnels[1].clientStart = '16460';
  D.tunnels[1].clientDir = -1;
  const p = normalizeProject(buildProject(D));
  assert.equal(p.tunnels[0].clientStart, 17594.52);
  assert.equal(p.tunnels[0].clientDir, 1);
  assert.equal(p.tunnels[1].clientDir, -1);
  assert.equal(draftOf(p).tunnels[1].clientDir, -1);
  const M = draftOf({ ...fixture, unit: 'm' });
  M.tunnels[0].clientStart = '5+362.82';
  assert.equal(buildProject(M).tunnels[0].clientStart, 5362.82);
  M.tunnels[0].clientStart = 'abc';
  assert.ok(errors(M).some((e) => /illisible/.test(e)));
});

test('Client Chainage : celui de l axe, croissant ou decroissant ; Tunnel Chainage = PM', () => {
  const rings = [{ n: 1, pm: -12.137, key: 1 }, { n: 3, pm: -9.0918, key: 1 }];
  const up = tunnelState(fixture, { ...fixture.tunnels[0], clientStart: 17594.52, clientDir: 1 }, rings, [], 5374.957573);
  assert.equal(up.clientCh(1), '175+94.52');
  assert.equal(up.clientCh(3), '176+04.51');
  assert.equal(up.tunnelCh(1), '-39.82 ft');
  const down = tunnelState(fixture, { ...fixture.tunnels[0], clientStart: 17594.52, clientDir: -1 }, rings, [], null);
  assert.equal(down.clientCh(3), '175+84.53');
  const old = tunnelState(fixture, fixture.tunnels[0], rings, [], 5374.957573); // ancien projet : PM + decalage
  assert.equal(old.clientCh(1), '175+94.52');
});

test('geometrie : chaque type d anneau garde son biseau', () => {
  const g = makeGeometry({ ...fixture, ringTypes: { ...fixture.ringTypes, M: { ...fixture.ringTypes.M, keyTaper: 0.25 } } });
  assert.equal(g.taperOf('L'), g.taper);
  assert.ok(Math.abs(g.taperOf('M') - g.taper / 2) < 1e-12);
  assert.equal(g.offsetsOf('M')[0], g.taperOf('M'));
  assert.equal(g.offsetsOf('inconnu'), g.offsets);
});

test('le trace et ses unites survivent a l aller-retour', () => {
  const axis = { height: 9, coordScale: 3937 / 1200, points: [[0, 0, 0], [100, 50, -2], [200, 60, -4]] };
  const p = { ...fixture, axis, tunnels: fixture.tunnels.map((t) => ({ ...t, axisStart: 12, axisDir: -1 })) };
  const back = normalizeProject(buildProject(draftOf(p)));
  assert.deepEqual(back.axis, axis);
  assert.equal(back.tunnels[0].axisDir, -1);
});

test('renommer un projet existant garde son identifiant ; un nouveau prend celui du nom', () => {
  const D = draftOf(fixture);
  D.name = 'Tout autre nom';
  assert.equal(buildProject(D).id, fixture.id);
  const N = { ...blankDraft(), name: 'Été 2027' };
  assert.equal(buildProject(N).id, 'ete-2027');
});

test('nouveau projet : identifiant deja pris sur l appareil refuse', () => {
  const D = draftOf({ ...fixture, id: undefined });
  assert.ok(errors(D, ['projet-exemple']).some((m) => m.includes('projet-exemple')));
  assert.deepEqual(errors(draftOf(fixture), [fixture.id]), [], 'modifier ce meme projet reste permis');
});

test('identifiant de tunnel avec espace ou barre refuse', () => {
  for (const id of ['T 1', 'T/1', '']) {
    const D = draftOf({ ...fixture, id: undefined });
    D.tunnels[0].id = id;
    assert.ok(errors(D).some((m) => m.startsWith('Tunnel')), JSON.stringify(id));
  }
});

test('projet deja utilise : avertissement si la geometrie change ou si un tunnel disparait', () => {
  const D = draftOf(fixture);
  assert.ok(!warnings(D).some((m) => m.includes('déjà utilisé')));
  D.keyPositions = String(fixture.keyPositions + 4);
  assert.ok(warnings(D).some((m) => m.includes('déjà utilisé')));
  const E = draftOf({ ...fixture, tunnels: [...fixture.tunnels, { ...fixture.tunnels[0], id: 'S', name: 'Sud' }] });
  E.tunnels.pop();
  assert.ok(warnings(E).some((m) => m.includes('Tunnel S retiré')));
});

test('erreurs de saisie habituelles', () => {
  const D = blankDraft();
  D.name = 'X';
  D.circumference = '56,5';
  D.types[0].width = '5';
  D.tunnels[0].total = '100';
  assert.deepEqual(errors(D), []);
  D.segments[0].deg = '50';
  assert.ok(errors(D).some((m) => m.includes('350')));
  D.segments[0].deg = '60';
  D.tunnels[0].plan.push(['120', 'A']);
  assert.ok(errors(D).some((m) => m.includes('hors limites')));
});
