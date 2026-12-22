// App Preparation (prep/) avec l'app Terrain, dans Edge, profils vierges :
// creation du projet, RFR, envoi aux appareils, releve sur le terrain, retour au bureau, rapports, hors-ligne.
// Lancer : PLAYWRIGHT_CORE=<chemin de playwright-core> node tests/e2e-prep.mjs <sortie> <fichier projet> <fichier RFR>
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';

const require = createRequire(process.env.PLAYWRIGHT_CORE + '/');
const { chromium } = require('playwright-core');
const [out, projectFile, rfr] = process.argv.slice(2);
const PORT = '5182';
const URL_FIELD = `http://localhost:${PORT}/`;
const URL_PREP = `http://localhost:${PORT}/prep/`;

const server = spawn(process.execPath, ['serve.mjs'], { env: { ...process.env, PORT }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(e.message));
  pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  pg.on('dialog', (d) => d.accept());
  return pg;
};
const json = async (name) => JSON.parse(await readFile(join(out, name), 'utf8'));
const save = async (pg, click, name) => {
  const [d] = await Promise.all([pg.waitForEvent('download'), pg.click(click)]);
  await d.saveAs(join(out, name));
};
const toast = (pg, re) => pg.waitForFunction((s) => new RegExp(s).test(document.querySelector('#toast').textContent), re.source);

