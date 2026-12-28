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
- **Planning éditorial IA** (`/editorial`) : calendrier d'un mois par client (fiche + historique + temps forts),
  idées envoyées dans Metricool en **brouillon** (`POST /v2/scheduler/posts`, `draft: true`) sur clic d'une CM.
- **Déjà publié** (onglet client, `src/deja.js`) : mémoire des 12 derniers mois lue avant chaque planning IA. Sources : posts
  publiés sur les réseaux connectés à Metricool, planificateur Metricool, planning Google Sheets relié, captures d'écran
  pour un nouveau client. L'IA note sujet, angle et visuel de chaque contenu (une seule fois), le planning évite les
  redites, remplace celles qui restent et affiche pour chaque idée le contenu passé le plus proche. Les photos de la
  médiathèque déjà publiées sont reconnues par empreinte visuelle (ffmpeg) et ne sont pas reproposées.
- **Studio** (`/studio`) et **médiathèque** (onglet client) : dépôt photos/vidéos ou import par lien, description IA,
  propositions de posts par réseau avec aperçu, retouche (fal.ai edit), création d'image (`fal-ai/flux-2-pro`)
  ou de vidéo (`fal-ai/kling-video/v3/pro/image-to-video`), envoi en brouillon. Fichiers dans `data/media/lib`
  (servis publiquement sous `/media` pour que Metricool et fal.ai puissent les lire). ffmpeg fait les aperçus vidéo.
- **Temps forts** (`/temps-forts`) : fêtes et saisons à 60 jours, clients sans post autour, création en lot.
- **Échéances Asana** (`/echeances`) : lit les tâches ouvertes « CLIENT - Planning éditorial / Création posts /
  Programmation visuels » et les recale selon le dernier jour programmé dans Metricool (hors brouillons et stories),
  avec des délais réglables par étape et par client. Écriture dans Asana sur clic, ou chaque matin ouvré en mode
  automatique ; une date changée à la main est respectée jusqu'à la prochaine avancée. Clé : `ASANA_ACCESS_TOKEN`.
- **Commentaires** (`/commentaires`) : `GET /v2/inbox/post-comments` par réseau, classement et réponse proposés
  par l'IA ; la réponse se publie dans l'Inbox Metricool.
- **Alertes** (tableau de bord) : brouillons vides, refus, posts sans contrôle à 36 h, attente client, temps forts.
- **Stratégie** (onglet client) : positionnement, piliers, réseaux, viralité, SEO local et GEO (audit web).
- **Feed Instagram** (onglet client) : grille posts à venir + publiés, revue de cohérence IA.
- **Rapports clients** (`/rapports`) : mensuel ou trimestriel, sur le modèle des reportings Héhocom ; PDF via
  l'impression du navigateur ; lien public `/r/<jeton>` une fois publié.
- **Espace client** (`/espace/<jeton>`, lien créé par un responsable) : posts à valider, rapports publiés, stats.

## Déployer

Production : Dokploy Hehocom, voir [DOKPLOY.md](DOKPLOY.md) (control.hehocom.fr).
Hors Dokploy : `docker compose up -d --build` avec `DOMAIN` dans `.env` (Caddy gère le HTTPS).

## Structure

- `src/server.js` routes, connexion, droits, règles de statut
- `src/metricool.js` client API Metricool + données de démo
- `src/analyze.js` prompt, schéma JSON et appel Claude
- `src/criteria.js` référentiel des 20 critères et calcul du score
- `src/views.js`, `src/views2.js`, `src/views3.js` pages HTML ; `public/style.css`
- `src/editorial.js` planning éditorial + revue du feed ; `src/strategy.js` stratégie + rapports
- `src/studio.js` médiathèque, propositions de posts, fal.ai (image, vidéo), réponses aux commentaires

## Programmation dans Metricool

- **/programmation** : un planning (planning IA de Control ou PE collé depuis Google Sheets) et des visuels donnent un lot de posts. L'IA associe les visuels, la CM relit, puis envoie en brouillon ou programme.
- Un post incomplet (visuel manquant, texte trop long, date passée…) n'est jamais programmé. YouTube et Pinterest partent en brouillon seulement.
- Si Metricool ne répond pas clairement, la ligne passe « À vérifier » et n'est jamais renvoyée seule, pour éviter les doublons.
- **Responsable** : chaque post peut être assigné à une personne (page du post, sélection dans /posts, ou lot). « Mes posts », le Contrôle et le point du matin suivent ce responsable, sinon l'auteur Metricool.
- **Envoyer en validation** (page du post, sélection dans /posts, ou lot) : choix des relecteurs définis dans Metricool, avec la règle de validation du client. Control relit ensuite chaque post : un brouillon que Metricool n'a pas mis en attente est remis en brouillon.
- Les visuels sont lus par Metricool sur `APP_URL` : cette adresse doit être publique.
