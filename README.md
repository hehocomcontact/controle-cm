# Control CM – contrôle qualité IA des posts Metricool

Outil interne : les CM se connectent, voient les posts planifiés dans Metricool (14 prochains jours),
lancent une analyse IA (Claude, vision) qui confronte visuel + texte à la **fiche écosystème client**
et rend une checklist de 20 critères (OK / à améliorer / pas bon) avec un score /100 et une pastille
verte, orange ou rouge. Aucune écriture dans Metricool.

Cahier des charges : voir le doc « Cahier des charges – Contrôle qualité des posts Metricool ».

## Démarrer en local

```bash
npm install
cp .env.example .env        # laisser les clés vides = mode démo (posts et analyses fictifs)
npm run create-user -- vous@agence.fr "Votre Nom" "motdepasse-solide" admin
npm start                   # http://localhost:3000
```

## Clés nécessaires

| Variable | Où la trouver |
| --- | --- |
| `METRICOOL_API_TOKEN` | Metricool > Paramètres du compte > API (plan **Advanced** ou **Custom**) |
| `METRICOOL_USER_ID` | Dans l'URL de Metricool : `...&userId=0000000` |
| `ANTHROPIC_API_KEY` | https://platform.claude.com > API keys |
| `SESSION_SECRET` | Une longue chaîne aléatoire (`openssl rand -hex 32`) |

## Fonctionnement

- **Synchronisation** : marques (`GET /v2/settings/brands`) et posts planifiés
  (`GET /v2/scheduler/posts`), automatique toutes les 15 min et à la demande. Un post modifié dans
  Metricool repasse « à contrôler ».
- **Analyse** : jusqu'à 4 visuels par post, modèle `claude-opus-5-5` (variable `CLAUDE_MODEL`),
  sortie JSON structurée, environ 0,05 $ par post. Les vidéos ne sont pas encore analysées.
- **Règles de statut** : « Prêt pour client » exige une analyse ; pastille orange = commentaire de
  dérogation obligatoire ; pastille rouge = un responsable ou admin doit valider.
- **Rôles** : `cm` (ses clients seulement, affectés dans Équipe), `responsable` (tous les clients),
  `admin` (tout + gestion de l'équipe).
- **Contestations** : la CM peut contester un verdict ; à revoir chaque mois pour ajuster fiches et consignes.

## Déployer

Production : Dokploy Hehocom, voir [DOKPLOY.md](DOKPLOY.md) (control.hehocom.fr).
Hors Dokploy : `docker compose up -d --build` avec `DOMAIN` dans `.env` (Caddy gère le HTTPS).

## Structure

- `src/server.js` routes, connexion, droits, règles de statut
- `src/metricool.js` client API Metricool + données de démo
- `src/analyze.js` prompt, schéma JSON et appel Claude
- `src/criteria.js` référentiel des 20 critères et calcul du score
- `src/views.js` pages HTML ; `public/style.css`
