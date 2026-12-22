// Calage du gabarit sur une photo par points : chaque point relie un croisement de joints du gabarit
// (coordonnees 3D de l'anneau) a sa place sur la photo (pixels de l'image).
// On cherche la position de l'appareil (hors axe compris), son orientation et la focale de l'objectif.
// Repere de la camera comme three.js : elle regarde vers -Z, le haut de l'image est +Y.
// q : quaternion [x, y, z, w] de la camera vers le monde, t : position, F : focale en pixels de l'image.

const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qConj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qNorm = (q) => {
  const l = Math.hypot(...q) || 1;
  return q.map((v) => v / l);
};
// Petite rotation donnee par un vecteur (axe x angle en radians).
const qExp = (w) => {
  const a = Math.hypot(w[0], w[1], w[2]);
  if (a < 1e-12) return [w[0] / 2, w[1] / 2, w[2] / 2, 1];
  const s = Math.sin(a / 2) / a;
  return [w[0] * s, w[1] * s, w[2] * s, Math.cos(a / 2)];
};
const rotate = (q, v) => qMul(qMul(q, [v[0], v[1], v[2], 0]), qConj(q)).slice(0, 3);

// Pixel de l'image (origine en haut a gauche) ou tombe le point X, ou null derriere l'appareil.
export function project(pose, X, iw, ih) {
  const c = rotate(qConj(pose.q), [X[0] - pose.t[0], X[1] - pose.t[1], X[2] - pose.t[2]]);
  if (c[2] > -1e-6) return null;
  return [iw / 2 + (pose.F * c[0]) / -c[2], ih / 2 - (pose.F * c[1]) / -c[2]];
}

function apply(base, p) {
  return {
    q: qNorm(qMul(base.q, qExp([p[0], p[1], p[2]]))),
    t: [base.t[0] + p[3], base.t[1] + p[4], base.t[2] + p[5]],
    F: base.F * Math.exp(p[6]),
  };
}

// Resout A x = b (7 x 7), pivot partiel.
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-15) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/**
 * pins : [{ X: [x, y, z], at: [px, py] }] en pixels de l'image.
 * start : pose de depart (derniere solution), prior : pose donnee par la visee, vers laquelle
 * on revient quand les points ne suffisent pas a tout fixer. radius : rayon du tunnel, l'appareil reste dedans.
 */
export function solvePose({ pins, iw, ih, start, prior = start, radius }) {
  let best = refine({ pins, iw, ih, start, prior, radius });
  if (pins.length < 4 || best.rms < 1) return best;
  // Calage imparfait : on repart d'autres positions de l'appareil et d'autres focales, on garde le meilleur.
  for (const [x, y, z] of [[0, 0, 0], [0, -0.5, 0], [0.4, -0.4, 0], [-0.4, -0.4, 0], [0, -0.5, 0.7], [0, -0.5, -0.7], [0, 0.4, 0]]) {
    for (const k of [1, 0.6, 1.7]) {
      const s = { q: best.q, t: [x * radius, y * radius, best.t[2] + z * radius], F: best.F * k };
      const p = refine({ pins, iw, ih, start: s, prior, radius });
      if (p.rms < best.rms) best = p;
      if (best.rms < 1) return best;
    }
  }
  return best;
}

function refine({ pins, iw, ih, start, prior, radius }) {
  const n = pins.length;
  if (!n) return { ...prior, rms: 0 };
  // Avec peu de points on tourne plutot que de deplacer l'appareil ; avec 4 points et plus, les points decident.
  const soft = n >= 4 ? 1e-3 : 0.02;
  const wRot = 0.1 * soft * prior.F;
  const wPos = (0.6 * soft * prior.F) / radius;
  const wFoc = 0.6 * soft * prior.F;
  const back = 4 * Math.max(iw, ih);
  const residuals = (pose) => {
    const r = [];
    for (const pin of pins) {
      const s = project(pose, pin.X, iw, ih);
      if (s) r.push(s[0] - pin.at[0], s[1] - pin.at[1]);
      else r.push(back, back);
    }
    // Ecart a la visee, exprime en pixels pour se comparer aux points.
    const dq = qMul(qConj(prior.q), pose.q);
    const sgn = dq[3] < 0 ? -2 : 2;
    r.push(wRot * dq[0] * sgn, wRot * dq[1] * sgn, wRot * dq[2] * sgn);
    r.push(...[0, 1, 2].map((k) => wPos * (pose.t[k] - prior.t[k])));
    r.push(wFoc * Math.log(pose.F / prior.F));
    return r;
  };
  const cost = (r) => r.reduce((s, v) => s + v * v, 0);
  // L'appareil reste dans le tunnel et pres de l'anneau vise.
  const keep = (pose) => {
    const h = Math.hypot(pose.t[0], pose.t[1]);
    const max = 0.9 * radius;
    if (h > max) pose.t = [(pose.t[0] * max) / h, (pose.t[1] * max) / h, pose.t[2]];
    pose.t[2] = Math.max(-8 * radius, Math.min(8 * radius, pose.t[2]));
    pose.F = Math.max(0.2 * Math.max(iw, ih), Math.min(10 * Math.max(iw, ih), pose.F));
    return pose;
  };
  let pose = keep({ q: [...start.q], t: [...start.t], F: start.F });
  let r = residuals(pose);
  let c = cost(r);
  let mu = 1e-3;
  const steps = [1e-5, 1e-5, 1e-5, 1e-4 * radius, 1e-4 * radius, 1e-4 * radius, 1e-5];
  for (let it = 0; it < 60; it++) {
    const J = steps.map((h, j) => {
      const p = [0, 0, 0, 0, 0, 0, 0];
      p[j] = h;
      return residuals(apply(pose, p)).map((v, i) => (v - r[i]) / h);
    });
    const A = J.map((a) => J.map((b) => a.reduce((s, v, i) => s + v * b[i], 0)));
    const g = J.map((a) => a.reduce((s, v, i) => s + v * r[i], 0));
    let improved = false;
    for (let tries = 0; tries < 8 && !improved; tries++) {
      const delta = solve(A.map((row, i) => row.map((v, k) => (i === k ? v * (1 + mu) + 1e-9 : v))), g.map((v) => -v));
      if (!delta) {
        mu *= 10;
        continue;
      }
      const next = keep(apply(pose, delta));
      const rn = residuals(next);
      const cn = cost(rn);
      if (cn < c) {
        const gain = c - cn;
        [pose, r, c] = [next, rn, cn];
        mu = Math.max(1e-7, mu / 3);
        improved = true;
        if (gain < 1e-10 * (1 + c)) it = Infinity;
      } else mu *= 4;
    }
    if (!improved) break;
  }
  const err = pins.map((pin) => {
    const s = project(pose, pin.X, iw, ih);
    return s ? Math.hypot(s[0] - pin.at[0], s[1] - pin.at[1]) : back;
  });
  return { ...pose, rms: Math.sqrt(err.reduce((s, v) => s + v * v, 0) / n), err };
}
