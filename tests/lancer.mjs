// Banc de tests d'Akteev — à lancer AVANT chaque publication :  node tests/lancer.mjs
// Ouvre akteev.html (copie locale, PASSERELLE vidée) dans Chromium avec un faux Baserow rempli de données fictives,
// parcourt tous les écrans et vérifie les règles métier. Rien n'est envoyé à Baserow, Microsoft ni GitHub.
// Options : --fichier=<chemin de akteev.html>  --captures (enregistre une capture par écran dans tests/resultats/)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // Playwright installé globalement ou dans le dossier
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fauxBaserow } from './faux-baserow.mjs';
import { SCHEMA, CAS } from './donnees.mjs';

const arg = (k, d) => (process.argv.find((a) => a.startsWith('--' + k + '=')) || '').split('=')[1] || d;
const ICI = new URL('.', import.meta.url).pathname;
const FICHIER = arg('fichier', ICI + '../akteev.html');
const EDITEUR = arg('editeur', ICI + '../index.html');
const CAPTURES = process.argv.includes('--captures');
const SORTIE = ICI + 'resultats/';
mkdirSync(SORTIE, { recursive: true });

const sansPasserelle = (s) => s.replace(/const PASSERELLE='[^']*';/, "const PASSERELLE='';");
const source = sansPasserelle(readFileSync(FICHIER, 'utf8'));
let editeur = ''; try { editeur = sansPasserelle(readFileSync(EDITEUR, 'utf8')); } catch (e) {}

const res = []; // {nom, ok, detail}
const verif = (nom, ok, detail = '') => { res.push({ nom, ok: !!ok, detail }); console.log((ok ? '  ✔ ' : '  ✘ ') + nom + (detail && !ok ? ' — ' + detail : '')); };

const fb = fauxBaserow();
const exterieur = []; // requêtes vers d'autres sites (Microsoft, CDN…)
const erreursJS = [];
const erreursConsole = [];

const nav = await chromium.launch();
const ctx = await nav.newContext({ viewport: { width: 1400, height: 900 }, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
await ctx.addInitScript(() => { try { localStorage.setItem('kte_baserow_jeton', 'TEST'); } catch (e) {} });
await ctx.route('**/*', async (route) => {
  const u = route.request().url();
  if (u.startsWith('https://site.test/editeur/akteev.html')) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: source });
  if (/^https:\/\/site\.test\/editeur\/(index\.html)?(\?|$)/.test(u)) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: editeur || '<p>éditeur absent</p>' });
  if (u.startsWith('https://api.baserow.io/')) return fb.gerer(route);
  if (u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
  exterieur.push({ methode: route.request().method(), url: u.slice(0, 200) });
  return route.abort();
});
const page = await ctx.newPage();
page.on('pageerror', (e) => erreursJS.push({ ecran: ecranCourant, msg: String(e.message || e).slice(0, 300) }));
page.on('console', (m) => { if (m.type() === 'error') erreursConsole.push({ ecran: ecranCourant, msg: m.text().slice(0, 300) }); });
page.on('dialog', (d) => d.dismiss()); // aucune confirmation n'est acceptée par le banc

