// Faux serveur Baserow : répond aux requêtes d'Akteev avec le jeu fictif et journalise toutes les écritures.
import { SCHEMA, genererDonnees, champsApi } from './donnees.mjs';

export function fauxBaserow() {
  const rows = genererDonnees();
  const journal = []; // {methode, table, id, corps}
  let prochainId = 1000;

  const champ = (t, nom) => SCHEMA[t]?.champs.find((f) => f.name === nom);
  // Convertit une valeur envoyée par Akteev (id d'option, ids de liens) au format renvoyé par Baserow
  function versStockage(t, nom, v) {
    const f = champ(t, nom);
    if (!f) return { inconnu: true, v };
    if (f.type === 'single_select') {
      if (v == null) return { v: null };
      const id = typeof v === 'object' ? v.id : v;
      const o = (f.select_options || []).find((x) => x.id === +id || x.value === id);
      return o ? { v: { id: o.id, value: o.value, color: o.color } } : { optionInconnue: true, v };
    }
    if (f.type === 'link_row') {
      const c = f.link_row_table_id;
      return { v: (v || []).map((x) => { const id = typeof x === 'object' ? x.id : x; const r = rows[c]?.find((y) => y.id === +id); return { id: +id, value: r ? String(Object.values(r)[2] ?? id) : String(id) }; }) };
    }
    return { v };
  }

  function appliquer(t, r, corps, probs) {
    for (const [k, v] of Object.entries(corps || {})) {
      const f = champ(t, k);
      if (f && ['formula', 'rollup', 'last_modified', 'created_on', 'count'].includes(f.type)) { probs.push(`champ en lecture seule écrit : ${k}`); continue; }
      const s = versStockage(t, k, v);
      if (s.inconnu) probs.push(`champ inconnu : ${k}`);
      if (s.optionInconnue) probs.push(`option inconnue pour ${k} : ${JSON.stringify(v)}`);
      r[k] = s.v;
    }
  }

  async function gerer(route) {
    const req = route.request();
    const url = new URL(req.url());
    const m = req.method();
    const p = url.pathname.replace(/^\/api\/database/, '');
    const json = (o, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(o) });
    let corps = null; try { corps = req.postDataJSON(); } catch (e) { corps = req.postData(); }

    let x;
    if ((x = p.match(/^\/fields\/table\/(\d+)\/?$/))) {
      if (!SCHEMA[x[1]]) return json({ error: 'ERROR_TABLE_DOES_NOT_EXIST' }, 404);
      return json(champsApi(x[1]));
    }
    if ((x = p.match(/^\/rows\/table\/(\d+)\/batch\/?$/))) {
      const t = x[1], probs = [];
      journal.push({ methode: m + ' (lot)', table: +t, nomTable: SCHEMA[t]?.nom, corps, probs });
      if (m === 'DELETE') return route.fulfill({ status: 204 });
      const out = (corps.items || []).map((it) => {
        let r = it.id ? rows[t].find((y) => y.id === it.id) : null;
        if (!r) { r = { id: ++prochainId, order: String(prochainId) }; rows[t].push(r); }
        const { id, ...reste } = it; appliquer(t, r, reste, probs); return r;
      });
      return json({ items: out });
    }
    if ((x = p.match(/^\/rows\/table\/(\d+)\/(\d+)\/?$/))) {
      const t = x[1], id = +x[2];
      if (!SCHEMA[t]) return json({ error: 'ERROR_TABLE_DOES_NOT_EXIST' }, 404);
      const r = rows[t].find((y) => y.id === id);
      if (m === 'GET') return r ? json(r) : json({ error: 'ERROR_ROW_DOES_NOT_EXIST' }, 404);
      const probs = [];
      journal.push({ methode: m, table: +t, nomTable: SCHEMA[t].nom, id, corps, probs });
      if (m === 'DELETE') return route.fulfill({ status: 204 });
      if (!r) return json({ error: 'ERROR_ROW_DOES_NOT_EXIST' }, 404);
      appliquer(t, r, corps, probs);
      return json(r);
    }
    if ((x = p.match(/^\/rows\/table\/(\d+)\/?$/))) {
      const t = x[1];
      if (!SCHEMA[t]) return json({ error: 'ERROR_TABLE_DOES_NOT_EXIST' }, 404);
      if (m === 'GET') {
        const size = +(url.searchParams.get('size') || 100), page = +(url.searchParams.get('page') || 1);
        const L = rows[t], res = L.slice((page - 1) * size, page * size);
        return json({ count: L.length, next: page * size < L.length ? 'suite' : null, previous: null, results: res });
      }
      if (m === 'POST') {
        const probs = [];
        const r = { id: ++prochainId, order: String(prochainId) };
        for (const f of SCHEMA[t].champs) r[f.name] = f.type === 'link_row' || f.type === 'file' || f.type === 'multiple_select' ? [] : null;
        appliquer(t, r, corps, probs); rows[t].push(r);
        journal.push({ methode: 'POST', table: +t, nomTable: SCHEMA[t].nom, id: r.id, corps, probs });
        return json(r);
      }
    }
    journal.push({ methode: m, table: null, url: req.url(), corps, probs: ['route Baserow non prévue par le banc'] });
    return json({ error: 'NON_SIMULE' }, 404);
  }

  return { rows, journal, gerer };
}
