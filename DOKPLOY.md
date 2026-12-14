# Mettre Control CM en ligne sur Dokploy (control.hehocom.fr)

## 1. DNS
Enregistrement `A` : `control.hehocom.fr` → IP du serveur Dokploy qui portera l'app.

## 2. Application
1. Dokploy → **Projects** → créer « control-cm » (étiquettes : `Infrastructure`, serveur cible).
2. **Create Service → Application**, nom `control`.
3. **Provider** : GitHub, compte « Dokploy-hehocom-agency » (celui qui voit les dépôts de hehocomcontact), dépôt `hehocomcontact/controle-cm`, branche `main`, déploiement automatique activé.
4. **Build Type** : Dockerfile, Dockerfile Path `Dockerfile`, Build Path `/`.
5. **Advanced → Mounts** : volume `control-data` monté sur `/app/data` (base SQLite : fiches clients, analyses, comptes). À inclure dans les sauvegardes.
6. **Environment** :
   ```
   NODE_ENV=production
   SESSION_SECRET=<openssl rand -hex 32>
   METRICOOL_API_TOKEN=
   METRICOOL_USER_ID=
   ANTHROPIC_API_KEY=
   ```
   Sans clés Metricool / Anthropic, l'app tourne en **mode démo** (posts et analyses fictifs).
7. **Domains** : `control.hehocom.fr`, port `3000`, HTTPS activé, Let's Encrypt.
8. **Deploy**. Contrôle : `https://control.hehocom.fr/health` → `{"ok":true,...}`.

## 3. Premier accès
Au premier démarrage (base vide), le serveur écrit un **code d'installation** dans ses logs (Dokploy → application → Logs).
Ouvrir `https://control.hehocom.fr` (redirige vers `/setup`), saisir ce code, son nom, son email et son mot de passe : c'est le compte admin. Le code ne sert qu'une fois.
(Option : `ADMIN_EMAIL` + `ADMIN_PASSWORD` dans Environment créent directement le compte admin.)
Puis **Équipe** : créer les comptes des CM et leur affecter leurs clients, et **Fiches clients** : remplir les fiches.

## 4. Brancher les vraies données
Ajouter `METRICOOL_API_TOKEN`, `METRICOOL_USER_ID` et `ANTHROPIC_API_KEY` dans Environment, puis Deploy.
Le bandeau « Mode démo » disparaît ; cliquer « Synchroniser Metricool ».
