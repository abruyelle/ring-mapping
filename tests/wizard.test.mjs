import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeProject } from '../js/project.js';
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

test('biseau saisi en pouces (projet en pieds) ou en mm (projet en metres), garde dans l unite du projet', () => {
  const ft = draftOf({ ...fixture, unit: 'ft', keyTaper: 0.0625 });
  assert.equal(ft.keyTaper, '0.75');
  ft.keyTaper = '1.5';
  assert.equal(buildProject(ft).keyTaper, 0.125);
  const m = draftOf({ ...fixture, unit: 'm', keyTaper: 0.02 });
  assert.equal(m.keyTaper, '20');
  m.keyTaper = '25';
  assert.equal(buildProject(m).keyTaper, 0.025);
  assert.equal(normalizeProject(buildProject(draftOf({ ...fixture, keyTaper: 0.0625 }))).keyTaper, 0.0625);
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
