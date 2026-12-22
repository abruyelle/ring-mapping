// Graphiques des rapports : barres SVG statiques (impression), une seule serie par graphique,
// donc une seule teinte et pas de legende ; l'identite est portee par les libelles d'axe.
const INK = '#23282D';
const MUTED = '#5C656D';
const GRID = '#E3E6E8';
const BAR = '#257de0';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Graduation lisible : 1, 2, 5 x 10^k, au plus ~5 traits.
export function niceTicks(max) {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw);
  const st = Math.max(1, step);
  const out = [];
  for (let v = 0; v < max + st; v += st) out.push(v);
  return out;
}

// Barre arrondie (4 px) du cote de la valeur, carree sur la ligne de base.
function vBar(x, y0, w, h) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `<path d="M${x},${y0}V${y0 - h + r}Q${x},${y0 - h} ${x + r},${y0 - h}H${x + w - r}Q${x + w},${y0 - h} ${x + w},${y0 - h + r}V${y0}Z" fill="${BAR}"/>`;
}
function hBar(x0, y, w, h) {
  if (w <= 0) return '';
  const r = Math.min(4, h / 2, w);
  return `<path d="M${x0},${y}H${x0 + w - r}Q${x0 + w},${y} ${x0 + w},${y + r}V${y + h - r}Q${x0 + w},${y + h} ${x0 + w - r},${y + h}H${x0}Z" fill="${BAR}"/>`;
}

const frame = (w, h, title, sub, body) => `<figure class="rp-chart"><figcaption><b>${esc(title)}</b>${sub ? ` <span>${esc(sub)}</span>` : ''}</figcaption>
  <svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(title)}" font-family="Segoe UI, system-ui, sans-serif">${body}</svg></figure>`;

/** Barres verticales : data [{label, value}]. Valeurs ecrites quand elles sont peu nombreuses, sinon le maximum. */
export function columns({ title, sub = '', data, w = 500, h = 210 }) {
  const L = 34;
  const B = 34;
  const T = 14;
  const pw = w - L - 8;
  const ph = h - B - T;
  const max = Math.max(0, ...data.map((d) => d.value));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const band = pw / Math.max(1, data.length);
  const bw = Math.max(3, Math.min(22, band - 2));
  const every = Math.ceil(data.length / Math.floor(pw / 34));
  const labelAll = data.length <= 12;
  const maxAt = data.findIndex((d) => d.value === max);
  let s = '';
  for (const v of ticks) {
    const y = T + ph - (v / top) * ph;
    s += `<line x1="${L}" x2="${w - 8}" y1="${y}" y2="${y}" stroke="${GRID}" stroke-width="1"/>`
      + `<text x="${L - 6}" y="${y + 4}" font-size="10" fill="${MUTED}" text-anchor="end">${v}</text>`;
  }
  data.forEach((d, i) => {
    const x = L + i * band + (band - bw) / 2;
    const bh = (d.value / top) * ph;
    s += vBar(x, T + ph, bw, bh);
    if (d.value && (labelAll || i === maxAt)) s += `<text x="${x + bw / 2}" y="${T + ph - bh - 4}" font-size="10" fill="${INK}" text-anchor="middle">${d.value}</text>`;
    if (i % every === 0) s += `<text x="${x + bw / 2}" y="${T + ph + 14}" font-size="10" fill="${MUTED}" text-anchor="middle">${esc(d.label)}</text>`;
  });
  s += `<line x1="${L}" x2="${w - 8}" y1="${T + ph}" y2="${T + ph}" stroke="${MUTED}" stroke-width="1"/>`;
  return frame(w, h, title, sub, s);
}

/** Barres horizontales, pour des libelles longs (types, gravites, statuts). */
export function bars({ title, sub = '', data, w = 500 }) {
  const row = 22;
  const T = 6;
  const h = T + data.length * row + 8;
  const L = Math.min(170, 12 + 6.4 * Math.max(4, ...data.map((d) => String(d.label).length)));
  const pw = w - L - 40;
  const max = Math.max(1, ...data.map((d) => d.value));
  let s = '';
  data.forEach((d, i) => {
    const y = T + i * row;
    const bw = (d.value / max) * pw;
    s += `<text x="${L - 8}" y="${y + 14}" font-size="11" fill="${INK}" text-anchor="end">${esc(d.label)}</text>`
      + hBar(L, y + 4, bw, row - 8)
      + `<text x="${L + bw + 6}" y="${y + 14}" font-size="10" fill="${INK}">${d.value}</text>`;
  });
  s += `<line x1="${L}" x2="${L}" y1="${T}" y2="${h - 8}" stroke="${MUTED}" stroke-width="1"/>`;
  return frame(w, h, title, sub, s);
}