try {
  const office = await browser.newContext({ viewport: { width: 1440, height: 950 }, acceptDownloads: true });
  const pc = watch(await office.newPage());

  // Premier lancement : accueil, creation guidee avec controles pendant la saisie.
  await pc.goto(URL_PREP);
  await pc.waitForSelector('#welcome:not([hidden])');
  assert.equal(await pc.title(), 'Ring Mapping Préparation');
  await pc.screenshot({ path: join(out, 'p0-accueil.png') });
  await pc.click('#bCreate');
  await pc.waitForSelector('#wiz:not([hidden])');
  assert.match(await pc.textContent('#wz-msgs'), /nom/);
  await pc.fill('#wz-f-name', 'Chantier test');
  assert.equal(await pc.textContent('#wz-id'), 'chantier-test');
  await pc.click('#wz-steps [data-go="1"]');
  await pc.fill('#wz-f-circumference', '60');
  await pc.fill('#wz-seg-deg-0', '50');
  assert.match(await pc.textContent('#wz-msgs'), /350/);
  await pc.fill('#wz-seg-deg-0', '60');
  await pc.screenshot({ path: join(out, 'p0-projet-anneau.png') });
  await pc.click('#wz-steps [data-go="2"]');
  await pc.fill('#wz-type-w-0', '5');
  await pc.fill('#wz-type-taper-0', '0.75');
  await pc.click('[data-act="typeAdd"]');
  await pc.fill('#wz-type-w-1', '4');
  await pc.fill('#wz-type-taper-1', '0.6');
  assert.match(await pc.textContent('#wz-form thead'), /Biseau de clé \(in\)/);
  await pc.screenshot({ path: join(out, 'p0-types.png') });
  await pc.click('#wz-steps [data-go="3"]');
  await pc.fill('#wz-f-tunnels-0-total', '1000');
  await pc.fill('#wz-f-tunnels-0-id', 'T 1');
  assert.match(await pc.textContent('#wz-msgs'), /identifiant/);
  await pc.fill('#wz-f-tunnels-0-id', 'T1');
  await pc.click('#wz-steps [data-go="6"]');
  await pc.click('#wz-saveApp');
  await pc.waitForSelector('#board:not([hidden])');
  assert.ok(await pc.locator('#wiz').isHidden());
  assert.match(await pc.textContent('#tunRows'), /0 \/ 1000/);
  assert.equal(await pc.textContent('#title'), 'Chantier test');

  // Modifier et renommer : l'identifiant reste, les tunnels existants sont proteges.
  await pc.click('#bEdit');
  await pc.waitForSelector('#wiz:not([hidden])');
  await pc.fill('#wz-f-name', 'Chantier renommé');
  assert.match(await pc.textContent('#wz-form'), /chantier-test \(conservé/);
  await pc.click('#wz-steps [data-go="3"]');
  assert.equal(await pc.getAttribute('#wz-f-tunnels-0-id', 'readonly'), '', 'tunnel existant protege');
  await pc.click('#wz-steps [data-go="6"]');
  await pc.click('#wz-saveApp');
  await pc.waitForFunction(() => document.querySelector('#title').textContent === 'Chantier renommé');
  assert.equal(await pc.inputValue('#project'), 'chantier-test');

  // Meme nom en "Nouveau projet" : l'assistant propose d'ouvrir le projet existant pour lui ajouter un tunnel.
  await pc.click('#bNew');
  await pc.waitForSelector('#wiz:not([hidden])');
  await pc.fill('#wz-f-name', 'Chantier test');
  await pc.waitForSelector('[data-act="openExisting"]');
  assert.match(await pc.textContent('#wz-msgs'), /plusieurs tunnels/);
  await pc.click('[data-act="openExisting"]');
  await pc.waitForSelector('#wz-f-tunnels-0-tbm');
  assert.match(await pc.textContent('#wz-form'), /chantier-test|Tunnel 1/);
  await pc.fill('#wz-f-tunnels-0-tbm', 'TBM 1');
  await pc.fill('#wz-f-tunnels-0-clientStart', '10+00');
  await pc.selectOption('#wz-f-tunnels-0-clientDir', '-1');
  await pc.click('[data-act="tunDup"][data-i="0"]');
  assert.equal(await pc.inputValue('#wz-f-tunnels-1-tbm'), 'TBM 1');
  assert.match(await pc.inputValue('#wz-f-tunnels-1-name'), /copie/);
  assert.equal(await pc.getAttribute('#wz-f-tunnels-1-id', 'readonly'), null, 'nouveau tunnel : identifiant modifiable');
  await pc.screenshot({ path: join(out, 'p0-tunnels.png'), fullPage: true });
  await pc.click('#wz-steps [data-go="6"]');
  await pc.click('#wz-saveApp');
  await pc.waitForSelector('#wiz', { state: 'hidden' });
  await pc.waitForFunction(() => document.querySelectorAll('#tunRows tr').length === 2);
  assert.match(await pc.textContent('#tunRows'), /TBM : TBM 1/);
  assert.match(await pc.textContent('#tunRows tr:first-child'), /anneau 1 : 10\+00\.00 \(décroissant\)/);
  assert.equal(await pc.locator('#project option').count(), 1, 'pas de second projet');

  // Projet reel par fichier, puis guidage RFR sur son premier tunnel.
  await pc.setInputFiles('#pImport', projectFile);
  await pc.waitForFunction(() => document.querySelectorAll('#project option').length === 2);
  const prt = JSON.parse(await readFile(projectFile, 'utf8'));
  assert.equal(await pc.inputValue('#project'), prt.id);
  assert.equal(await pc.locator('#tunRows tr').count(), prt.tunnels.length);
  await pc.setInputFiles('#tunRows tr:first-child [data-rfr]', rfr);
  await toast(pc, /anneaux lus/);
  const built = Number((await pc.locator('#tunRows tr:first-child td.r').first().textContent()).split('/')[0]);
  assert.ok(built > 100, 'anneaux poses apres RFR : ' + built);
  assert.match(await pc.textContent('#tunRows tr:first-child td:nth-child(3)'), /^\d+\+\d\d\.\d\d/, 'Client Chainage du front (ancien projet : PM + valeur RingState)');
  await pc.screenshot({ path: join(out, 'p1-tableau.png') });

  // Envoi aux appareils : projet, anneaux, sans photos.
  await pc.fill('#author', 'Bureau');
  await pc.locator('#author').blur();
  assert.match(await pc.textContent('#lastSent'), /Rien/);
  await pc.click('#bSend');
  await pc.waitForSelector('#sendDlg[open]');
  assert.match(await pc.textContent('#sendInfo'), /sans photos/);
  await save(pc, '#sendSave', 'prep-vers-terrain.json');
  const toField = await json('prep-vers-terrain.json');
  assert.equal(toField.kind, 'to-field');
  assert.equal(toField.by, 'Bureau');
  assert.equal(toField.rings.length, built);
  assert.equal(toField.photos.length, 0);
  await pc.waitForFunction(() => /Dernier envoi/.test(document.querySelector('#lastSent').textContent));

  // Terrain : un appareil neuf demarre avec le paquet, releve un defaut avec photo, renvoie au bureau.
  const field = await browser.newContext({ viewport: { width: 1360, height: 950 }, acceptDownloads: true });
  const tab = watch(await field.newPage());
  await tab.goto(URL_FIELD);
  await tab.waitForSelector('#projDlg[open]');
  await tab.setInputFiles('#pImport', join(out, 'prep-vers-terrain.json'));
  await tab.waitForFunction(() => !document.querySelector('#projDlg').open);
  await tab.waitForFunction((n) => document.querySelector('#stats b').textContent.startsWith(n + ' /'), built);
  await tab.fill('#author', 'Équipe A');
  await tab.locator('#author').blur();
  const box = await tab.locator('#map').boundingBox();
  await tab.click('[data-tool="leak"]');
  await tab.mouse.click(box.x + 650, box.y + 300);
  await tab.waitForFunction(() => document.querySelectorAll('#rows tr[data-id]').length === 1);
  await tab.fill('#dN', 'Venue d’eau');
  await tab.locator('#dN').blur();
  await tab.setInputFiles('#dPhoto', 'icon-192.png');
  await tab.waitForFunction(() => document.querySelectorAll('#dThumbs img').length === 1);
  await tab.click('#bSend');
  await tab.waitForSelector('#sendDlg[open]');
  assert.match(await tab.textContent('#sendInfo'), /1 photo/);
  await save(tab, '#sendSave', 'terrain-vers-bureau.json');
  assert.equal((await json('terrain-vers-bureau.json')).kind, 'to-office');

  // Bureau : reception, historique, derniers defauts.
  await pc.setInputFiles('#receive', join(out, 'terrain-vers-bureau.json'));
  await toast(pc, /Équipe A/);
  await pc.waitForFunction(() => document.querySelectorAll('#history li:not(.empty)').length === 1);
  assert.match(await pc.textContent('#history'), /Équipe A · 0 anneaux et 1 défauts mis à jour, 1 photos reçues/);
  assert.match(await pc.textContent('#recent'), /Infiltration/);
  assert.match(await pc.textContent('#recent'), /Venue d’eau/);
  assert.match(await pc.textContent('#tunRows tr:first-child'), /1 \/ 1/);

  // Fichier depose sur la fenetre : meme fusion, rien de nouveau.
  const text = await readFile(join(out, 'terrain-vers-bureau.json'), 'utf8');
  await pc.evaluate((t) => {
    const dt = new DataTransfer();
    dt.items.add(new File([t], 'depose.json', { type: 'application/json' }));
    window.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, cancelable: true }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }));
  }, text);
  await pc.waitForFunction(() => document.querySelectorAll('#history li:not(.empty)').length === 2);
  assert.match(await pc.textContent('#history li:first-child'), /0 anneaux et 0 défauts/);
  await pc.screenshot({ path: join(out, 'p2-recu.png'), fullPage: true });

  // Le bureau renvoie : l'appareil garde son defaut, le projet ne regresse pas.
  await pc.click('#bSend');
  await pc.waitForSelector('#sendDlg[open]');
  await save(pc, '#sendSave', 'prep-vers-terrain-2.json');
  const back = await json('prep-vers-terrain-2.json');
  assert.equal(back.defects.length, 1);
  assert.equal(back.photos.length, 0);
  await tab.setInputFiles('#restore', join(out, 'prep-vers-terrain-2.json'));
  await toast(tab, /Fusion terminée/);
  await tab.waitForFunction(() => document.querySelectorAll('#rows tr[data-id]').length === 1);

  // Rapports PDF (avec la photo recue) et Excel.
  await save(pc, '#tunRows tr:first-child [data-xls]', 'prep-export.xlsx');
  await pc.evaluate(() => { window.print = () => {}; });
  await pc.click('#tunRows tr:first-child [data-pdf]');
  await pc.waitForFunction(() => document.querySelectorAll('#report .r-photos img').length === 1);
  await pc.pdf({ path: join(out, 'prep-rapport.pdf'), landscape: true, printBackground: true });
  await save(pc, '#bProjectFile', 'prep-projet.ringproject.json');
  assert.equal((await json('prep-projet.ringproject.json')).id, prt.id);
  await save(pc, '#bBackup', 'prep-sauvegarde.json');
  assert.equal((await json('prep-sauvegarde.json')).photos.length, 1);

  // Langue et unites.
  await pc.selectOption('#lang', 'en');
  await pc.waitForFunction(() => document.body.textContent.includes('Received from devices'));
  await pc.waitForFunction(() => document.querySelector('#history').textContent.includes('rings and'));
  await pc.selectOption('#unit', 'm');
  await pc.selectOption('#lang', 'fr');
  await pc.selectOption('#unit', 'ft');

  // Deux apps, deux bases : l'app Terrain ouverte sur le PC ne voit pas les projets du bureau.
  const fieldOnPc = watch(await office.newPage());
  await fieldOnPc.goto(URL_FIELD);
  await fieldOnPc.waitForSelector('#projDlg[open]');
  await fieldOnPc.evaluate(() => navigator.serviceWorker.ready);
  await fieldOnPc.close();

  // Hors-ligne : chaque app garde son cache.
  await pc.evaluate(() => navigator.serviceWorker.ready);
  await pc.reload();
  await pc.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const keys = await pc.evaluate(() => caches.keys());
  assert.ok(keys.some((k) => k.startsWith('rm-prep-')), 'cache Preparation : ' + keys);
  assert.ok(keys.some((k) => k.startsWith('ring-mapping-')), 'cache Terrain intact : ' + keys);
  assert.equal(await pc.evaluate(() => navigator.serviceWorker.controller.scriptURL.endsWith('/prep/sw.js')), true);
  await office.setOffline(true);
  await pc.reload();
  await pc.waitForSelector('#board:not([hidden])');
  await pc.waitForFunction(() => document.querySelector('#recent').textContent.includes('Infiltration'));
  await office.setOffline(false);

  // Retirer un projet du PC.
  await pc.selectOption('#project', 'chantier-test');
  await pc.waitForFunction(() => document.querySelector('#title').textContent === 'Chantier renommé');
  await pc.click('#bDelete');
  await pc.waitForFunction(() => document.querySelectorAll('#project option').length === 1);
  assert.equal(await pc.inputValue('#project'), prt.id);

  // Petit ecran de portable : pas de debordement.
  await pc.setViewportSize({ width: 1024, height: 768 });
  assert.ok(await pc.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'pas de debordement a 1024 px');
  await pc.screenshot({ path: join(out, 'p3-1024.png') });

  assert.deepEqual(errors, []);
  console.log('E2E PREP OK');
} finally {
  await browser.close();
  server.kill();
}
