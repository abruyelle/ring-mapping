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

  // Onglet Donnees : formulaire, collage Excel, carte, verification, suivi des reparations, photos, actions groupees.
  const rows = () => pc.locator('#dtRows tr[data-id]').count();
  await pc.click('#ppTabs [data-tab="data"]');
  await pc.waitForSelector('#data:not([hidden])');
  assert.ok(await pc.locator('#board').isHidden());
  await pc.waitForFunction(() => document.querySelectorAll('#dtRows tr[data-id]').length === 1);
  await pc.selectOption('#nT', 'crack');
  assert.ok(await pc.locator('#nEnd').isVisible());
  await pc.fill('#nN1', '20');
  await pc.fill('#nP1', '3h');
  await pc.fill('#nN2', '22');
  await pc.fill('#nP2', '4h30');
  await pc.fill('#nNote', 'saisie bureau');
  await pc.click('#dtNew button[type="submit"]');
  await pc.waitForFunction(() => document.querySelectorAll('#dtRows tr[data-id]').length === 2);
  assert.match(await pc.textContent('#dtDetail'), /Fissure · Anneau 20–22/);
  await pc.fill('#dtPaste', 'Anneau\tPosition\tType\tGravité\n30\t3h\tÉpaufrure\tMajeure\n30\t3h20\tspall\t1\n9999\t3h\tleak\t1\n');
  await pc.waitForFunction(() => /2 lignes prêtes · 1 erreurs/.test(document.querySelector('#dtPasteInfo').textContent));
  await pc.click('#dtPasteGo');
  await pc.waitForFunction(() => document.querySelectorAll('#dtRows tr[data-id]').length === 4);
  assert.match(await pc.textContent('#dtCount'), /2 doublons possibles/);
  await pc.check('#dtDup');
  assert.equal(await rows(), 2);
  await pc.uncheck('#dtDup');
  await pc.locator('#dtScroller').scrollIntoViewIfNeeded();
  const mapBox = await pc.locator('#dtScroller canvas').boundingBox();
  await pc.click('#dtTools [data-tool="lip"]');
  await pc.mouse.click(mapBox.x + mapBox.width * 0.6, mapBox.y + 200);
  await pc.waitForFunction(() => document.querySelectorAll('#dtRows tr[data-id]').length === 5);
  assert.equal(await pc.getAttribute('#dtTools [data-tool="view"]', 'aria-pressed'), 'true', 'retour a Consulter');
  await pc.screenshot({ path: join(out, 'p4-donnees.png'), fullPage: true });

  // Le defaut recu du terrain : verifie, en reparation, puis clos avec une photo apres reparation.
  await pc.click('#xpLists [data-f="type"][data-v="leak"]');
  assert.equal(await rows(), 1);
  assert.match(await pc.textContent('#xpChips'), /Type.*Infiltration/);
  assert.equal(await pc.getAttribute('#xpLists [data-f="type"][data-v="leak"]', 'aria-pressed'), 'true');
  await pc.click('#dtRows tr[data-id]');
  await pc.waitForSelector('#xV');
  await pc.check('#xV');
  await pc.waitForFunction(() => /par Bureau/.test(document.querySelector('#dtDetail').textContent));
  await pc.selectOption('#xS', 'repair');
  await pc.waitForFunction(() => document.querySelectorAll('.pp-hist li:not(.empty)').length === 1);
  await pc.selectOption('#hS', 'closed');
  await pc.fill('#hN', 'injection résine, entreprise X');
  await pc.click('#xHist button');
  await pc.waitForFunction(() => document.querySelectorAll('.pp-hist li:not(.empty)').length === 2);
  assert.equal(await pc.inputValue('#xS'), 'closed');
  await pc.selectOption('#xStage', 'after');
  await pc.setInputFiles('#xPhoto', 'icon-192.png');
  await pc.waitForFunction(() => document.querySelectorAll('#xThumbs img').length === 2);
  assert.match(await pc.textContent('#xThumbs'), /Après réparation/);
  await pc.click('#dtReset');
  await pc.click('#xpLists [data-f="ver"][data-v="ok"]');
  assert.equal(await rows(), 1);
  await pc.click('#dtReset');
  assert.equal(await rows(), 5);

  // Controle des reparations : option du projet, absente par defaut, puis activee (seuil fissure, 300 ft, visa EOR).
  assert.ok(await pc.locator('#data th[data-qc]').first().isHidden(), 'option desactivee : pas de colonnes');
  assert.equal(await pc.locator('#xpLists [data-f="qc"]').count(), 0);
  await pc.click('#ppTabs [data-tab="board"]');
  assert.ok(await pc.locator('#qcFields').isHidden());
  await pc.check('#qcOn');
  await pc.fill('#qcSpec', '02425');
  await pc.fill('#qcCrack', '0.012');
  await pc.fill('#qcWithin', '300');
  await pc.check('#qcEor');
  await pc.click('#qcSave');
  await toast(pc, /Réglages enregistrés/);
  assert.equal(await pc.inputValue('#qcCrack'), '0.012');
  await pc.click('#ppTabs [data-tab="data"]');
  await pc.waitForSelector('#data:not([hidden])');
  assert.ok(await pc.locator('#data th[data-qc]').first().isVisible());
  await pc.click('#xpLists [data-f="type"][data-v="crack"]');
  await pc.click('#dtRows tr[data-id]');
  await pc.waitForSelector('#xMw');
  assert.match(await pc.textContent('#dtDetail .qc-box h3'), /Contrôle des réparations \(02425\)/);
  await pc.fill('#xMw', '0.02');
  await pc.press('#xMw', 'Tab');
  await pc.waitForFunction(() => /largeur > 0\.012 in/.test(document.querySelector('#dtDetail').textContent));
  assert.match(await pc.textContent('#dtDetail'), /dépassée de/, 'front au-dela de 300 ft');
  await pc.selectOption('#xS', 'repair');
  await toast(pc, /Visa EOR requis/);
  assert.equal(await pc.inputValue('#xS'), 'open', 'point d arret : statut refuse sans visa');
  await pc.check('#xEor');
  await pc.waitForFunction(() => /visa de Bureau/.test(document.querySelector('#dtDetail').textContent));
  await pc.selectOption('#xS', 'repair');
  await pc.waitForFunction(() => document.querySelector('#xS')?.value === 'repair');
  assert.match(await pc.textContent('#dtRows'), /0\.02 in/);
  assert.match(await pc.textContent('#xpLists'), /En retard/);
  await pc.screenshot({ path: join(out, 'p4-controle.png'), fullPage: true });
  await pc.click('#dtReset');
  assert.equal(await rows(), 5);

  // Actions groupees : tout marquer verifie, puis supprimer la derniere saisie.
  await pc.check('#dtAll');
  await pc.click('#dtBulkVer');
  await pc.waitForFunction(() => /0 à vérifier/.test(document.querySelector('#dtCount').textContent));
  await pc.uncheck('#dtAll');
  await pc.click('#xpLists [data-f="type"][data-v="lip"]');
  await pc.check('#dtRows [data-chk]');
  await pc.click('#dtBulkDel');
  await pc.waitForFunction(() => document.querySelectorAll('#dtRows tr[data-id]').length === 0);
  await pc.click('#dtReset');
  assert.equal(await rows(), 4);

  // Vue experte : graphiques et listes lies, selection d'anneaux en glissant, barre d'etat, zones a ouvrir ou fermer.
  assert.equal(await pc.locator('#xpCharts .xp-chart').count(), 4);
  await pc.click('#xpCharts [data-f="type"][data-v="crack"]');
  assert.equal(await rows(), 1);
  assert.equal(await pc.getAttribute('#xpLists [data-f="type"][data-v="crack"]', 'aria-pressed'), 'true');
  await pc.click('#xpChips [data-chip="type"]');
  assert.equal(await rows(), 4);
  assert.ok(await pc.locator('#xpLists .xp-item.off').count() >= 1, 'valeurs exclues en gris');
  await pc.locator('#dtScroller').scrollIntoViewIfNeeded();
  const mb = await pc.locator('#dtScroller canvas').boundingBox();
  await pc.mouse.move(mb.x + mb.width * 0.5, mb.y + 150);
  await pc.waitForFunction(() => /Anneau \d+ · \d+h\d\d · segment/.test(document.querySelector('#xpCursor').textContent));
  await pc.mouse.down();
  await pc.mouse.move(mb.x + mb.width * 0.7, mb.y + 150, { steps: 6 });
  await pc.mouse.up();
  await pc.waitForFunction(() => /Anneaux/.test(document.querySelector('#xpChips').textContent));
  assert.ok(Number(await pc.inputValue('#dtR2')) > Number(await pc.inputValue('#dtR1')), 'anneaux choisis en glissant');
  await pc.click('#dtReset');
  assert.equal(await rows(), 4);
  assert.ok((await pc.locator('#xpOverview').boundingBox()).width > 200);
  await pc.waitForFunction(() => /anneau \d+/.test(document.querySelector('#xp3dRing').textContent));
  await pc.click('#xp3dModes [data-m3d="model"]');
  await pc.click('[data-close="charts"]');
  assert.ok(await pc.locator('[data-view="charts"]').isHidden());
  await pc.click('#xpViews summary');
  assert.equal(await pc.isChecked('#xpViewList input[data-v="charts"]'), false);
  await pc.uncheck('#xpViewList input[data-v="filters"]');
  assert.ok(await pc.locator('[data-view="filters"]').isHidden());
  await pc.screenshot({ path: join(out, 'p4-vues-reduites.png'), fullPage: true });
  await pc.reload();
  await pc.evaluate(() => { window.print = () => {}; });
  await pc.click('#ppTabs [data-tab="data"]');
  await pc.waitForFunction(() => document.querySelectorAll('#dtRows tr[data-id]').length === 4);
  assert.ok(await pc.locator('[data-view="charts"]').isHidden(), 'disposition gardee');
  await pc.click('#xpViews summary');
  await pc.click('#xpViewList [data-all="on"]');
  assert.ok(await pc.locator('[data-view="charts"]').isVisible());
  assert.ok(await pc.locator('[data-view="filters"]').isVisible());
  await pc.click('#dtRows tr[data-id]');
  await pc.waitForTimeout(400);
  await pc.screenshot({ path: join(out, 'p4-vue-experte.png'), fullPage: true });

  // Les corrections repartent avec le paquet suivant.
  await pc.click('#ppTabs [data-tab="board"]');
  await pc.waitForSelector('#board:not([hidden])');
  await save(pc, '#bBackup', 'prep-sauvegarde-2.json');
  const saved2 = await json('prep-sauvegarde-2.json');
  const leak = saved2.defects.find((f) => f.type === 'leak');
  assert.equal(leak.stat, 'closed');
  assert.deepEqual(leak.history.map((h) => h.stat), ['repair', 'closed']);
  assert.equal(leak.verified.by, 'Bureau');
  assert.ok(saved2.photos.some((p) => p.stage === 'after'));
  assert.equal(saved2.defects.filter((f) => f.deleted).length, 1);

  // Onglet Rapports : en-tete, logo, contenu, apercu page par page, impression, Excel detaille.
  await pc.click('#ppTabs [data-tab="reports"]');
  await pc.waitForSelector('#reports:not([hidden])');
  await pc.waitForFunction(() => document.querySelectorAll('#rpPages .rp-page').length >= 3);
  await pc.fill('#rh-title', 'Inspection du revêtement');
  await pc.fill('#rh-client', 'Client test');
  await pc.fill('#rh-doc', 'DOC-001');
  await pc.locator('#rh-doc').blur();
  await pc.setInputFiles('#rhLogoIn1', 'icon-192.png');
  await pc.waitForFunction(() => document.querySelector('#rpPages .rp-cover .rp-logos img') !== null);
  assert.match(await pc.textContent('#rpPages .rp-cover'), /Inspection du revêtement/);
  assert.match(await pc.textContent('#rpPages .rp-cover'), /DOC-001/);
  await pc.check('#rpContent input[value="stats"]');
  await pc.waitForFunction(() => document.querySelectorAll('#rpPages .rp-chart').length >= 6);
  assert.ok(await pc.locator('#rpPages .rp-photos img').count() >= 2, 'fiches photo');
  assert.ok(await pc.evaluate(() => [...document.querySelectorAll('#rpPages .rp-body')].every((b) => b.scrollHeight <= b.clientHeight + 1)), 'rien ne deborde des pages');
  assert.match(await pc.textContent('#rpInfo'), /pages/);
  await pc.screenshot({ path: join(out, 'p5-rapports.png') });
  await pc.click('#rpPrint');
  await pc.waitForFunction(() => document.querySelectorAll('#report .rp-page').length === document.querySelectorAll('#rpPages .rp-page').length);
  await pc.pdf({ path: join(out, 'prep-rapport-inspection.pdf'), preferCSSPageSize: true, printBackground: true });
  await pc.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await pc.selectOption('#rpKind', 'periodic');
  await pc.waitForFunction(() => /Synthèse de la période/.test(document.querySelector('#rpPages').textContent));
  assert.equal(await pc.inputValue('#rpPeriod'), 'week');
  await pc.selectOption('#rpKind', 'stats');
  await pc.waitForFunction(() => document.querySelectorAll('#rpPages .rp-chart').length >= 6 && !document.querySelector('#rpPages .rp-strip'));
  await pc.click('#rpPrint');
  await pc.waitForFunction(() => document.querySelectorAll('#report .rp-chart').length >= 6);
  await pc.pdf({ path: join(out, 'prep-rapport-stats.pdf'), preferCSSPageSize: true, printBackground: true });
  await pc.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await save(pc, '#rpExcel', 'prep-rapport-detaille.xlsx');
  const xlsx = await readFile(join(out, 'prep-rapport-detaille.xlsx'));
  assert.equal(xlsx.subarray(0, 2).toString(), 'PK', 'classeur Excel');
  for (const sheet of ['Synthèse', 'Défauts', 'Anneaux', 'Suivi des réparations']) assert.ok(xlsx.includes(Buffer.from(sheet)), 'feuille ' + sheet);
  await pc.reload();
  await pc.waitForSelector('#board:not([hidden])');
  await pc.click('#ppTabs [data-tab="reports"]');
  await pc.waitForFunction(() => document.querySelector('#rh-doc').value === 'DOC-001' && document.querySelector('#rpKind').value === 'stats');
  await pc.click('#ppTabs [data-tab="board"]');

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
