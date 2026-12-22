// Echanges entre l'app Preparation (PC) et l'app Terrain : un seul format de fichier, une seule fusion.
// Paquet = { app: 'ring-mapping', kind, by, exportedAt, project, rings, defects, photos, meta }.
//   to-field  : du PC vers le terrain (projet, anneaux, defauts, sans photos)
//   to-office : du terrain vers le PC (photos nouvelles depuis le dernier envoi)
//   backup    : tout
import { FORMAT, cleanImport, newerProject, normalizeProject } from './project.js';
import { store } from './store.js';
import { t as tr } from './i18n.js';

/**
 * Fichier recu, reconnu a son contenu. projects : projets de l'appareil.
 * Rend { kind: 'project', project } ou { kind: 'data', project, updated, rings, defects, photos, rejected, by, sentAt, packet }.
 * Le paquet est fusionne dans le stockage ; enregistrer le projet rendu reste a la charge de l'app.
 */
export async function receiveData(data, projects) {
  if (data?.format === FORMAT) return { kind: 'project', project: normalizeProject(data) };
  if (data?.app !== 'ring-mapping' || !data.project) throw new Error('err.notData');
  const incoming = normalizeProject(data.project);
  const known = projects.find((p) => p.id === incoming.id);
  const project = newerProject(incoming, known); // le projet modifie sur PC remplace l'ancien
  const clean = cleanImport(data, project);
  const n = await store.importData(clean);
  return {
    kind: 'data', project, updated: !!known && project !== known, rings: n.rings, defects: n.defects,
    photos: clean.photos.filter((p) => !p.deleted).length, rejected: clean.rejected,
    by: typeof data.by === 'string' ? data.by.slice(0, 80) : '', sentAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    packet: ['to-field', 'to-office', 'backup'].includes(data.kind) ? data.kind : 'backup',
  };
}

export const readJSON = async (file) => JSON.parse(await file.text());

function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/**
 * Propose un fichier : partage du systeme (Quick Share, AirDrop, Teams, e-mail...) ou enregistrement.
 * Le partage part d'un toucher dans la fenetre : iOS refuse un partage lance apres un calcul.
 * Rend true si le fichier est parti ou enregistre, false si l'utilisateur a renonce.
 */
export function offerFile(file, { title, info }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.id = 'sendDlg';
    const canShare = !!navigator.canShare?.({ files: [file] });
    dlg.innerHTML = `<div class="box"><h2></h2><p class="empty" id="sendInfo"></p><p class="empty small"></p>
      <div class="switch">${canShare ? '<button class="btn primary" id="sendShare" type="button"></button>' : ''}
      <button class="btn${canShare ? '' : ' primary'}" id="sendSave" type="button"></button><button class="btn" id="sendCancel" type="button"></button></div></div>`;
    dlg.querySelector('h2').textContent = title;
    dlg.querySelector('#sendInfo').textContent = info;
    dlg.querySelector('.small').textContent = tr('send.help');
    dlg.querySelector('#sendSave').textContent = tr('send.save');
    dlg.querySelector('#sendCancel').textContent = tr('p.cancel');
    let done = false;
    const end = (ok) => {
      if (done) return;
      done = true;
      dlg.close();
      dlg.remove();
      resolve(ok);
    };
    if (canShare) {
      const share = dlg.querySelector('#sendShare');
      share.textContent = tr('send.share');
      share.onclick = async () => {
        try {
          await navigator.share({ files: [file], title: file.name });
          end(true);
        } catch (err) {
          if (err.name !== 'AbortError') dlg.querySelector('.small').textContent = tr('msg.shareFail');
        }
      };
    }
    dlg.querySelector('#sendSave').onclick = () => {
      download(file);
      end(true);
    };
    dlg.querySelector('#sendCancel').onclick = () => end(false);
    dlg.addEventListener('cancel', () => end(false));
    document.body.append(dlg);
    dlg.showModal();
  });
}

export const safeName = (s) => String(s).replace(/[^\w -]+/g, '_');
export const packetFile = (data, name) => new File([JSON.stringify(data)], safeName(name) + '.json', { type: 'application/json' });
