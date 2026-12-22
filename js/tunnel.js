// Etat d'un tunnel pour l'affichage, les rapports et l'Excel : partage par l'app Terrain et l'app Preparation.
import { AxisPath, Layout, makeGeometry, toFt } from './geometry.js';
import { stationFt } from './rfr.js';
import { stationText } from './i18n.js';
import { LEGACY_STATUS } from './config.js';
import { store } from './store.js';

export function tunnelState(project, cfg, rings, defects, offsetM) {
  const geo = makeGeometry(project);
  const types = project.ringTypes;
  const widest = Math.max(...Object.values(types).map((x) => x.width));
  const typeOf = (label) => ({ ...types[label], narrow: types[label].width < widest });
  const widthOf = (label) => toFt(types[label].width, project.unit);
  return {
    ...cfg,
    axis: project.axis && cfg.axisStart !== undefined ? { path: new AxisPath(project.axis), dir: cfg.axisDir } : null,
    key: project.id + '/' + cfg.id,
    projectName: project.name,
    geo,
    typeOf,
    layout: new Layout(cfg.plan, cfg.total, widthOf),
    rings: new Map(rings.map((r) => [r.n, r])),
    defects,
    offsetM: offsetM ?? cfg.offsetM,
    get lastRing() {
      return this.rings.size ? Math.max(...this.rings.keys()) : 0;
    },
    station(n) {
      const r = this.rings.get(n);
      if (r?.pm != null && this.offsetM != null) return stationText(stationFt(r.pm, this.offsetM));
      const ref = [...this.rings.values()].find((q) => q.pm != null);
      if (ref && this.offsetM != null) {
        return stationText(stationFt(ref.pm, this.offsetM) + this.layout.start[n] - this.layout.start[ref.n]);
      }
      return '–';
    },
  };
}

// Tunnel lu depuis le stockage de l'appareil, defauts supprimes ecartes.
export async function loadTunnelState(project, cfg) {
  const key = project.id + '/' + cfg.id;
  const defects = (await store.defects(key)).filter((f) => !f.deleted);
  defects.forEach((f) => (f.stat = LEGACY_STATUS[f.stat] ?? f.stat));
  return tunnelState(project, cfg, await store.rings(key), defects, await store.getMeta('offset-' + key));
}
