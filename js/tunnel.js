// Etat d'un tunnel pour l'affichage, les rapports et l'Excel : partage par l'app Terrain et l'app Preparation.
import { AxisPath, Layout, makeGeometry, toFt } from './geometry.js';
const FT_PER_M = 3937 / 1200;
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
    qc: project.qc ?? null, // controle des reparations (option du projet)
    geo,
    typeOf,
    layout: new Layout(cfg.plan, cfg.total, widthOf),
    rings: new Map(rings.map((r) => [r.n, r])),
    defects,
    offsetM: offsetM ?? cfg.offsetM,
    get lastRing() {
      return this.rings.size ? Math.max(...this.rings.keys()) : 0;
    },
    // Tunnel Chainage : PM du guidage (m), en pieds ; anneau sans PM : depuis le plus proche qui en a un.
    pmFt(n) {
      const r = this.rings.get(n);
      if (r?.pm != null) return stationFt(r.pm, 0);
      const ref = [...this.rings.values()].find((q) => q.pm != null);
      return ref ? stationFt(ref.pm, 0) + this.layout.start[n] - this.layout.start[ref.n] : null;
    },
    // Tunnel Chainage affiche dans l'unite du projet.
    tunnelCh(n) {
      const ft = this.pmFt(n);
      if (ft == null) return '–';
      return project.unit === 'm' ? `${(ft * 1200 / 3937).toFixed(3)} m` : `${ft.toFixed(2)} ft`;
    },
    // Client Chainage : celui de l'axe, en pieds. Anneau 1 donne par le projet, puis le sens du tunnel :
    // distance tunnelier (PM) quand le guidage la donne, sinon largeurs des anneaux.
    clientFt(n) {
      if (cfg.clientStart != null) {
        const p1 = this.pmFt(1);
        const pn = this.pmFt(n);
        const d = p1 != null && pn != null ? pn - p1 : this.layout.start[n] - this.layout.start[1];
        return toFt(cfg.clientStart, project.unit) + (cfg.clientDir < 0 ? -1 : 1) * d;
      }
      // Ancien projet sans Client Chainage de l'anneau 1 : PM + decalage du RFR.
      const ft = this.pmFt(n);
      return ft != null && this.offsetM != null ? ft + this.offsetM * FT_PER_M : null;
    },
    clientCh(n) {
      const ft = this.clientFt(n);
      return ft == null ? '–' : stationText(ft);
    },
    station(n) {
      return this.clientCh(n);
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