let ecranCourant = 'démarrage';
const attendre = (ms) => page.waitForTimeout(ms);
async function aller(hash) {
  ecranCourant = hash;
  const avant = erreursJS.length;
  await page.evaluate((h) => { location.hash = h; }, hash);
  // attendre la fin du chargement (plus de « Chargement… » dans la zone principale)
  for (let k = 0; k < 60; k++) {
    await attendre(150);
    const enCours = await page.evaluate(() => !!document.querySelector('#main .charge') || /Chargement/.test(document.querySelector('#main')?.textContent?.slice(0, 80) || ''));
    if (!enCours) break;
  }
  await attendre(250);
  const main = await page.evaluate(() => document.querySelector('#main')?.innerText || '');
  if (CAPTURES) await page.screenshot({ path: SORTIE + hash.replace(/[#/?=&]+/g, '_').replace(/^_+/, '') + '.png' });
  return { main, nouvellesErreurs: erreursJS.slice(avant) };
}
const ecranOk = (nom, r, extra = true) => verif(nom, extra && !/Erreur de chargement/.test(r.main) && !r.nouvellesErreurs.length && r.main.trim().length > 0,
  r.nouvellesErreurs.map((e) => e.msg).join(' | ') || (r.main.match(/Erreur de chargement[^\n]*/) || [''])[0] || (r.main.trim() ? '' : 'écran vide'));

console.log('Akteev – banc de tests (' + FICHIER + ')');
await page.goto('https://site.test/editeur/akteev.html#/accueil');
await attendre(800);

// 1. Tableau de bord
console.log('\n1. Démarrage et tableau de bord');
let r = await aller('#/accueil');
ecranOk('Le tableau de bord s’affiche sans erreur', r);
verif('Le menu est construit', await page.evaluate(() => document.querySelectorAll('#side a.it').length > 5));
await attendre(2500); // annulation automatique des devis (2 écritures espacées de 1,5 s)
const ecritDevis = (id) => fb.journal.filter((j) => j.nomTable === 'Devis' && j.id === id);
const annule = fb.rows['1261170'].find((x) => x.id === CAS.devisEchuPetit);
verif('Devis envoyé depuis 40 j sous 10 000 € HT : passé automatiquement à « Annulé » avec une ligne au commentaire',
  annule.Statut?.value === 'Annulé' && /annulé automatiquement par Akteev/.test(annule['Commentaire interne'] || ''), JSON.stringify(ecritDevis(CAS.devisEchuPetit).map((j) => j.corps)));
verif('… et « Validé le » réécrit (le contrôle de version reste ✔)', ecritDevis(CAS.devisEchuPetit).some((j) => j.corps && j.corps['Validé le']));
verif('Devis de 10 000 € HT ou plus envoyé depuis 40 j : pas annulé (délai 8 semaines)', !ecritDevis(CAS.devisRecentGros).length);
verif('Devis réactivé il y a 10 j : pas annulé', !ecritDevis(CAS.devisReactive).length);
const autres = fb.journal.filter((j) => j.nomTable === 'Devis' && ![CAS.devisEchuPetit].includes(j.id));
verif('Aucun autre devis modifié au démarrage', !autres.length, autres.map((j) => '#' + j.id).join(', '));

// 2. Toutes les listes et toutes les fiches
console.log('\n2. Listes et fiches de chaque module');
const mods = await page.evaluate(() => Object.keys(MODS).filter((k) => peutVoir(k)).map((k) => ({ k, t: MODS[k].t, nom: MODS[k].nom })));
for (const m of mods) {
  if (!SCHEMA[m.t]) { verif(`${m.nom} : table présente dans le jeu de test`, false, 'table ' + m.t + ' absente de schema.json'); continue; }
  r = await aller('#/' + m.k);
  ecranOk(`${m.nom} : la liste s’affiche`, r);
  r = await aller(`#/${m.k}/1`);
  ecranOk(`${m.nom} : une fiche s’ouvre`, r);
}

// 3. Vues particulières
console.log('\n3. Vues particulières');
for (const [h, nom] of [['#/ddp', 'DDP en cours'], ['#/ncsynth', 'Synthèse des NC'], ['#/charges', 'Charges machines'], ['#/stats', 'Statistiques'],
  ['#/finance', 'Analyse financière'], ['#/compta', 'Comptabilité'], ['#/affecter/1', 'Affecter les lignes d’une CF']]) {
  r = await aller(h);
  ecranOk(nom, r);
}

// Facture fournisseur : lien vers le PDF dans la fiche (11/12/2026)
r = await aller('#/ffact/1');
const lienPdf = await page.evaluate(() => [...document.querySelectorAll('#main a')].find((a) => /Ouvrir le PDF/.test(a.textContent))?.getAttribute('href'));
verif('Fiche facture fournisseur : bouton « Ouvrir le PDF » vers le lien SharePoint', lienPdf === 'https://exemple.test/factures/F1.pdf', String(lienPdf));
const icone = await page.evaluate(() => !!document.querySelector('#main input[data-f="Chemin fichier"]')?.parentElement?.querySelector('a[href="https://exemple.test/factures/F1.pdf"]'));
verif('… et icône d’ouverture à côté du champ « Chemin fichier »', icone);
r = await aller('#/ffact/2');
verif('Facture sans PDF : bouton « Pas de PDF » grisé', await page.evaluate(() => [...document.querySelectorAll('#main button[disabled]')].some((b) => /Pas de PDF/.test(b.textContent))));

// Fiche affaire (14/12/2026) : client + expédition en tête, pièces avec lieux et totaux, onglets, documents à droite
r = await aller('#/commandes/' + CAS.affaire);
const fa = await page.evaluate(() => {
  const t = document.querySelector('#pzAff'), lig = t ? [...t.querySelectorAll('tbody tr:not(.frais)')] : [];
  const lieu = (rep) => lig.find((tr) => tr.querySelector('.rep')?.textContent.trim() === rep)?.querySelector('.lieu')?.textContent.trim();
  const tot = t ? [...t.querySelectorAll('tr.tot th')].map((th) => th.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
  const ordre = [...document.querySelectorAll('#main .fiche > div:first-child > *')].map((e) => e.id || e.className);
  return { n: lig.length, frais: t ? t.querySelectorAll('tr.frais').length : -1, l4: lieu('4'), l6: lieu('6'), l29: lieu('29'), tot,
    exp: document.querySelector('.affExp b')?.textContent || '', h1: document.querySelector('.affTete h1')?.textContent || '',
    docs: !!document.querySelector('.fiche.aff .cote #docsAff'), sticky: getComputedStyle(document.querySelector('.fiche.aff .cote')).position, ordre };
});
ecranOk('Fiche affaire : la page s’affiche sans erreur', r);
verif('Fiche affaire : client en titre', /^C\d+/.test(fa.h1), fa.h1);
const [ea, em, ej] = CAS.affaireExp.split('-');
verif('… date d’expédition = échéance de la tâche « Expédition »', fa.exp.includes(`${ej}/${em}/${ea}`), fa.exp);
verif('… 3 pièces listées, le transport à part', fa.n === 3 && fa.frais === 1, JSON.stringify(fa));
verif('… lieu d’après la synthèse (rep 29 → Tournage)', fa.l29 === 'Tournage', String(fa.l29));
verif('… lieu d’après une tâche (rep 4, Fraisage → Usinage)', fa.l4 === 'Usinage', String(fa.l4));
verif('… lieu d’après une commande fournisseur (rep 6 → Rogle)', fa.l6 === 'Rogle', String(fa.l6));
verif('… totaux en tête de colonne : 3 réf., 7 pièces, 270,00 € HT', fa.tot.join(' | ').replace(/\u202f|\u00a0/g, ' ') === '3réf. | 7pièces | 270,00 €HT commande', fa.tot.join(' | '));
verif('… pièces, puis onglets (tâches), puis champs repliés', JSON.stringify(fa.ordre) === JSON.stringify(['pzAff', 'liees', 'card affDet']), JSON.stringify(fa.ordre));
verif('… documents de l’affaire à droite, fixes au défilement', fa.docs && fa.sticky === 'sticky', fa.sticky);

// Fiche devis (14/12/2026) : même présentation que la fiche affaire
r = await aller('#/devis/' + CAS.devis);
const fd = await page.evaluate(() => {
  const t = document.querySelector('#pzAff'), lig = t ? [...t.querySelectorAll('tbody tr:not(.frais)')] : [];
  const sst = (rep) => [...(lig.find((tr) => tr.querySelector('.rep')?.textContent.trim() === rep)?.querySelectorAll('.lieu') || [])].map((x) => x.textContent.trim()).join(' + ');
  const tot = t ? [...t.querySelectorAll('tr.tot th')].map((th) => th.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
  const ordre = [...document.querySelectorAll('#main .fiche > div:first-child > *')].map((e) => e.id || e.className);
  return { n: lig.length, s1: sst('1'), s2: sst('2'), s3: sst('3'), tot, recu: document.querySelector('.affExp')?.innerText || '', h1: document.querySelector('.affTete h1')?.textContent || '',
    docs: !!document.querySelector('.fiche.aff .cote #docsAff'), onglet: document.querySelector('#liees .onglets button.on')?.textContent || '', ordre };
});
ecranOk('Fiche devis : la page s’affiche sans erreur', r);
verif('Fiche devis : client en titre', /^C\d+/.test(fd.h1), fd.h1);
const [da, dm, dj] = CAS.devisRecu.split('-');
verif('… encadré « Demande reçue » avec la date de réception et l’ancienneté', fd.recu.includes(`${dj}/${dm}/${da}`) && /il y a 6 jours/.test(fd.recu), fd.recu);
verif('… 3 pièces à chiffrer', fd.n === 3, JSON.stringify(fd));
verif('… SST retenu seul sur sa ligne (rep 1 → Rogle ✔)', fd.s1 === 'Rogle ✔', fd.s1);
verif('… ligne chiffrée : Rogle ✔ + Preciz en attente', fd.s2 === 'Rogle ✔ + Preciz ⏳', fd.s2);
verif('… ligne sans prix : seulement les consultations sans détail par ligne', fd.s3 === 'Preciz ⏳', fd.s3);
verif('… totaux en tête : 3 réf., 16 pièces, coût SST, montant du devis', fd.tot.join(' | ').replace(/\u202f|\u00a0/g, ' ') === '3réf. | 16pièces | 300,00 €coût SST · 1 sans coût | 600,00 €HT devis', fd.tot.join(' | '));
verif('… pièces, puis onglets (Consultations SST en premier), puis champs repliés', JSON.stringify(fd.ordre) === JSON.stringify(['pzAff', 'liees', 'card affDet']) && /Consultations SST/.test(fd.onglet), JSON.stringify(fd.ordre) + ' ' + fd.onglet);
verif('… documents du devis à droite', fd.docs);

// Fiche client (14/12/2026) : onglets Commandes et Devis (ligne de synthèse, totaux, tri, recherche, interlocuteurs)
r = await aller('#/clients/' + CAS.client);
const lit = () => page.evaluate(() => ({ onglet: document.querySelector('#liees .onglets button.on')?.textContent || '',
  n: [...document.querySelectorAll('#clAff tbody tr')].map((tr) => tr.querySelector('td.prim')?.childNodes[0]?.textContent.trim()),
  tot: [...document.querySelectorAll('#clAff thead tr:first-child th')].map((th) => th.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean),
  ref: [...document.querySelectorAll('#clAff tbody tr')].map((tr) => tr.children[1]?.textContent.replace(/\s+/g, ' ').trim()),
  inter: [...document.querySelectorAll('[data-clwho]')].length }));
let fc = await lit();
ecranOk('Fiche client : la page s’affiche sans erreur', r);
verif('Fiche client : onglet Commandes en premier, 3 commandes, la plus récente en tête', /^Commandes/.test(fc.onglet) && JSON.stringify(fc.n) === JSON.stringify(['D26T009', 'D26T008', 'D26T007']), JSON.stringify(fc));
verif('… totaux en tête : 3 commandes, 15 pièces, 4 000 € hors annulées', fc.tot.join(' | ').replace(/\u202f|\u00a0/g, ' ') === '3commande(s) | 15pièces | 4 000,00 €HT hors annulées | 0,00 €HT facturé0 % | 0,00 €HT encaissé0 %', fc.tot.join(' | '));
verif('… consultation et n° de commande client sur la ligne', fc.ref.some((x) => /REF-A/.test(x) && /Cde /.test(x)), JSON.stringify(fc.ref));
await page.click('#clAff th[data-cltri="mt"]'); await attendre(300);
fc = await lit();
verif('… tri par montant (clic sur le titre)', JSON.stringify(fc.n) === JSON.stringify(['D26T008', 'D26T007', 'D26T009']), JSON.stringify(fc.n));
await page.fill('#clQ', 'bruno'); await attendre(400);
fc = await lit();
verif('… recherche texte (interlocuteur)', JSON.stringify(fc.n) === JSON.stringify(['D26T008']), JSON.stringify(fc.n));
await page.fill('#clQ', ''); await attendre(300);
await page.click('#liees .onglets button:nth-child(2)'); await attendre(600);
fc = await lit();
verif('… onglet Devis : 3 devis, 7 pièces et 1 600 € hors refusés', /^Devis/.test(fc.onglet) && fc.n.length === 3 && fc.tot.join(' | ').replace(/\u202f|\u00a0/g, ' ') === '3devis | 7pièces | 1 600,00 €HT hors annulés / refusés', JSON.stringify(fc));
await page.click('.cote [data-clwho="Alice Dupont"]'); await attendre(500);
fc = await lit();
verif('… clic sur un interlocuteur : filtre la liste', JSON.stringify(fc.n) === JSON.stringify(['D26T007']), JSON.stringify(fc.n));
await page.click('.cote [data-clwho="Alice Dupont"]'); await attendre(300);

// 4. Règles métier d'affichage
console.log('\n4. Règles métier');
const tbl = async () => page.evaluate(() => [...document.querySelectorAll('#main table tbody tr')].map((tr) => tr.innerText).join('\n'));
async function horsListe(k, champStatut, statutsCaches, champNum, libelle) {
  await aller('#/' + k);
  const t = MODS_T[k], L = fb.rows[t].filter((x) => statutsCaches.includes(x[champStatut]?.value));
  const txt = await tbl();
  const vus = L.filter((x) => new RegExp('\\b' + String(x[champNum]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(txt));
  verif(libelle, L.length > 0 && vus.length === 0, L.length ? 'visibles : ' + vus.map((x) => x[champNum]).join(', ') : 'aucune ligne de test avec ces statuts');
}
const MODS_T = Object.fromEntries(mods.map((m) => [m.k, m.t]));
await horsListe('devis', 'Statut', ['Accepté', 'Refusé', 'Annulé'], 'N° devis', 'Devis Accepté / Refusé / Annulé absents de la liste des devis');
await horsListe('taches', 'Statut', ['Fait', 'Annulée'], 'Libellé', 'Tâches Fait / Annulée absentes de la liste des tâches');
await horsListe('commandes', 'Statut', ['Livrée', 'Soldée', 'Annulée'], 'N° affaire', 'Commandes Livrée / Soldée / Annulée absentes de la liste');
await horsListe('nc', 'Statut', ['Annulée'], 'N° NC', 'NC annulées (supprimées) absentes de la liste');

// Changement de statut d'une tâche depuis la liste → PATCH avec l'id d'option + « Fait le »
await aller('#/taches');
const nAvant = fb.journal.length;
const choix = await page.evaluate(() => {
  const s = document.querySelector('#main select[data-st][data-k="taches"]'); if (!s) return null;
  const o = [...s.options].find((x) => x.textContent === 'Fait'); if (!o) return null;
  s.value = o.value; s.dispatchEvent(new Event('change')); return { id: +s.dataset.st, opt: +o.value };
});
await attendre(800);
const patch = fb.journal.slice(nAvant).find((j) => j.methode === 'PATCH' && j.nomTable === 'Tâches commande');
verif('Passer une tâche à « Fait » depuis la liste écrit le statut par son id d’option', choix && patch && patch.corps?.Statut === choix.opt, JSON.stringify(patch?.corps || choix));
verif('… et remplit « Fait le »', patch && patch.corps && patch.corps['Fait le'], JSON.stringify(patch?.corps));
verif('… et la tâche sort de la liste', choix && !(await tbl()).includes(fb.rows[MODS_T.taches].find((x) => x.id === choix.id)?.['Libellé'] + '\n'));

// Ancien état enregistré incomplet (bug du 20/10/2026)
await page.evaluate(() => localStorage.setItem('akteev_etat', JSON.stringify({ taches: { tri: 'Échéance' }, devis: {} })));
await page.reload(); await attendre(800);
r = await aller('#/taches'); ecranOk('Un état enregistré incomplet (ancienne version) ne casse pas la liste des tâches', r);
r = await aller('#/devis'); ecranOk('… ni celle des devis', r);
verif('Ton des mails : tutoiement noté dans la fiche Contacts (« Bonjour Damien, »)', await page.evaluate(() => { const old = S.rows[T_CONTACTS]; S.rows[T_CONTACTS] = [{ id: 9001, Nom: 'Damien Test', 'E-mail': 'damien@client.test', Notes: 'Tutoiement (« Bonjour Damien, »)' }, { id: 9002, Nom: 'Paula Test', 'E-mail': 'paula@client.test', Notes: '« Bonjour Paula, » + vouvoiement' }]; const a = tonClient(null, { name: 'Damien TEST', address: 'damien@client.test' }), b = tonClient(null, { name: 'Paula Test', address: 'paula@client.test' }), c = tonClient({ Notes: 'Tutoiement avec tout le monde' }, { name: 'Jean Dupont', address: 'jean@autre.test' }); S.rows[T_CONTACTS] = old; return a.tu && a.salut === 'Bonjour Damien,' && !b.tu && b.salut === 'Bonjour Paula,' && c.tu && c.salut === 'Bonjour Jean,'; }));
verif('Transfert interne : on répond au client d’origine sans citer le message du collègue', await page.evaluate(() => { const h = '<div>Merci de rédiger le devis, 18€ unitaire.</div><div>Arnaud</div><hr><div id="divRplyFwdMsg"><b>De :</b> Damien TEST &lt;damien@client.test&gt;<br><b>Objet :</b> Demande</div><p>Bonjour, merci de chiffrer.</p>'; const o = demandeOrigine(h); return o && o.address === 'damien@client.test' && o.name === 'Damien TEST' && !/18€|Arnaud/.test(o.html) && /merci de chiffrer/.test(o.html) && demandeOrigine('<p>De : Arnaud &lt;tournage@kte-fr.com&gt;</p>') === null; }));
verif('Ton des mails : Emilie Demmerle (Magna) appelée par son prénom et vouvoyée', await page.evaluate(() => { const t = tonClient(null, { name: 'Demmerle, Emilie', address: 'emilie.demmerle@magna.com' }); return t.salut === 'Bonjour Emilie,' && !t.tu; }));
verif('« Éditer la commande » n’ouvre plus le PDF une fois enregistré dans SharePoint (règle du 14/12/2026)', await page.evaluate(() => { const f = String(cfEditer); return !/window\.open\(/.test(f) && /if\(!lien\)\{[^}]*a\.click\(\)/.test(f); }));

// Factures à éditer : affaire à plusieurs commandes client (16/12/2026, cas D261076 : cde 151532 facturée, cde 151633 à facturer)
r = await aller('#/compta');
const fm = await page.evaluate(() => {
  const TC = MODS.commandes.t, liv = (S.rows[TC][0].Statut && S.sch?.[TC]) ? null : null;
  const optLiv = { id: 8342152, value: 'Livrée', color: 'green' };
  const base = { Client: [], ARC: [], BL: [], Devis: [], Statut: optLiv };
  const c1 = { ...base, id: 9901, 'N° affaire': 'D269900', 'Date réception': '2026-10-30', 'Montant HT (€)': '365', 'N° Cde Client': 'A1' };
  const c2 = { ...base, id: 9902, 'N° affaire': 'D269900', 'Date réception': '2026-11-03', 'Montant HT (€)': '3975', 'N° Cde Client': 'A2' };
  const c3 = { ...base, id: 9903, 'N° affaire': 'D269901', 'Date réception': '2026-11-03', 'Montant HT (€)': '500', 'N° Cde Client': 'B1' };
  const sauve = { c: S.rows[TC], s: S.rows[T_STATS], lbl: S.rows[T_LBL], larc: S.rows[T_LARC] };
  S.rows[TC] = [...(S.rows[TC] || []), c1, c2, c3];
  S.rows[T_LBL] = S.rows[T_LBL] || []; S.rows[T_LARC] = S.rows[T_LARC] || [];
  const fact = { statut: 'Créée', numero: 'F2026-T1', cree_le: '2026-11-27T16:00:00Z', mail_le: '2026-11-27T16:00:09Z', brouillon: { aff: 'D269900', cmdId: 9901, date: '2026-11-27' }, total: { ht: 365, ttc: 438 }, total_axonaut: { ht: 365, ttc: 438 } };
  S.rows[T_STATS] = [...(S.rows[T_STATS] || []).filter((x) => !/^\d{4}-\d{2}$/.test(txt(x.Mois))),
    { id: 9990, Mois: '2026-11', Factures: JSON.stringify([['F2026-T1', '2026-11-27', 1, 'Client T', 'D269900', '', 365, 438, 438, '2027-01-15', ''], ['F2026-T2', '2026-11-28', 1, 'Client T', 'D269901', '', 500, 600, 600, '2027-01-15', '']]), Commandes: '[]' },
    { id: 9991, Mois: 'FACT-D269900', Factures: JSON.stringify(fact) }];
  CMD_FACT_SRC = null;
  const L = feListe(), o = {
    k1: feCle(c1), k2: feCle(c2), k3: feCle(c3),
    fa1: feFaCmd(c1, 365), fa2: feFaCmd(c2, 365),
    f1: cmdFacturee(c1), f2: cmdFacturee(c2), f3: cmdFacturee(c3),
    liste: L.filter((x) => /^D2699/.test(x.k)).map((x) => x.k + ':' + x.reste),
  };
  // après la facture de la 2e commande (créée aujourd'hui, mail fait) : plus rien à éditer, la 1re facture n'est pas écrasée
  S.rows[T_STATS].push({ id: 9992, Mois: 'FACT-D269900-2', Factures: JSON.stringify({ ...fact, numero: 'F2026-T3', cree_le: new Date().toISOString(), mail_le: new Date().toISOString(), brouillon: { aff: 'D269900-2', cmdId: 9902 }, total: { ht: 3975 }, total_axonaut: { ht: 3975 } }) });
  CMD_FACT_SRC = null;
  o.apres = feListe().filter((x) => /^D2699/.test(x.k)).map((x) => x.k); o.k2b = feCle(c2); o.fa2b = feFaCmd(c2, 365 + 3975);
  o.prov = finDonnees().factAff['D269900'];
  S.rows[TC] = sauve.c; S.rows[T_STATS] = sauve.s; S.rows[T_LBL] = sauve.lbl; S.rows[T_LARC] = sauve.larc; CMD_FACT_SRC = null;
  return o;
});
verif('Factures à éditer, affaire à 2 commandes : clés distinctes (D269900 / D269900-2), commande seule = n° d’affaire', fm.k1 === 'D269900' && fm.k2 === 'D269900-2' && fm.k3 === 'D269901', JSON.stringify(fm));
verif('… facturé par commande : 365 € sur la 1re, 0 € sur la 2e', fm.fa1 === 365 && fm.fa2 === 0, JSON.stringify(fm));
verif('… la 2e commande livrée est listée (3 975 € à facturer), la 1re non', JSON.stringify(fm.liste) === JSON.stringify(['D269900-2:3975']), JSON.stringify(fm.liste));
verif('… liste des commandes : seule la 1re est « facturée »', fm.f1 === true && fm.f2 === false && fm.f3 === true, JSON.stringify(fm));
verif('… après la facture de la 2e : plus listée, sa clé reste D269900-2, facturé 3 975 €', fm.apres.length === 0 && fm.k2b === 'D269900-2' && fm.fa2b === 3975, JSON.stringify(fm));
verif('… facture créée dans Akteev comptée tout de suite sur l’affaire (CA immédiat)', fm.prov === 365 + 3975, String(fm.prov));

// Factures à éditer : somme des factures cochées (23/12/2026)
const som = await page.evaluate(async () => {
  const oL = feListe, oC = feCharger, oV = { ...FEV }, oO = CPV.o;
  const x = (k, reste, statut) => ({ k, c: { id: 1, Client: [{ id: 1, value: 'Client T' }] }, bls: [], mt: reste, fa: 0, reste, livr: '2026-12-01', q: statut ? { statut, numero: 'F-T' } : undefined });
  feListe = () => [x('T1', 1000.5), x('T2', 250.25), ...Array.from({ length: 30 }, (_, i) => x('R' + i, 10)), x('T3', 9999, 'Créée')];
  feCharger = async () => {}; CPV.o = 'fe'; FEV.mode = ''; FEV.sel = ['T3'];
  await dessinerFactEdit();
  const z = () => { const e = document.getElementById('feSom'); return e.hidden ? '' : e.textContent.replace(/\s/g, ' '); };
  const clic = (k) => document.querySelector(`.feC[value="${k}"]`).click();
  const o = { vide: z() }; clic('T1'); o.un = z(); clic('T2'); o.deux = z();
  const r = document.getElementById('feSom').getBoundingClientRect(); o.visible = r.top >= 0 && r.bottom <= innerHeight;
  window.__fin = () => { feListe = oL; feCharger = oC; Object.assign(FEV, oV); CPV.o = oO; };
  return o;
});
if (CAPTURES) await page.screenshot({ path: SORTIE + 'factures-somme.png' });
Object.assign(som, await page.evaluate(() => {
  const z = () => { const e = document.getElementById('feSom'); return e.hidden ? '' : e.textContent.replace(/\s/g, ' '); };
  document.getElementById('feTout').click(); const tout = z(); document.getElementById('feTout').click(); const rien = z(); window.__fin(); return { tout, rien };
}));
verif('Factures à éditer : somme HT des factures cochées, visible sans défiler, cachée si rien n’est coché, sans les factures déjà créées', som.vide === '' && som.un === '1 facture cochée1 000,50 € HT' && som.deux === '2 factures cochées1 250,75 € HT' && som.visible && som.tout === '32 factures cochées1 550,75 € HT' && som.rien === '', JSON.stringify(som));

// Facture : frais de transport du devis repris (jamais sur le BL) et corrections proposées dans le bandeau rouge (23/12/2026, cas D265130)
const tr = await page.evaluate(() => {
  const TC = MODS.commandes.t, sv = { c: S.rows[TC], d: S.rows[1261171], bl: S.rows[T_LBL], a: S.rows[T_LARC], v: { ...FEV } };
  const lien = (id) => [{ id, value: 'x' }];
  const c = { id: 9950, 'N° affaire': 'D269950', Client: lien(1), ARC: [], Devis: lien(9950), BL: lien(9950), 'Montant HT (€)': '4300' };
  S.rows[TC] = [...(sv.c || []), c]; S.rows[T_LARC] = [];
  S.rows[1261171] = [{ id: 1, Devis: lien(9950), Ordre: '1', Rep: '1', Description: 'Reprise T', 'Quantité': '30', 'Prix unitaire HT': '90' }, { id: 2, Devis: lien(9950), Ordre: '2', Description: 'Transport retour', 'Quantité': '1', 'Prix unitaire HT': '1600' }];
  S.rows[T_LBL] = [{ id: 1, BL: lien(9950), Ordre: '1', Rep: '1', Description: 'Reprise T (BL)', 'Quantité livrée': '30' }];
  const x = (fa) => ({ k: 'D269950', c, bls: [{ id: 9950, 'N° BL': 'BL-T' }], mt: 4300, fa, reste: 4300 - fa });
  const b = feBrouillon(x(0)), o = { ht: feTot(b).ht, noms: b.lignes.map((l) => l.nom), deja: feBrouillon(x(1600)).lignes.length };
  FEV.mode = 'edit'; FEV.i = 0; FEV.sel = ['D269950']; FEV.brouillons = { D269950: b };
  dessinerFactEditeur(); o.prop0 = document.querySelectorAll('.fePr').length;
  document.getElementById('feEcOk').checked = true; document.querySelectorAll('.feSup')[1].click();
  o.apresSup = feTot(b).ht; o.valide = !!b.ecartValide; o.prop1 = [...document.querySelectorAll('.fePr')].map((e) => e.textContent.replace(/\s/g, ' '));
  window.__finTr = () => { document.querySelector('.fePr[data-a=aj]').click(); o.remis = feTot(b).ht;
    const pu = document.querySelector('.feI[data-k=pu][data-i="0"]'); pu.value = '80'; pu.onchange(); o.prop2 = [...document.querySelectorAll('.fePr')].map((e) => e.dataset.a); document.querySelector('.fePr[data-a=pu]').click(); o.pu = b.lignes[0].pu;
    b.lignes[1].nom = 'Autre'; b.mt = 4400; dessinerFactEditeur(); document.querySelector('.fePr[data-a=lib]').click(); o.lib = b.lignes[2].pu; o.focus = document.activeElement?.dataset?.i;
    S.rows[TC] = sv.c; S.rows[1261171] = sv.d; S.rows[T_LBL] = sv.bl; S.rows[T_LARC] = sv.a; Object.assign(FEV, sv.v); return o; };
  return o;
});
if (CAPTURES) await page.screenshot({ path: SORTIE + 'factures-transport.png' });
Object.assign(tr, await page.evaluate(() => window.__finTr()));
verif('Facture : transport du devis repris d’office (4 300 €), pas repris si déjà facturé', tr.ht === 4300 && tr.noms.join() === 'Reprise T (BL),Transport retour' && tr.deja === 1 && tr.prop0 === 0, JSON.stringify(tr));
verif('… bandeau rouge : ajouter la ligne manquante, remettre le prix du devis, ligne libre du montant manquant ; validation à refaire si les écarts changent', tr.apresSup === 2700 && !tr.valide && tr.prop1.length === 1 && /Transport retour.*1 600,00 €/.test(tr.prop1[0]) && tr.remis === 4300 && tr.prop2.join().includes('pu') && tr.pu === 90 && tr.lib === 100 && tr.focus === '2', JSON.stringify(tr));

// Nomenclature douanière + poids + facture sans TVA pour un client étranger qui les exige (23/12/2026)
const dn = await page.evaluate(() => {
  const cli = { id: 9970, Entreprise: 'Client UE', Pays: 'Belgium', 'N° TVA': 'BE0000000000', Notes: 'BL et factures : poids total de la marchandise + nomenclature douanière 1234567890.', 'ID Axonaut': '1' };
  const sv = [S.rows[1261171], S.rows[T_LARC], S.rows[T_LBL], { ...FEV }]; S.rows[1261171] = []; S.rows[T_LARC] = []; S.rows[T_LBL] = [];
  const x = (cl, kg) => ({ k: 'D269970', c: { id: 9970, ARC: [], Devis: [], 'N° Cde Client': 'C1' }, cli: cl, bls: kg.map((p, i) => ({ id: 9970 + i, 'N° BL': 'BL-' + i, 'Poids (kg)': p })), mt: 100, fa: 0, reste: 100 });
  const a = feBrouillon(x(cli, ['140.0', '2.5'])), v = feBrouillon(x(cli, [null])), f = feBrouillon(x({ id: 2, Pays: 'France', Notes: '' }, ['5'])), t = feTot(a);
  const o = { m: a.mentions, tva: a.tva, ttc: t.ttc, ok: feBloc(a), vide: feBloc(v), tva20: feBloc({ ...a, tva: 20 }), sans: feBloc({ ...a, mentions: 'Votre commande' }), f: f.mentions, ftva: f.tva, fb: feBloc(f), pl: fePayload(a) };
  FEV.mode = 'edit'; FEV.i = 0; FEV.sel = ['D269970']; FEV.brouillons = { D269970: v }; dessinerFactEditeur(); o.alerte = /Poids total absent/.test(document.getElementById('main').textContent);
  const z = document.getElementById('feMent'); z.value = z.value.replace('……', '12'); z.onchange(); o.corrige = feBloc(v).length === 0 && !/Poids total absent/.test(document.getElementById('main').textContent);
  [S.rows[1261171], S.rows[T_LARC], S.rows[T_LBL]] = sv; Object.assign(FEV, sv[3]); return o;
});
verif('Facture client étranger : poids total des BL, nomenclature douanière, exonération, 0 % de TVA', /Poids total : 142,5 kg\nNomenclature douanière : 1234567890\nExonération de TVA .* BE0000000000$/.test(dn.m) && dn.tva === 0 && dn.ttc === 100 && !dn.ok.length && dn.pl.products[0].tax_rate === 0 && dn.pl.mandatory_mentions.includes('1234567890'), JSON.stringify(dn));
verif('… création refusée sans poids, sans nomenclature ou avec TVA ; alerte levée après correction', dn.vide.length === 1 && dn.tva20.length === 1 && dn.sans.length === 2 && dn.alerte && dn.corrige, JSON.stringify(dn));
verif('… client français inchangé (20 %, ni poids ni nomenclature)', dn.f === 'Votre commande N° C1\nNotre BL N° BL-0' && dn.ftva === 20 && !dn.fb.length, JSON.stringify(dn));
verif('… même lecture de la nomenclature dans l’éditeur (BL)', !editeur || (editeur.match(/const codeDouane=.*/) || [])[0] === (source.match(/const codeDouane=.*/) || [1])[0]);

// Transport / frais : facturés, jamais livrés → hors BL, et n'empêchent pas d'entrer dans « Factures à éditer » (règle du 23/12/2026)
const sb = await page.evaluate(() => {
  const D = (d) => ({ Description: d }), lien = (id) => [{ id, value: 'x' }], sv = [S.rows[1261171], S.rows[T_LARC], S.rows[T_LBL]];
  const garde = aLivrer(['Pièce', 'Transport retour', 'Frais de port', 'Remise 5 %', 'Porte-poinçon', 'Port-outil', 'Remise en état du moule'].map(D)).map((l) => l.Description).join();
  S.rows[T_LARC] = []; S.rows[1261171] = [{ id: 1, Devis: lien(9960), Rep: '1', Description: 'Pièce', 'Quantité': '30' }, { id: 2, Devis: lien(9960), Description: 'Transport', 'Quantité': '1' }];
  const liv = (q) => { S.rows[T_LBL] = [{ id: 1, BL: lien(9960), Rep: '1', Description: 'Pièce', 'Quantité livrée': String(q) }]; return feLivreeTotale({ ARC: [], Devis: lien(9960) }, [{ id: 9960 }]); };
  const r = { garde, tout: liv(30), partiel: liv(20), seul: aLivrer([D('Transport')]).length };
  [S.rows[1261171], S.rows[T_LARC], S.rows[T_LBL]] = sv; return r;
});
verif('Transport / frais : pas repris sur un BL (« Porte-… », « Port-… », « Remise en état » gardés)', sb.garde === 'Pièce,Porte-poinçon,Port-outil,Remise en état du moule' && sb.seul === 1, JSON.stringify(sb));
verif('… affaire avec transport : 100 % livrée dès que les pièces le sont, pas avant', sb.tout === true && sb.partiel === false, JSON.stringify(sb));
verif('… même règle dans l’éditeur', !editeur || (editeur.includes('ls=aLivrer(') && editeur.match(/const SANS_BL=.*/)[0] === source.match(/const SANS_BL=.*/)[0]));

// Fiche client : colonnes Facturé / Encaissé (17/12/2026)
const fs1 = await page.evaluate(() => {
  const a = factSomme([{ ht: 100, ttc: 120, reste: 60 }, { ht: 50, ttc: 60, reste: 0 }, { ht: 20, ttc: 24, reste: 24 }]);
  return a;
});
verif('Encaissé HT = HT × (TTC − reste) / TTC, facturé = somme HT', fs1.ht === 170 && fs1.enc === 100, JSON.stringify(fs1));
r = await aller('#/clients/2');
await attendre(1200);
const fcf = await page.evaluate(() => { const t = document.querySelector('#clAff'); if (!t) return null;
  const th = [...t.querySelectorAll('thead tr:last-child th')].map((x) => x.textContent.replace(/[▲▼]/g, '').trim());
  const i = th.indexOf('Montant HT');
  return { th, ordre: th.slice(i, i + 3), pct: [...t.querySelectorAll('tbody td.n div')].map((d) => d.textContent).filter((x) => /%$/.test(x)).length };
});
ecranOk('Fiche client : l’onglet Commandes s’affiche avec les nouvelles colonnes', r);
verif('… colonnes « Facturé » puis « Encaissé » juste après le montant', fcf && JSON.stringify(fcf.ordre) === JSON.stringify(['Montant HT', 'Facturé', 'Encaissé']), JSON.stringify(fcf));
verif('… un % sous chaque montant facturé / encaissé', fcf && fcf.pct > 0, JSON.stringify(fcf));

// Largeur des colonnes à la souris, mémorisée (17/12/2026)
r = await aller('#/devis');
await attendre(300);
const rz0 = await page.evaluate(() => { const tb = document.querySelector('#main table'); const tr = colwTete(tb); const th = tr.cells[1];
  const b = th.querySelector('.colRz').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: th.getBoundingClientRect().width, n: document.querySelectorAll('#main thead .colRz').length, etat: localStorage.getItem('akteev_etat') }; });
await page.mouse.move(rz0.x, rz0.y); await page.mouse.down(); await page.mouse.move(rz0.x + 40, rz0.y, { steps: 4 }); await page.mouse.move(rz0.x + 90, rz0.y, { steps: 4 }); await page.mouse.up();
await attendre(200);
const rz1 = await page.evaluate(() => { const tb = document.querySelector('#main table'); return { w: colwTete(tb).cells[1].getBoundingClientRect().width, mem: localStorage.getItem('akteev_largeurs') || '', etat: localStorage.getItem('akteev_etat') }; });
verif('Largeur des colonnes : une poignée sur chaque titre', rz0.n > 3, String(rz0.n));
verif('… glisser le bord élargit la colonne en direct (+90 px)', Math.abs(rz1.w - rz0.w - 90) <= 3, `${rz0.w} → ${rz1.w}`);
verif('… la largeur est mémorisée', /#\/devis\|main/.test(rz1.mem), rz1.mem.slice(0, 200));
verif('… relâcher la souris ne trie pas la colonne', rz1.etat === rz0.etat, `${rz0.etat} / ${rz1.etat}`);
r = await aller('#/accueil'); r = await aller('#/devis'); await attendre(300);
const rz2 = await page.evaluate(() => colwTete(document.querySelector('#main table')).cells[1].getBoundingClientRect().width);
verif('… largeur retrouvée en revenant sur la page', Math.abs(rz2 - rz1.w) <= 3, `${rz1.w} / ${rz2}`);
await page.reload(); await attendre(800); r = await aller('#/devis'); await attendre(300);
const rz3 = await page.evaluate(() => colwTete(document.querySelector('#main table')).cells[1].getBoundingClientRect().width);
verif('… et après rechargement de la page', Math.abs(rz3 - rz1.w) <= 3, `${rz1.w} / ${rz3}`);
await page.evaluate(() => { const h = colwTete(document.querySelector('#main table')).cells[1].querySelector('.colRz'); h.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
const rz4 = await page.evaluate(() => ({ fix: document.querySelector('#main table').classList.contains('colFix'), mem: localStorage.getItem('akteev_largeurs') }));
verif('… double-clic sur le bord : largeurs d’origine', !rz4.fix && !/#\/devis\|main/.test(rz4.mem || ''), JSON.stringify(rz4));
r = await aller('#/commandes/' + CAS.affaire);
await attendre(300);
const rz5 = await page.evaluate(() => { const tb = document.querySelector('#pzAff'); return tb ? colwCleTable(tb) : ''; });
verif('… clé par type de page (n° de fiche remplacé)', /^#\/commandes\/:id\|main\|pzAff$/.test(rz5), rz5);

// Ventes › Factures KTE (17/12/2026) : liste des factures clients, totaux au-dessus des colonnes, tri, filtres, retard en rouge
r = await aller('#/fkte');
ecranOk('Ventes › Factures KTE s’affiche', r);
const fk = await page.evaluate(() => {
  const TC = MODS.commandes.t, sauve = { c: S.rows[TC], s: S.rows[T_STATS], v: FKV };
  S.rows[TC] = [...(S.rows[TC] || []), { id: 9950, 'N° affaire': 'D269950', Objet: 'Brides inox test', Client: [], Statut: null }];
  S.rows[T_STATS] = [...(S.rows[T_STATS] || []).filter((x) => !/^\d{4}-\d{2}$/.test(txt(x.Mois))),
    { id: 9995, Mois: '2026-11', Factures: JSON.stringify([
      ['F2026-T10', '2026-11-02', 1, 'Client Alpha', 'D269950', 'D269950', 1000, 1200, 0, '2026-12-02', '2026-11-30', '', 1],
      ['F2026-T11', '2026-11-03', 2, 'Client Beta', 'D269951', 'D269951', 250.5, 300.6, 300.6, '2020-01-15', '', '', 2],
      ['F2026-T9', '2026-11-04', 2, 'Client Beta', '', '', 99.5, 119.4, 119.4, '2099-01-15', '', '', 3, 'https://axonaut.com/public/invoice/pdf/t9']]), Commandes: '[]' },
    { id: 9996, Mois: 'FACT-PDF', Factures: JSON.stringify({ 'F2026-T10': 'https://axonaut.com/public/invoice/pdf/t10', 'F2026-T11': 'https://ailleurs.test/x.pdf' }) }];
  const lire = () => { const t = document.querySelector('#fkT');
    return { tot: [...t.querySelectorAll('tr.fkTot th')].map((x) => x.textContent.trim()), nums: [...t.querySelectorAll('tbody tr td.prim')].map((x) => x.textContent.trim()),
      rouges: t.querySelectorAll('tbody td.fkR, tbody span.fkR').length, desc: t.querySelector('tbody')?.textContent.includes('Brides inox test'),
      pdf: [...t.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td:last-child a.fkPdf')?.getAttribute('href') || (tr.querySelector('td:last-child .fkPdf.off') ? 'off' : '?')) }; };
  const o = {};
  FKV = { ...FKV0 }; dessinerFkte(); o.tout = lire();
  document.querySelector('#fkT th[data-c="ht"]').click(); o.triHT = lire().nums;
  document.querySelector('#fkT th[data-c="ht"]').click(); o.triHT2 = lire().nums;
  FKV = { ...FKV0, st: 'attente' }; dessinerFkte(); o.attente = lire().nums;
  FKV = { ...FKV0, st: 'retard' }; dessinerFkte(); o.retard = lire();
  FKV = { ...FKV0, cli: 'alpha' }; dessinerFkte(); o.cli = lire().nums;
  FKV = { ...FKV0, num: 't9' }; dessinerFkte(); o.num = lire().nums;
  FKV = { ...FKV0 }; dessinerFkte();
  S.rows[TC] = sauve.c; S.rows[T_STATS] = sauve.s; FKV = sauve.v;
  return o;
});
verif('… nombre de factures et somme HT au-dessus des colonnes', fk.tout.tot[0] === '3 factures' && /1\s?350,00/.test(fk.tout.tot[3]), JSON.stringify(fk.tout.tot));
verif('… tri par n° décroissant par défaut (numérique), puis par montant au clic', JSON.stringify(fk.tout.nums) === '["F2026-T11","F2026-T10","F2026-T9"]' && fk.triHT[0] === 'F2026-T10' && fk.triHT2[0] === 'F2026-T9', JSON.stringify(fk));
verif('… échéance dépassée non réglée en rouge (échéance + paiement), descriptif = objet de la commande', fk.tout.rouges === 2 && fk.tout.desc, JSON.stringify(fk.tout));
verif('… filtres règlement : en attente (2), échéance dépassée (1)', fk.attente.length === 2 && JSON.stringify(fk.retard.nums) === '["F2026-T11"]' && fk.retard.tot[0] === '1 facture', JSON.stringify(fk));
verif('… icône PDF en bout de ligne : lien Axonaut (JSON mensuel ou ligne FACT-PDF), grisée sinon', JSON.stringify(fk.tout.pdf) === '["off","https://axonaut.com/public/invoice/pdf/t10","https://axonaut.com/public/invoice/pdf/t9"]', JSON.stringify(fk.tout.pdf));
verif('… filtres client et n° de facture', JSON.stringify(fk.cli) === '["F2026-T10"]' && JSON.stringify(fk.num) === '["F2026-T9"]', JSON.stringify(fk));

// Fiche de mise en conformité (24/12/2026) : ouverte d'office à la création d'une NC, date d'expédition obligatoire
{
  const nouvelleNC = async (decision) => {
    await aller('#/nc/nouveau');
    await page.evaluate(async (dec) => {
      const op = (n, re) => sch(MODS.nc.t).par[n].select_options.find((x) => re.test(x.value));
      Object.assign(SALE.draft, { Affaire: [{ id: 3, value: 'D26T003' }], Origine: op('Origine', /Interne/), Secteur: op('Secteur', /Tournage/), 'Repère / pièce': 'Rep. 6', 'Quantité': '2',
        Description: 'Défaut fictif', "Plan d'action": 'Action curative : Reprise fictive.\n\nAction corrective : À définir.' });
      if (dec) SALE.draft['Décision'] = op('Décision', dec === 'acc' ? /Accept/ : /Corriger/);
      await enregistrer();
    }, decision);
    await attendre(900);
    return page.evaluate(() => ({ ouverte: document.getElementById('modal').style.display === 'flex' && !!document.getElementById('ncExp'), bouton: !!document.getElementById('bNcFiche'),
      v: ['ncMet', 'ncDes', 'ncQte', 'ncDef', 'ncTrav', 'ncExp'].map((i) => document.getElementById(i)?.value) }));
  };
  const n1 = await nouvelleNC('cor');
  verif('Nouvelle NC → fiche de mise en conformité ouverte d’office, préremplie', n1.ouverte && JSON.stringify(n1.v) === '["Tournage","Matrice fictive rep. 6","2","Défaut fictif","Reprise fictive.",""]', JSON.stringify(n1));
  const av = fb.journal.length;
  await page.click('#ncOk'); await attendre(300);
  const msg = await page.evaluate(() => document.getElementById('toast').innerText);
  verif('… sans date d’expédition : fiche refusée, rien d’écrit', /Date d’expédition/.test(msg) && fb.journal.length === av, msg);
  await page.click('#ncNon');
  const n2 = await nouvelleNC('acc');
  verif('… NC acceptée par le client : pas d’ouverture, bouton présent sur la NC', !n2.ouverte && n2.bouton, JSON.stringify(n2));
  verif('… référence reconnue en entier (T-123-1 ≠ T-123-10)', await page.evaluate(() => ncfContient('T-123-1_plan.pdf', 'T-123-1') && !ncfContient('T-123-10.pdf', 'T-123-1') && !ncfContient('T-123-1.pdf', 'T-123')));
}

// 5. Contrôles globaux sur tout le parcours
// Numérotation des BL (règle du 17/12/2026) : 1er BL complet sans suffixe, 1er partiel -01, suivants -02…
{
  const r = await page.evaluate(() => [
    numBL('D269001', [], true), numBL('D269001', [], false),
    numBL('D269001', ['BL-D269001'], true), numBL('D269001', ['BL-D269001-01'], false),
    numBL('D269001', ['BL-D269001-01', 'BL-D269001-02', 'BL-D2690011'], true),
    blDe('BL-D269001', 'D269001'), blDe('BL-D2690011', 'D269001')]);
  verif('BL : 1er complet = BL-<affaire>, 1er partiel = -01', r[0] === 'BL-D269001' && r[1] === 'BL-D269001-01', r.join(' '));
  verif('BL : après BL-<affaire> ou -01 → -02, puis -03 ; autre affaire ignorée', r[2] === 'BL-D269001-02' && r[3] === 'BL-D269001-02' && r[4] === 'BL-D269001-03' && r[5] && !r[6], r.join(' '));
}
console.log('\n5. Contrôles sur tout le parcours');
const suppr = fb.journal.filter((j) => /DELETE/.test(j.methode));
verif('Aucune suppression de ligne Baserow', !suppr.length, suppr.map((j) => j.nomTable + ' #' + j.id).join(', '));
const probs = fb.journal.filter((j) => j.probs?.length);
verif('Toutes les écritures visent des champs et options qui existent', !probs.length, probs.map((j) => `${j.methode} ${j.nomTable}: ${j.probs.join('; ')}`).join(' | '));
const mails = exterieur.filter((x) => /graph\.microsoft\.com/.test(x.url) && /\/send|sendMail/.test(x.url));
verif('Aucun mail envoyé sans clic', !mails.length, mails.map((x) => x.url).join(', '));
verif('Aucune erreur JavaScript non rattrapée', !erreursJS.length, erreursJS.map((e) => e.ecran + ' : ' + e.msg).join(' | '));

await nav.close();

// Rapport
const ko = res.filter((x) => !x.ok);
const ecritures = fb.journal.map((j) => `${j.methode} ${j.nomTable || j.url} ${j.id ? '#' + j.id : ''} ${JSON.stringify(j.corps).slice(0, 200)}`);
const rapport = [`Akteev – banc de tests du ${new Date().toLocaleString('fr-FR')}`, `${res.length - ko.length}/${res.length} contrôles réussis`, '',
  ...res.map((x) => (x.ok ? '✔ ' : '✘ ') + x.nom + (x.ok ? '' : ' — ' + x.detail)), '',
  `Écritures envoyées au faux Baserow (${ecritures.length}) :`, ...ecritures, '',
  `Requêtes vers l'extérieur bloquées (${exterieur.length}) :`, ...[...new Set(exterieur.map((x) => x.methode + ' ' + x.url.split('?')[0]))], '',
  `Erreurs de la console (${erreursConsole.length}, pour information) :`, ...erreursConsole.map((e) => e.ecran + ' : ' + e.msg)].join('\n');
writeFileSync(SORTIE + 'rapport.txt', rapport);
console.log(`\n${res.length - ko.length}/${res.length} contrôles réussis — rapport : tests/resultats/rapport.txt`);
process.exit(ko.length ? 1 : 0);
