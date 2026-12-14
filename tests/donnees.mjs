// Jeu de données FICTIF pour les tests d'Akteev (aucun vrai client, fournisseur ni montant).
// Généré à partir de schema.json (structure des tables Baserow, sans données) ; toujours le même résultat.
import { readFileSync } from 'node:fs';

export const SCHEMA = JSON.parse(readFileSync(new URL('./schema.json', import.meta.url), 'utf8'));
export const N = 14; // lignes par table

const auj = new Date();
const jour = (d) => { const x = new Date(auj); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
const heure = (d) => { const x = new Date(auj); x.setDate(x.getDate() + d); return x.toISOString(); };
const pad = (n) => String(n).padStart(3, '0');

// Valeur principale (titre) de la ligne i d'une table
function primaire(t, i) {
  const nom = SCHEMA[t].nom;
  if (nom === 'Devis' || nom === 'Commandes') return 'D26T' + pad(i);
  if (nom === 'ARC') return 'ARC-D26T' + pad(i);
  if (nom === 'BL') return 'BL-D26T' + pad(i);
  if (nom === 'Clients') return 'C' + pad(i);
  if (nom === 'Commandes fournisseurs') return 'CF-D26T' + pad(i) + '-01';
  if (nom === 'Non-conformités') return 'NC26-' + pad(i);
  if (nom === 'Fournisseurs') return ['Fournisseur France', 'Fournisseur Chine', 'Atelier Test', 'Traiteur Test'][i % 4] + ' ' + i;
  if (nom === 'Référents') return ['Alice Test', 'Bruno Test', 'Chloé Test', 'David Test'][i % 4] + (i > 3 ? ' ' + i : '');
  if (nom === 'Stats Axonaut') return jour(-30 * i).slice(0, 7);
  return nom + ' fictif ' + i;
}

function valeur(t, f, i, prims) {
  const n = f.name;
  switch (f.type) {
    case 'text':
      if (/^N° affaire|^N° devis|^Devis cité/.test(n)) return 'D26T' + pad(i);
      if (/Dossier SharePoint|Mail source|Message-ID|Lien Outlook|^PDF$/.test(n)) return '';
      if (/Pays/.test(n)) return i % 4 === 1 ? 'Chine' : 'France';
      if (/Incoterm/i.test(n)) return i % 3 ? 'EXW' : 'DAP';
      return n + ' ' + i;
    case 'long_text': return i % 3 ? `${n} : texte fictif ${i}\nDeuxième ligne.` : '';
    case 'number': case 'rollup': case 'count':
      return String(Math.round(((i * 137) % 997 + 3) * (f.number_decimal_places ? 1.25 : 1) * 100) / 100);
    case 'date': case 'last_modified': case 'created_on':
      return (f.date_include_time || f.type !== 'date') ? heure((i % 7) * 9 - 30) : jour((i % 7) * 9 - 30);
    case 'boolean': return i % 2 === 0;
    case 'url': return i % 2 ? 'https://exemple.test/doc/' + i : '';
    case 'email': return 'contact' + i + '@exemple.test';
    case 'phone_number': return '01 00 00 00 ' + String(i).padStart(2, '0');
    case 'single_select': {
      const o = f.select_options || []; if (!o.length) return null;
      const x = o[i % o.length]; return { id: x.id, value: x.value, color: x.color };
    }
    case 'multiple_select': { const o = f.select_options || []; return o.length ? [o[i % o.length]] : []; }
    case 'link_row': {
      const c = f.link_row_table_id; if (!prims[c]) return [];
      const j = (i % N) + 1; return [{ id: j, value: prims[c][j - 1] }];
    }
    case 'file': return [];
    case 'formula':
      if (f.formula_type === 'number') return String((i * 53) % 900 + 10);
      if (f.formula_type === 'boolean') return i % 2 === 0;
      if (f.formula_type === 'date') return jour(-i);
      if (f.formula_type === 'button') return null;
      if (n === 'Contrôle version') return i % 5 === 0 ? '⚠ Modifié depuis la validation' : '✔ À jour';
      if (n === 'Code') return primaire(t, i - 1 + 1);
      if (/N° /.test(n)) return 'D26T' + pad(i);
      return '';
    default: return null;
  }
}

export function genererDonnees() {
  const prims = {};
  for (const t in SCHEMA) prims[t] = Array.from({ length: N }, (_, k) => primaire(t, k + 1));
  const rows = {};
  for (const t in SCHEMA) {
    rows[t] = [];
    for (let i = 1; i <= N; i++) {
      const r = { id: i, order: String(i) };
      for (const f of SCHEMA[t].champs) r[f.name] = f.primary ? prims[t][i - 1] : valeur(t, f, i, prims);
      rows[t].push(r);
    }
  }
  scenarios(rows);
  return rows;
}

const opt = (t, champ, val) => { const o = SCHEMA[t].champs.find((f) => f.name === champ).select_options.find((x) => x.value === val); return { id: o.id, value: o.value, color: o.color }; };
const frDate = (d) => { const [a, m, j] = jour(d).split('-'); return `${j}/${m}/${a}`; };

// Cas précis pour les règles métier (les numéros de ligne sont cités dans lancer.mjs)
export const CAS = { devisEchuPetit: 12, devisRecentGros: 13, devisReactive: 14, affaire: 3, affaireExp: jour(5), devis: 5, devisRecu: jour(-6), client: 2 };
function scenarios(rows) {
  const D = '1261170', T = '1261600';
  const devis = (id, o) => Object.assign(rows[D].find((r) => r.id === id), { Statut: opt(D, 'Statut', 'Envoyé'), Commande: [], ARC: [], 'Contrôle version': '✔ À jour' }, o);
  // Envoyé il y a 40 j, < 10 000 € HT, sans commande → doit passer à Annulé (délai 4 semaines)
  devis(CAS.devisEchuPetit, { Date: jour(-40), 'Validé le': jour(-40) + 'T08:00:00Z', 'Total HT': '500', 'Commentaire interne': '' });
  // Envoyé il y a 40 j, ≥ 10 000 € HT → délai 8 semaines, ne doit PAS être annulé
  devis(CAS.devisRecentGros, { Date: jour(-40), 'Validé le': jour(-40) + 'T08:00:00Z', 'Total HT': '15000', 'Commentaire interne': '' });
  // Envoyé il y a 70 j mais réactivé il y a 10 j → ne doit PAS être annulé
  devis(CAS.devisReactive, { Date: jour(-70), 'Validé le': jour(-70) + 'T08:00:00Z', 'Total HT': '500', 'Commentaire interne': `Réactivé le ${frDate(-10)} (statut Envoyé).` });
  // Tâches : « Fait le » seulement pour les tâches faites
  for (const r of rows[T]) if (r.Statut?.value !== 'Fait') r['Fait le'] = null;
  // Fiche affaire (14/12/2026) : commande 3 = 3 pièces (ARC) + 1 ligne de transport ; lieux venant de la synthèse (rep 29),
  // d'une tâche (rep 4, Fraisage → Usinage) et d'une commande fournisseur (rep 6, Rogle) ; tâche Expédition dans 5 jours
  const A = CAS.affaire, L = (r, c) => (r[c] || []).some((x) => x.id === A);
  const ARC = '1261374', LA = '1261373', SY = '1265322', CF = '1263348';
  for (const [t, c] of [[ARC, 'Affaire'], [T, 'Commande'], [SY, 'Affaire'], [CF, 'Affaire']]) for (const r of rows[t]) if (L(r, c)) r[c] = [];
  for (const r of rows[LA]) if ((r.ARC || []).some((x) => x.id === A)) r.ARC = [];
  Object.assign(rows[ARC][A - 1], { Affaire: [{ id: A, value: 'D26T003' }], Statut: opt(ARC, 'Statut', 'Validé') });
  const arcL = [{ id: A, value: 'ARC-D26T003' }];
  [[4, 'Plaque fictive rep. 4', 1, 100], [6, 'Matrice fictive rep. 6', 2, 50], [29, 'Butée fictive rep. 29', 4, 10], ['', 'Transport', 1, 30]].forEach(([rep, d, q, pu], k) =>
    Object.assign(rows[LA][k], { ARC: arcL, Rep: rep === '' ? null : String(rep), Description: d, Ordre: String(k + 1), 'Quantité': String(q), 'Prix unitaire HT': String(pu), 'Montant HT': String(q * pu), 'Précisions': 'Matière : acier fictif', 'Vignette PDF': '' }));
  const cmd = [{ id: A, value: 'D26T003' }], ouvert = opt(T, 'Statut', 'En cours');
  Object.assign(rows[T][4], { Commande: cmd, 'Type de tâche': [{ id: 1, value: 'Fraisage' }], 'Libellé': 'D26T003 – Fraisage', Notes: 'Rep 4 plaque fictive, 1 pc.', Statut: ouvert, 'Synthèse commande': [] });
  Object.assign(rows[T][5], { Commande: cmd, 'Type de tâche': [{ id: 2, value: 'Expédition' }], 'Libellé': 'D26T003 – Expédition', Notes: '', Statut: ouvert, 'Échéance': CAS.affaireExp, 'Synthèse commande': [] });
  Object.assign(rows[SY][6], { Affaire: cmd, Rep: '29', 'Étape': opt(SY, 'Étape', 'Tournage'), Intervenant: [], Statut: opt(SY, 'Statut', 'Commandé') });
  Object.assign(rows[CF][4], { Affaire: cmd, Statut: opt(CF, 'Statut', 'Validée'), Fournisseur: [{ id: 1, value: 'Rogle' }], Lignes: [{ id: 1, value: 'Die (D26T003_Rep06)' }] });
  // Fiche devis (14/12/2026) : devis 5 = 3 lignes ; Rogle a répondu (rep 1 retenu, rep 2 chiffré), Preciz en attente (aucun prix)
  const DV = CAS.devis, LD = '1261171', CO = '1274941', PS = '1278828', dvL = [{ id: DV, value: 'D26T005' }];
  for (const r of rows[LD]) if ((r.Devis || []).some((x) => x.id === DV)) r.Devis = [];
  for (const t of [CO, PS]) for (const r of rows[t]) if ((r.Devis || []).some((x) => x.id === DV)) r.Devis = [];
  Object.assign(rows[D][DV - 1], { 'Date réception': CAS.devisRecu, Statut: opt(D, 'Statut', 'Consultation SST'), 'Lignes de devis': [] });
  [[1, 'Flasque fictive', 2, 300], [2, 'Bague fictive', 4, 0], [3, 'Tige fictive', 10, 0]].forEach(([rep, d, q, pv], k) =>
    Object.assign(rows[LD][10 + k], { Devis: dvL, Rep: String(rep), Description: d, Ordre: String(k + 1), 'Quantité': String(q), 'Prix unitaire HT': pv ? String(pv) : null, 'Montant HT': pv ? String(q * pv) : null, 'Coût unitaire (interne)': null, 'Vignette PDF': '', Matière: 'acier fictif', Dimensions: '10 × 10' }));
  Object.assign(rows[CO][10], { Devis: dvL, Fournisseur: [{ id: 1, value: 'Rogle' }], 'Réponse': opt(CO, 'Réponse', 'Offre reçue'), Devise: 'EUR' });
  Object.assign(rows[CO][11], { Devis: dvL, Fournisseur: [{ id: 2, value: 'Preciz' }], 'Réponse': opt(CO, 'Réponse', 'En attente'), Devise: 'EUR' });
  for (const r of rows[PS]) if ((r.Consultation || []).some((x) => x.id === 11 || x.id === 12)) r.Consultation = [];
  [[11, 1, 120, true], [12, 2, 15, false]].forEach(([ld, rep, pu, ret], k) =>
    Object.assign(rows[PS][10 + k], { Consultation: [{ id: 11, value: 'D26T005 – Rogle' }], Devis: dvL, 'Ligne de devis': [{ id: ld, value: '' }], Rep: String(rep), 'Quantité': '1', 'PU HT': String(pu), Devise: 'EUR', Retenu: ret }));
  // Fiche client (14/12/2026) : client 2 = 3 commandes (dont 1 annulée) et 3 devis (dont 1 refusé), réf. consultation et interlocuteurs
  const CL = CAS.client, CM = '1260240', clL = [{ id: CL, value: 'C002' }];
  for (const t of [CM, D]) for (const r of rows[t]) if ((r.Client || []).some((x) => x.id === CL)) r.Client = [];
  rows['1260239'][CL - 1]['ID Axonaut'] = '';
  [[7, 'Commande fictive A', 'REF-A', 'Alice Dupont', 10, 1000, 'Commandé', jour(-20)], [8, 'Commande fictive B', '', 'Bruno Martin', 5, 3000, 'Livrée', jour(-10)], [9, 'Commande fictive C', 'REF-C', 'Alice Dupont', 2, 500, 'Annulée', jour(-5)]]
    .forEach(([i, ob, ref, who, pcs, mt, st, d]) => Object.assign(rows[CM][i - 1], { Client: clL, Objet: ob, 'Réf. consultation client': ref, Interlocuteur: who, 'Nb pièces': String(pcs), 'Montant HT (€)': String(mt), Statut: opt(CM, 'Statut', st), 'Date cde client': d, Devis: [] }));
  [[7, 'Devis fictif A', 'DDP 111', 'Alice Dupont', 3, 700, 'Envoyé'], [8, 'Devis fictif B', 'DDP 222', 'Bruno Martin', 4, 900, 'Accepté'], [9, 'Devis fictif C', '', '', 1, 400, 'Refusé']]
    .forEach(([i, ob, ref, who, pcs, mt, st]) => Object.assign(rows[D][i - 1], { Client: clL, Objet: ob, 'Réf. consultation client': ref, Interlocuteur: who, 'Nb pièces': String(pcs), 'Total HT': String(mt), Statut: opt(D, 'Statut', st) }));
  // Factures fournisseurs : la 1 a un lien SharePoint (bouton « Ouvrir le PDF »), la 2 aucun (11/12/2026)
  const FF = '1318208';
  if (rows[FF]) { rows[FF][0]['Chemin fichier'] = 'https://exemple.test/factures/F1.pdf'; rows[FF][1]['Chemin fichier'] = ''; rows[FF][1].PDF = []; }
}

// Champs au format de l'API Baserow (/fields/table/<id>/)
export function champsApi(t) {
  return SCHEMA[t].champs.map((f, k) => ({ order: k, table_id: +t, read_only: ['formula', 'rollup', 'last_modified', 'created_on', 'count', 'lookup'].includes(f.type), ...f }));
}
