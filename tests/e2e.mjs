// App Terrain, parcours complet dans Edge, profil vierge : import de projets, RFR, annotation, fusion, exports, hors-ligne.
// L'app Preparation (prep/) a son propre parcours : tests/e2e-prep.mjs.
// Lancer : PLAYWRIGHT_CORE=<chemin de playwright-core> node tests/e2e.mjs <sortie> <fichier projet> <fichier RFR>
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

const require = createRequire(process.env.PLAYWRIGHT_CORE + '/');
const { chromium } = require('playwright-core');
const [out, projectFile, rfr] = process.argv.slice(2);
const PORT = '5181';
const URL_APP = `http://localhost:${PORT}/`;

const server = spawn(process.execPath, ['serve.mjs'], { env: { ...process.env, PORT }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 950 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (d) => d.accept());
const statText = () => page.textContent('#stats');
const rowCount = (n, p = page) => p.waitForFunction((c) => document.querySelectorAll('#rows tr[data-id]').length === c, n);

try {
  // Un second projet, fabrique ici a partir du premier : autre identifiant, autre nom, 1000 anneaux.
  const base = JSON.parse(await readFile(projectFile, 'utf8'));
  const second = { ...base, id: 'chantier-test', name: 'Chantier test', tunnels: [{ ...base.tunnels[0], id: 'T1', name: 'Tunnel 1', total: 1000 }] };
  delete second.axis;
  delete second.tunnels[0].axisStart;
  await writeFile(join(out, 'projet-2.ringproject.json'), JSON.stringify(second));

  // Premier lancement : l'ecran Projet s'ouvre. Les projets se preparent dans l'app Preparation.
  await page.goto(URL_APP);
  await page.waitForSelector('#projDlg[open]');
  assert.match(await page.textContent('#projDlg'), /Préparation/);
  assert.equal(await page.locator('#pCancel').isVisible(), false, 'rien a annuler sans projet');
  assert.equal(await page.locator('#pDelete').isVisible(), false);
  assert.equal(await page.locator('#pCreate, #bProject, #wiz').count(), 0, 'pas de creation de projet dans l app terrain');
  await page.setInputFiles('#pImport', join(out, 'projet-2.ringproject.json'));
  await page.waitForFunction(() => !document.querySelector('#projDlg').open);
  await page.waitForFunction(() => document.querySelector('#stats b')?.textContent.includes('/ 1000'));
  assert.match(await statText(), /0 \/ 1000/);

  // Deuxieme projet par fichier.
  await page.click('#bNewProject');
  assert.ok(await page.locator('#pDelete').isVisible(), 'un projet ouvert peut etre retire');
  await page.setInputFiles('#pImport', projectFile);
  await page.waitForFunction(() => !document.querySelector('#projDlg').open);
  await page.waitForFunction(() => document.querySelector('#stats b').textContent.includes('/') && !document.querySelector('#stats b').textContent.includes('1000'));
  assert.equal(await page.locator('#project option').count(), 2);

  await page.setInputFiles('#rfr', rfr);
  await page.waitForFunction(() => !document.querySelector('#stats b').textContent.startsWith('0 /'));
  await page.screenshot({ path: join(out, '1-import.png') });

  const box = await page.locator('#map').boundingBox();
  await page.click('[data-tool="crack"]');
  await page.mouse.move(box.x + 500, box.y + 120);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + 500 + i * 22, box.y + 120 + i * 13);
  await page.mouse.up();
  await rowCount(1);
  await page.selectOption('#dG', '3');
  await page.fill('#dN', 'Essai <script>');
  await page.locator('#dN').blur();
  await page.click('[data-tool="leak"]');
  await page.mouse.click(box.x + 650, box.y + 300);
  await rowCount(2);

  // Export des donnees, puis suppression : la fusion ne doit pas faire revenir le defaut.
  const [dl1] = await Promise.all([page.waitForEvent('download'), page.click('#bBackup')]);
  await dl1.saveAs(join(out, 'data-avant.json'));
  await page.click('#rows tr:nth-child(2) [data-act="delete"]');
  await rowCount(1);
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#bBackup')]);
  await dl2.saveAs(join(out, 'data-apres.json'));
  await page.setInputFiles('#restore', join(out, 'data-avant.json'));
  await page.waitForTimeout(300);
  await rowCount(1);

  // Fusion sur un autre appareil : le projet et les donnees arrivent avec le fichier.
  const other = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const p2 = await other.newPage();
  await p2.goto(URL_APP);
  await p2.waitForSelector('#projDlg[open]');
  await p2.setInputFiles('#pImport', projectFile);
  await p2.waitForFunction(() => !document.querySelector('#projDlg').open);
  await p2.setInputFiles('#restore', join(out, 'data-avant.json'));
  await rowCount(2, p2);
  await p2.setInputFiles('#restore', join(out, 'data-apres.json'));
  await rowCount(1, p2);

  // Le bureau modifie le projet et envoie un paquet (fabrique ici) : l'appareil recoit le projet a jour.
  const pkt = JSON.parse(await readFile(join(out, 'data-apres.json'), 'utf8'));
  pkt.kind = 'to-field';
  pkt.photos = [];
  pkt.project = { ...pkt.project, updatedAt: new Date().toISOString() };
  pkt.project.tunnels = pkt.project.tunnels.map((t, i) => (i ? t : { ...t, name: t.name + ' (modifié)' }));
  await writeFile(join(out, 'paquet-terrain.json'), JSON.stringify(pkt));
  await p2.setInputFiles('#restore', join(out, 'paquet-terrain.json'));
  await p2.waitForFunction(() => document.querySelector('#toast').textContent.includes('Projet mis à jour'));
  assert.match(await p2.textContent('#tunnels'), /\(modifié\)/);
  await rowCount(1, p2);
  // Un appareil neuf demarre directement avec ce paquet : il contient le projet.
  await other.close();
  const neuf = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const fresh = await neuf.newPage();
  await fresh.goto(URL_APP);
  await fresh.waitForSelector('#projDlg[open]');
  await fresh.setInputFiles('#pImport', join(out, 'paquet-terrain.json'));
  await fresh.waitForFunction(() => !document.querySelector('#projDlg').open);
  await rowCount(1, fresh);
  assert.match(await fresh.textContent('#tunnels'), /\(modifié\)/);
  await neuf.close();

  // Langue, unites et rechargement.
  await page.selectOption('#lang', 'en');
  await page.selectOption('#unit', 'm');
  await page.waitForFunction(() => document.querySelector('#stats').textContent.includes('rings built'));
  await page.selectOption('#lang', 'fr');
  await page.selectOption('#unit', 'ft');
  await page.reload();
  await rowCount(1);
  assert.ok((await page.textContent('#rows')).includes('Essai <script>'));

  const [xl] = await Promise.all([page.waitForEvent('download'), page.click('#bExcel')]);
  await xl.saveAs(join(out, 'export.xlsx'));
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('#bPrint');
  await page.waitForFunction(() => document.querySelectorAll('#report img').length > 0);
  await page.pdf({ path: join(out, 'rapport.pdf'), landscape: true, printBackground: true });

  // Changement de projet : chaque projet garde ses donnees.
  await page.selectOption('#project', { index: 0 });
  await page.waitForFunction(() => document.querySelector('#title').textContent === 'Chantier test');
  await rowCount(0);
  await page.selectOption('#project', { index: 1 });
  await rowCount(1);
  await page.waitForTimeout(200);

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await ctx.setOffline(true);
  await page.reload();
  await rowCount(1);
  await ctx.setOffline(false);

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 });
  const p = await phone.newPage();
  await p.goto(URL_APP);
  await p.waitForSelector('#projDlg[open]');
  assert.ok(await p.locator('#projDlg [data-i18n="p.pcOnly"]').isVisible());
  await p.setInputFiles('#pImport', projectFile);
  await p.waitForFunction(() => !document.querySelector('#projDlg').open);
  await p.waitForTimeout(200);
  const noOverflow = async () => {
    const wide = await p.evaluate(() => [...document.querySelectorAll('#app *')]
      .filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5 && e.offsetParent && !e.closest('.scroller,.tablewrap,.tools'))
      .slice(0, 6).map((e) => `${e.tagName}#${e.id}.${e.className} ${Math.round(e.getBoundingClientRect().right)}`));
    if (wide.length) console.log('depasse :', wide);
    return p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  };

  // Telephone : ecrans separes, l'import se fait sur Donnees et la carte se place au front.
  assert.ok(await p.locator('#rfr').isVisible());
  assert.equal(await p.locator('#map').isVisible(), false);
  await p.setInputFiles('#rfr', rfr);
  await p.waitForFunction(() => document.querySelector('#toast').textContent.length > 0);
  assert.ok(await noOverflow(), 'debordement ecran donnees');
  await p.screenshot({ path: join(out, '4-tel-donnees.png') });

  await p.click('#tabs [data-screen="ring"]');
  await p.waitForTimeout(200);
  assert.ok(await p.locator('#map').isVisible());
  assert.ok(await p.evaluate(() => document.getElementById('scroller').scrollLeft > 0), 'carte placee au front');
  assert.ok(await p.evaluate(() => document.getElementById('map').width > 0));
  assert.equal(await p.locator('#rfr').isVisible(), false);
  const b = await p.locator('#map').boundingBox();
  await p.tap('[data-tool="leak"]');
  await p.touchscreen.tap(b.x + 150, b.y + 200);
  await rowCount(1, p);
  await p.waitForTimeout(500);
  assert.ok(await p.locator('#dG').isVisible(), 'fiche visible apres un releve');
  assert.ok(await noOverflow(), 'debordement ecran anneaux');
  await p.screenshot({ path: join(out, '4-tel-anneaux.png') });

  // Envoi au PC : la premiere fois la photo part, la suivante seulement ce qui est nouveau.
  await p.setInputFiles('#dPhoto', 'icon-192.png');
  await p.waitForFunction(() => document.querySelectorAll('#dThumbs img').length === 1);
  const sendOffice = async (photos) => {
    await p.click('#tabs [data-screen="data"]');
    assert.equal(await p.textContent('#bSend'), 'Envoyer au bureau');
    await p.click('#bSend');
    await p.waitForSelector('#sendDlg[open]');
    assert.match(await p.textContent('#sendInfo'), new RegExp(`${photos} photo`));
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#sendSave')]);
    await d.saveAs(join(out, `paquet-pc-${photos}.json`));
    await p.waitForSelector('#sendDlg', { state: 'hidden' });
  };
  await sendOffice(1);
  await p.screenshot({ path: join(out, '4-tel-donnees-envoi.png') });
  await sendOffice(0);
  await p.click('#tabs [data-screen="ring"]');

  const kept = await p.evaluate(() => document.getElementById('scroller').scrollLeft);
  await p.click('#tabs [data-screen="def"]');
  await p.waitForTimeout(200);
  assert.ok(await p.locator('#rows [data-act="edit"]').isVisible());
  assert.equal(await p.locator('#map').isVisible(), false);
  assert.ok(await noOverflow(), 'debordement ecran defauts');
  await p.screenshot({ path: join(out, '4-tel-defauts.png') });
  await p.click('#rows [data-act="edit"]');
  await p.waitForTimeout(500);
  assert.ok(await p.locator('#dG').isVisible(), 'modifier ouvre la fiche');
  await p.click('#tabs [data-screen="def"]');
  await p.click('#tabs [data-screen="ring"]');
  await p.waitForTimeout(150);
  assert.ok(Math.abs(await p.evaluate(() => document.getElementById('scroller').scrollLeft) - kept) < 400, 'position conservee');
  await p.click('#tabs [data-screen="tun"]');
  await p.waitForSelector('#tunBox:not([hidden])');
  await p.waitForTimeout(700);
  assert.ok(await noOverflow(), 'debordement tunnel 3D');
  await p.screenshot({ path: join(out, '7-tunnel-tel.png') });
  await p.click('#tabs [data-screen="ring"]');
  await p.fill('#goN', '150');
  await p.click('#goForm button');
  await p.click('#d3d');
  await p.waitForSelector('#v3d:not([hidden])');
  await p.waitForTimeout(600);
  assert.ok(await p.evaluate(() => [...document.querySelectorAll('#v3d .v3d-main, #v3d #detail, #v3d .v3d-bar')].every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5)), 'debordement vue 3D');
  assert.equal(await p.locator('#d3d').count(), 0);
  await p.screenshot({ path: join(out, '6-3d-tel.png') });
  await p.click('#v3dClose');

  // Beaucoup de tunnels (ex. 4 TBM, 14 sections) : une liste groupee par TBM a la place des boutons.
  const many = { ...second, id: 'gros-chantier', name: 'Gros chantier', tunnels: Array.from({ length: 6 }, (_, i) => ({ ...second.tunnels[0], id: 'S' + (i + 1), name: 'Section ' + (i + 1), tbm: i < 3 ? 'TBM A' : 'TBM B' })) };
  await writeFile(join(out, 'projet-6-sections.ringproject.json'), JSON.stringify(many));
  const c6 = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const p6 = await c6.newPage();
  p6.on('pageerror', (e) => errors.push(e.message));
  await p6.goto(URL_APP);
  await p6.waitForSelector('#projDlg[open]');
  await p6.setInputFiles('#pImport', join(out, 'projet-6-sections.ringproject.json'));
  await p6.waitForSelector('#tunSel');
  assert.equal(await p6.locator('#tunSel optgroup').count(), 2);
  assert.equal(await p6.inputValue('#tunSel'), 'S1');
  await p6.selectOption('#tunSel', 'S5');
  await p6.reload();
  await p6.waitForSelector('#tunSel');
  assert.equal(await p6.inputValue('#tunSel'), 'S5', 'section gardee');
  assert.ok(await p6.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'liste sans debordement');
  await c6.close();

  const tablet = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true });
  const pt = await tablet.newPage();
  await pt.goto(URL_APP);
  await pt.waitForSelector('#projDlg[open]');
  await pt.setInputFiles('#pImport', projectFile);
  await pt.waitForFunction(() => !document.querySelector('#projDlg').open);
  await pt.waitForTimeout(200);
  assert.ok(await pt.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'pas de debordement tablette');
  await pt.screenshot({ path: join(out, '5-tablette.png') });

  // Tunnel 3D : tous les anneaux, navigation, et ouverture d'un anneau au toucher.
  const c5 = await browser.newContext({ viewport: { width: 1360, height: 950 } });
  const u = await c5.newPage();
  u.on('pageerror', (e) => errors.push(e.message));
  await u.goto(URL_APP);
  await u.waitForSelector('#projDlg[open]');
  await u.setInputFiles('#pImport', projectFile);
  await u.waitForFunction(() => !document.querySelector('#projDlg').open);
  await u.setInputFiles('#rfr', rfr);
  await u.waitForFunction(() => !document.querySelector('#stats b').textContent.startsWith('0 /'));
  await u.click('#tun3dOpen');
  await u.waitForSelector('#tunBox:not([hidden])');
  await u.locator('#cTun').scrollIntoViewIfNeeded();
  await u.waitForTimeout(700);
  await u.screenshot({ path: join(out, '7-tunnel.png') });
  const inked = () => u.evaluate(() => {
    const c = document.getElementById('tunOver');
    return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.filter((v, i) => i % 4 === 3 && v > 100).length;
  });
  const hasAxis = await u.locator('#tunNoAxis').isHidden();
  if (hasAxis) {
    assert.ok(await inked() > 300, 'trace visible sur le tunnel construit');
    await u.click('#tunnels [data-t="S"]');
    await u.waitForFunction(() => document.querySelector('#stats b').textContent.startsWith('0 /'));
    await u.waitForTimeout(500);
    assert.ok(await inked() > 300, 'trace visible sans anneau pose');
    await u.screenshot({ path: join(out, '7-trace-sud.png') });
    await u.click('#tunnels [data-t="N"]');
    await u.waitForFunction(() => !document.querySelector('#stats b').textContent.startsWith('0 /'));
    await u.waitForTimeout(400);
  }
  assert.equal(await u.inputValue('#tunRing'), await u.getAttribute('#tunRing', 'max'));
  await u.evaluate(() => { const s = document.getElementById('tunRing'); s.value = 50; s.dispatchEvent(new Event('input')); });
  await u.waitForTimeout(200);
  assert.match(await u.textContent('#tunLabel'), /Anneau 50/);
  await u.locator('#cTun').scrollIntoViewIfNeeded();
  await u.waitForTimeout(250);
  assert.ok(Number(await u.getAttribute('#tunOver', 'data-tags')) >= 3, 'numeros d anneaux affiches');
  await u.screenshot({ path: join(out, '7-numeros.png') });
  await u.locator('#cTun').scrollIntoViewIfNeeded();
  await u.waitForTimeout(200);
  const bt = await u.locator('#cTun').boundingBox();
  await u.mouse.click(bt.x + bt.width / 2, bt.y + bt.height / 2);
  await u.waitForSelector('#v3d:not([hidden])');
  const opened = Number((await u.textContent('#v3dTitle')).replace(/\D/g, ''));
  assert.ok(opened >= 30 && opened <= 70, 'anneau ouvert pres de la cible : ' + opened);
  await u.waitForSelector('#detail .kv');
  assert.match(await u.textContent('#detail h2'), /·/, 'segment touche selectionne a l ouverture');
  await u.click('#v3dClose');
  await u.waitForFunction(() => document.querySelector('#v3d').hidden);
  await u.locator('#cTun').scrollIntoViewIfNeeded();
  await u.click('[data-tunview="all"]');
  await u.waitForTimeout(400);
  await u.screenshot({ path: join(out, '7-trace-ensemble.png') });
  await u.click('[data-tunview="top"]');
  await u.waitForTimeout(400);
  await u.screenshot({ path: join(out, '7-trace-dessus.png') });
  await c5.close();

  // Vue 3D, zone tracee sur le segment, photos, rapport et echange entre appareils.
  const c3 = await browser.newContext({ viewport: { width: 1360, height: 950 }, acceptDownloads: true });
  const q = await c3.newPage();
  q.on('pageerror', (e) => errors.push(e.message));
  q.on('dialog', (d) => d.accept());
  await q.goto(URL_APP);
  await q.waitForSelector('#projDlg[open]');
  await q.setInputFiles('#pImport', projectFile);
  await q.waitForFunction(() => !document.querySelector('#projDlg').open);
  await q.setInputFiles('#rfr', rfr);
  await q.waitForFunction(() => !document.querySelector('#stats b').textContent.startsWith('0 /'));
  await q.fill('#goN', '100');
  await q.click('#goForm button');
  await q.waitForFunction(() => document.querySelector('#detail').textContent.includes('Anneau 100'));
  await q.click('#d3d');
  await q.waitForSelector('#v3d:not([hidden])');
  await q.waitForTimeout(600);
  await q.screenshot({ path: join(out, '6-3d.png') });
  await q.click('[data-m3d="inside"]');
  await q.waitForTimeout(300);
  const b3 = await q.locator('#c3d').boundingBox();
  const [cx, cy] = [b3.x + b3.width / 2, b3.y + b3.height / 2];
  await q.click('#v3d [data-tool="zone"]');
  await q.mouse.move(cx - 60, cy - 40);
  await q.mouse.down();
  for (const [x, y] of [[50, -45], [70, 40], [-50, 50], [-60, -30]]) await q.mouse.move(cx + x, cy + y, { steps: 5 });
  await q.mouse.up();
  await rowCount(1, q);
  assert.match(await q.textContent('#rows'), /Zone/);
  const cells = await q.locator('#rows tr').first().locator('td').allTextContents();
  assert.equal(cells[0], '100', 'zone sur l anneau vise');
  assert.match(cells[4], /^(11h|12h|1h)$/, 'zone a la crown, ou regarde la camera');
  await q.setInputFiles('#dPhoto', ['icon-192.png', 'icon-512.png']);
  await q.waitForFunction(() => document.querySelectorAll('#dThumbs img').length === 2);
  await q.waitForTimeout(400);
  await q.screenshot({ path: join(out, '6-3d-zone.png') });
  await q.click('#dThumbs img');
  await q.waitForSelector('#photoDlg[open]');
  await q.click('#photoDlg');

  // Camera : le gabarit suit le gyroscope, et l'image figee est jointe au defaut.
  await c3.grantPermissions(['camera']);
  await q.click('[data-m3d="ar"]');
  await q.waitForFunction(() => document.querySelector('#arVideo').videoWidth > 0);
  const tilt = (alpha) => q.evaluate((a) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: a, beta: 90, gamma: 0 })), alpha);
  await tilt(0);
  await q.click('#v3d [data-tool="leak"]');
  await q.mouse.click(cx, cy);
  await rowCount(2, q);
  const posOf = async (i) => (await q.locator('#rows tr').nth(i).locator('td').allTextContents()).slice(4, 5)[0];
  const first = await q.locator('#rows tr').evaluateAll((r) => r.map((x) => x.cells[4].textContent));
  await tilt(70);
  await q.waitForTimeout(100);
  await q.click('#v3d [data-tool="leak"]');
  await q.mouse.click(cx, cy);
  await rowCount(3, q);
  const after = await q.locator('#rows tr').evaluateAll((r) => r.map((x) => x.cells[4].textContent));
  assert.ok(after.some((p) => !first.includes(p)), 'le gabarit suit le gyroscope : ' + after);
  await q.click('#arFreeze');
  await tilt(0);
  await q.click('#v3d [data-tool="spall"]');
  await q.mouse.click(cx, cy);
  await rowCount(4, q);
  await q.waitForFunction(() => document.querySelectorAll('#dThumbs img').length === 1);
  await q.waitForTimeout(400);
  await q.screenshot({ path: join(out, '6-camera.png') });

  // Calage par points : un rond blanc du gabarit glisse sur la photo, le gabarit suit.
  const ringAt = (avoid) => q.evaluate((av) => {
    const c = document.getElementById('arPins');
    const k = c.width / c.clientWidth;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const b = c.getBoundingClientRect();
    for (let y = 60; y < c.height - 60; y += 3) for (let x = 60; x < c.width - 60; x += 3) {
      const i = (y * c.width + x) * 4;
      if (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250 && d[i + 3] > 250) {
        const p = [b.left + x / k, b.top + y / k];
        if (av.every((a) => Math.hypot(a[0] - p[0], a[1] - p[1]) > 120)) return p;
      }
    }
    return null;
  }, avoid);
  const pinned = [];
  for (const [dx, dy] of [[25, 15], [-20, 25]]) {
    const at = await ringAt(pinned);
    assert.ok(at, 'rond du gabarit visible');
    await q.mouse.move(at[0], at[1]);
    await q.mouse.down();
    await q.mouse.move(at[0] + dx, at[1] + dy, { steps: 6 });
    await q.screenshot({ path: join(out, `6-calage-${pinned.length + 1}.png`) }); // loupe pendant le glisser
    await q.mouse.up();
    await q.waitForTimeout(150); // loupe effacee
    pinned.push([at[0] + dx, at[1] + dy]);
  }
  assert.match(await q.textContent('#v3dHelp'), /^2 croisement\(s\) calé\(s\), écart moyen \d+ px/, 'deux points cales');
  assert.equal(await q.locator('#arReset').isDisabled(), false);
  await q.click('#v3d [data-tool="other"]');
  await q.mouse.click(cx, cy);
  await rowCount(5, q);
  assert.equal((await q.locator('#rows tr[data-id]:has-text("Autre") td').allTextContents())[0], '100', 'defaut place sur le gabarit cale');
  await q.click('#dDel');
  await rowCount(4, q);
  await q.click('#arReset');
  assert.equal(await q.locator('#arReset').isDisabled(), true);
  assert.doesNotMatch(await q.textContent('#v3dHelp'), /croisement\(s\) calé/);

  await q.click('[data-m3d="model"]');
  await q.waitForTimeout(300);
  await q.screenshot({ path: join(out, '6-modele.png') });
  assert.equal(await q.evaluate(() => document.querySelector('#arVideo').srcObject), null, 'camera coupee');

  // Selection d'un segment : exterieur du modele, puis interieur, et second toucher pour deselectionner.
  await q.click('#v3d [data-tool="view"]');
  await q.mouse.click(b3.x + 925, b3.y + 425);
  await q.waitForFunction(() => document.querySelector('#detail h2').textContent.includes('·'));
  await q.waitForTimeout(300);
  await q.screenshot({ path: join(out, '6-segment-modele.png') });
  await q.click('[data-m3d="inside"]');
  await q.waitForTimeout(300);
  await q.mouse.click(cx + 300, cy + 100);
  await q.waitForTimeout(300);
  await q.screenshot({ path: join(out, '6-segment-interieur.png') });
  assert.match(await q.textContent('#detail h2'), /Anneau 100 ·/, 'segment selectionne a l interieur');
  await q.mouse.click(cx + 300, cy + 100);
  await q.waitForFunction(() => !document.querySelector('#detail h2').textContent.includes('·'));
  await q.click('[data-m3d="model"]');
  await q.waitForTimeout(300);
  await q.screenshot({ path: join(out, '6-numero-9h.png') });
  // Orbite de l'autre cote pour lire le numero peint a 3 h.
  await q.mouse.move(cx, cy);
  await q.mouse.down();
  await q.mouse.move(cx + 150, cy, { steps: 5 });
  await q.mouse.up();
  await q.waitForTimeout(300);
  await q.screenshot({ path: join(out, '6-numero-3h.png') });

  await q.click('#v3dNext');
  await q.waitForFunction(() => document.querySelector('#v3dTitle').textContent.includes('101'));
  await q.click('#v3dClose');
  await q.waitForFunction(() => document.querySelector('#v3d').hidden);
  assert.ok(await q.locator('.side #detail').count());
  await q.waitForTimeout(300);
  await q.screenshot({ path: join(out, '8-carte-coupe.png') }); // zone de la crown visible en haut et en bas
  await q.click('#rows tr[data-id]:has-text("Infiltration") [data-act="delete"]');
  await rowCount(3, q);
  await q.click('#rows tr[data-id]:has-text("Infiltration") [data-act="delete"]');
  await rowCount(2, q);
  await q.click('#rows tr[data-id]:has-text("Épaufrure") [data-act="delete"]');
  await rowCount(1, q);
  await q.evaluate(() => { window.print = () => {}; });
  await q.click('#bPrint');
  await q.waitForFunction(() => document.querySelectorAll('#report .r-photos img').length === 2);
  await q.pdf({ path: join(out, 'rapport-photos.pdf'), landscape: true, printBackground: true });
  await q.emulateMedia({ media: 'print' });
  await q.screenshot({ path: join(out, '6-rapport.png'), fullPage: true });
  await q.emulateMedia({ media: 'screen' });
  const [dl3] = await Promise.all([q.waitForEvent('download'), q.click('#bBackup')]);
  await dl3.saveAs(join(out, 'data-photos.json'));
  const c4 = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const r = await c4.newPage();
  await r.goto(URL_APP);
  await r.waitForSelector('#projDlg[open]');
  await r.setInputFiles('#pImport', projectFile);
  await r.waitForFunction(() => !document.querySelector('#projDlg').open);
  await r.setInputFiles('#restore', join(out, 'data-photos.json'));
  await rowCount(1, r);
  await r.click('#rows [data-act="edit"]');
  await r.waitForFunction(() => document.querySelectorAll('#dThumbs img').length === 2);

  assert.deepEqual(errors, []);
  console.log('E2E OK');
} finally {
  await browser.close();
  server.kill();
}
