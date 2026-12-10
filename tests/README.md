# Banc de tests d'Akteev

À lancer **avant chaque publication** de `akteev.html` :

```
node tests/lancer.mjs            # rapport dans tests/resultats/rapport.txt
node tests/lancer.mjs --captures # + une capture d'écran par écran parcouru
node tests/lancer.mjs --fichier=/chemin/vers/akteev.html   # tester une autre copie
```

Le banc a besoin de Node 18 ou plus et de Playwright avec Chromium (`npm i -g playwright && npx playwright install chromium`).
Il renvoie le code 0 si tout passe, 1 sinon : **on ne publie pas tant qu'il reste un ✘**.

## Ce qu'il fait

- Ouvre une copie d'Akteev où `PASSERELLE` est vidée, dans un Chromium sans accès à Internet.
- Remplace Baserow par un **faux serveur** (`faux-baserow.mjs`) rempli de **données fictives** (`donnees.mjs`) :
  aucun vrai client, fournisseur ni montant. Les requêtes vers Microsoft, les CDN, etc. sont bloquées et listées.
- Parcourt le tableau de bord, la liste et une fiche de **chaque module**, et les vues particulières
  (DDP, synthèse NC, charges machines, stats, finance, comptabilité, affectation d'une CF).
- Vérifie les règles métier :
  - devis Accepté / Refusé / Annulé, tâches Fait / Annulée, commandes Livrée / Soldée / Annulée, NC annulées : hors liste ;
  - annulation automatique des devis envoyés (4 semaines sous 10 000 € HT, 8 au-delà, délai reparti après « Réactivé le ») ;
  - changement de statut d'une tâche depuis la liste : id d'option, « Fait le », sortie de la liste ;
  - un ancien état enregistré incomplet ne casse pas les listes.
- Sur tout le parcours : **aucune suppression** de ligne, aucune écriture vers un champ ou une option qui n'existe pas,
  **aucun mail envoyé**, aucune erreur JavaScript non rattrapée.

## Fichiers

| Fichier | Rôle |
|---|---|
| `lancer.mjs` | le parcours et les contrôles |
| `faux-baserow.mjs` | faux Baserow : lit, écrit, journalise chaque écriture |
| `donnees.mjs` | génère le jeu fictif (toujours identique) et les cas précis des règles métier |
| `schema.json` | structure des tables Baserow (noms, types, options de statut) — **sans aucune donnée** |
| `resultats/` | rapport et captures (non publiés) |

## Tenir le banc à jour

- **Nouvelle table ou nouveau champ dans Baserow** : régénérer `schema.json` (structure seulement ; remplacer toute option
  qui contiendrait un nom de client par une valeur fictive, le dépôt est public).
- **Nouvelle règle métier** : ajouter son contrôle dans `lancer.mjs` (et si besoin un cas dans `scenarios()` de `donnees.mjs`).
- **Bug corrigé** : ajouter le contrôle qui l'aurait détecté, pour qu'il ne revienne pas.
