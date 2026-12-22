// Stockage sur l'appareil (IndexedDB). Toute la lecture et l'ecriture passent par cet objet.
// Les anneaux et defauts portent la cle "<projet>/<tunnel>".
// Chaque app a sa base : l'app Terrain 'ring-mapping', l'app Preparation la sienne (useDatabase avant tout acces).
let DB = 'ring-mapping';
const VERSION = 2;

export function useDatabase(name) {
  DB = name;
}

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('rings')) {
        db.createObjectStore('rings', { keyPath: ['tunnel', 'n'] });
        db.createObjectStore('defects', { keyPath: 'id' });
        db.createObjectStore('meta', { keyPath: 'k' });
      }
      if (!db.objectStoreNames.contains('photos')) {
        db.createObjectStore('photos', { keyPath: 'id' }).createIndex('defect', 'defect');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbReady = null;

async function tx(stores, mode, work) {
  const db = await (dbReady ??= open());
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const out = work(t);
    t.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const all = (name) => tx([name], 'readonly', (t) => t.objectStore(name).getAll());
const inProject = (id) => (r) => r.tunnel.startsWith(id + '/');

// Garde la version la plus recente de chaque fiche : un defaut supprime reste supprime.
export function newerThan(incoming, existing, keyOf) {
  const old = new Map(existing.map((x) => [keyOf(x), x]));
  return incoming.filter((x) => {
    const o = old.get(keyOf(x));
    return !o || (x.updatedAt ?? '') > (o.updatedAt ?? '');
  });
}

export const store = {
  async rings(tunnel) {
    return (await all('rings')).filter((r) => r.tunnel === tunnel).sort((a, b) => a.n - b.n);
  },
  async defects(tunnel) {
    return (await all('defects')).filter((d) => d.tunnel === tunnel);
  },
  saveRings(rings) {
    return tx(['rings'], 'readwrite', (t) => {
      const s = t.objectStore('rings');
      rings.forEach((r) => s.put(r));
    });
  },
  saveDefect(d) {
    return tx(['defects'], 'readwrite', (t) => void t.objectStore('defects').put(d));
  },
  async photosOf(defect) {
    const list = await tx(['photos'], 'readonly', (t) => t.objectStore('photos').index('defect').getAll(defect));
    return list.filter((p) => !p.deleted).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  savePhoto(p) {
    return tx(['photos'], 'readwrite', (t) => void t.objectStore('photos').put(p));
  },
  async getMeta(k, fallback = null) {
    const r = await tx(['meta'], 'readonly', (t) => t.objectStore('meta').get(k));
    return r ? r.v : fallback;
  },
  setMeta(k, v) {
    return tx(['meta'], 'readwrite', (t) => void t.objectStore('meta').put({ k, v }));
  },
  async deleteProject(id) {
    const rings = (await all('rings')).filter(inProject(id));
    const defects = (await all('defects')).filter(inProject(id));
    const photos = (await all('photos')).filter(inProject(id));
    await tx(['rings', 'defects', 'photos'], 'readwrite', (t) => {
      rings.forEach((r) => t.objectStore('rings').delete([r.tunnel, r.n]));
      defects.forEach((d) => t.objectStore('defects').delete(d.id));
      photos.forEach((p) => t.objectStore('photos').delete(p.id));
    });
  },
  // kind : backup (tout), to-field (du PC vers le terrain, sans photos), to-office (du terrain vers le PC,
  // photos modifiees depuis photosSince seulement). Un seul format : la fusion est la meme partout.
  async exportProject(project, { kind = 'backup', photosSince = '', by = '' } = {}) {
    const offsets = (await all('meta')).filter((m) => m.k.startsWith('offset-' + project.id + '/'));
    const photos = kind === 'to-field' ? [] : (await all('photos'))
      .filter((p) => inProject(project.id)(p) && (kind !== 'to-office' || (p.updatedAt ?? '') > photosSince));
    return {
      app: 'ring-mapping', version: VERSION, kind, by, exportedAt: new Date().toISOString(), project,
      rings: (await all('rings')).filter(inProject(project.id)),
      defects: (await all('defects')).filter(inProject(project.id)),
      photos,
      meta: offsets,
    };
  },
  async importData(data) {
    const rings = newerThan(data.rings, await all('rings'), (r) => r.tunnel + '#' + r.n);
    const defects = newerThan(data.defects, await all('defects'), (d) => d.id);
    const photos = newerThan(data.photos ?? [], await all('photos'), (p) => p.id);
    await tx(['rings', 'defects', 'photos', 'meta'], 'readwrite', (t) => {
      rings.forEach((r) => t.objectStore('rings').put(r));
      defects.forEach((d) => t.objectStore('defects').put(d));
      photos.forEach((p) => t.objectStore('photos').put(p));
      data.meta.forEach((m) => t.objectStore('meta').put(m));
    });
    return { rings: rings.length, defects: defects.length };
  },
};
