import test from 'node:test';
import assert from 'node:assert/strict';
import { project, solvePose } from '../js/pose.js';

const R = 10; // rayon du tunnel, pieds
const [iw, ih] = [1920, 1440];
const rad = (d) => (d * Math.PI) / 180;
const world = (z, deg) => [R * Math.sin(rad(deg)), R * Math.cos(rad(deg)), z];

// Quaternion d'une camera qui regarde vers dir, le haut de l'image vers up.
function lookAt(dir, up) {
  const n = (v) => v.map((x) => x / Math.hypot(...v));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = n(dir.map((v) => -v));
  const x = n(cross(up, z));
  const y = cross(z, x);
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}

// Croisements de joints de 3 anneaux de 5 pieds, 7 segments.
const corners = [];
for (const z of [7.5, 2.5, -2.5, -7.5]) for (let i = 0; i < 7; i++) corners.push(world(z, -170 + i * (360 / 7) + z * 3));

// Appareil tenu a 1,5 m sous l'axe et decale, 9 pieds avant l'anneau, vise la voute de l'anneau.
const truth = { q: lookAt([0.35, 0.75, -0.55], [0, 0, -1]), t: [2.5, -5, 9], F: 1450 };
const seen = corners.map((X) => ({ X, at: project(truth, X, iw, ih) }))
  .filter((p) => p.at && p.at[0] > 50 && p.at[0] < iw - 50 && p.at[1] > 50 && p.at[1] < ih - 50);
// Visee de depart grossiere : sur l'axe, mauvaise focale, 12 degres a cote.
const rough = { q: lookAt([0.5, 0.7, -0.5], [0.15, 0, -1]), t: [0, 0, 0], F: 1100 };

test('assez de croisements visibles pour le cas d essai', () => {
  assert.ok(seen.length >= 6, `${seen.length} croisements`);
});

test('4 croisements et plus : position hors axe, orientation et focale retrouvees', () => {
  const spread = [0, 2, seen.length - 3, seen.length - 1].map((i) => seen[i]);
  for (const pins of [spread, seen]) {
    const p = solvePose({ pins, iw, ih, start: rough, radius: R });
    assert.ok(p.rms < 1, `rms ${p.rms}`);
    assert.ok(Math.hypot(...p.t.map((v, k) => v - truth.t[k])) < 0.3, `position ${p.t}`);
    assert.ok(Math.abs(p.F / truth.F - 1) < 0.03, `focale ${p.F}`);
    // Tous les autres croisements tombent aussi a leur place.
    for (const c of seen) {
      const s = project(p, c.X, iw, ih);
      assert.ok(Math.hypot(s[0] - c.at[0], s[1] - c.at[1]) < 4);
    }
  }
});

test('photo legerement bruitee : le calage reste a quelques pixels', () => {
  const noisy = seen.map((p, i) => ({ X: p.X, at: [p.at[0] + ((i * 7) % 5) - 2, p.at[1] + ((i * 3) % 5) - 2] }));
  const p = solvePose({ pins: noisy, iw, ih, start: rough, radius: R });
  assert.ok(p.rms < 4, `rms ${p.rms}`);
  assert.ok(Math.hypot(...p.t.map((v, k) => v - truth.t[k])) < 1);
});

test('1 ou 2 croisements : le gabarit tourne vers les points sans partir de l axe', () => {
  for (const pins of [seen.slice(0, 1), [seen[0], seen[seen.length - 1]]]) {
    const p = solvePose({ pins, iw, ih, start: rough, radius: R });
    assert.ok(p.rms < 2, `${pins.length} point(s), rms ${p.rms}`);
    assert.ok(Math.hypot(...p.t) < 0.5 * R, `position ${p.t}`);
  }
});

test('l appareil reste dans le tunnel', () => {
  const far = seen.map((p) => ({ X: p.X, at: [iw - p.at[0], p.at[1]] }));
  const p = solvePose({ pins: far, iw, ih, start: rough, radius: R });
  assert.ok(Math.hypot(p.t[0], p.t[1]) <= 0.9 * R + 1e-9);
});
