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
export const CAS = { devisEchuPetit: 12, devisRecentGros: 13, devisReactive: 14 };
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
  // Factures fournisseurs : la 1 a un lien SharePoint (bouton « Ouvrir le PDF »), la 2 aucun (11/12/2026)
  const FF = '1318208';
  if (rows[FF]) { rows[FF][0]['Chemin fichier'] = 'https://exemple.test/factures/F1.pdf'; rows[FF][1]['Chemin fichier'] = ''; rows[FF][1].PDF = []; }
}

// Champs au format de l'API Baserow (/fields/table/<id>/)
export function champsApi(t) {
  return SCHEMA[t].champs.map((f, k) => ({ order: k, table_id: +t, read_only: ['formula', 'rollup', 'last_modified', 'created_on', 'count', 'lookup'].includes(f.type), ...f }));
}
