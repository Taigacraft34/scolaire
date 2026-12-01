# Scolaire

Tableau de bord scolaire personnel connecté à MonBureauNumérique (Scolengo) :
devoirs, contrôles, notes, emploi du temps, cours, rappels. Next.js 16 (App
Router, Turbopack) + Prisma 7 + PostgreSQL + Auth.js (ZITADEL/OIDC).

> Ce fork de Next.js contient des changements non standard — se référer à
> `node_modules/next/dist/docs/` et à `AGENTS.md` avant d'écrire du code.

## Prérequis

- Node.js 20+
- PostgreSQL (une base vide suffit, les migrations créent le schéma)
- Une instance ZITADEL avec une application OIDC configurée (callback :
  `<AUTH_URL>/api/auth/callback/zitadel`)

## Configuration (`.env`)

Copier `.env.example` en `.env` et renseigner chaque variable — le fichier
d'exemple documente comment générer `AUTH_SECRET`, `SCOLENGO_ENCRYPTION_KEY`
et `NOTIFICATIONS_CRON_SECRET`. Résumé :

| Variable | Rôle |
| --- | --- |
| `DATABASE_URL` | Connexion PostgreSQL |
| `AUTH_SECRET`, `AUTH_URL` | Auth.js (session JWT), URL publique de l'app |
| `ZITADEL_CLIENT_ID`, `ZITADEL_CLIENT_SECRET`, `ZITADEL_ISSUER` | OIDC ZITADEL |
| `ADMIN_EMAIL_INITIAL` | Email whitelisté en `ADMIN` à la première connexion |
| `SCOLENGO_ENCRYPTION_KEY` | Clé AES-256-GCM pour chiffrer le token Scolengo en base |
| `NOTIFICATIONS_CRON_SECRET` | Jeton `Bearer` attendu par les deux routes cron (voir plus bas) |
| `SMTP_HOST/PORT/USER/PASSWORD/FROM` | Envoi des rappels par email |
| `HUB_SERVICE_TOKEN` | Facultatif : jeton de l'API appelée par Hub (vide = désactivée, voir plus bas) |
| `STORAGE_DIR` | Dossier de stockage des fichiers uploadés (défaut : `./storage`) |

## Premier déploiement

```bash
git clone <repo> && cd web
cp .env.example .env   # puis remplir .env

npm install             # postinstall lance `prisma generate`
npx prisma migrate deploy

npm run build
npm start               # sert sur le port 4500 (next start -p 4500)
```

## Mettre à jour un déploiement existant

À chaque fois que le dépôt distant a de nouvelles migrations Prisma (tout
changement dans `prisma/migrations/`), les trois commandes ci-dessous sont
nécessaires — dans cet ordre :

```bash
git pull
npm install              # régénère le client Prisma (postinstall)
npx prisma migrate deploy  # applique les migrations manquantes sur la base
npm run build
```

Puis relancer le processus (`npm start`, ou redémarrer le service/pm2 qui le
supervise).

**Piège fréquent :** `npm run build` échoue avec une erreur TypeScript du
genre *"Object literal may only specify known properties, and 'xxx' does not
exist in type..."* sur un champ Prisma qui existe pourtant dans
`prisma/schema.prisma`. Ça signifie que le client Prisma généré
(`src/generated/prisma`, ignoré par git) est périmé — il date d'avant le
dernier changement de schéma, typiquement parce que `npm install` n'a pas été
relancé après le `git pull` (`package.json` n'a pas changé, donc ça semblait
inutile — mais c'est `npm install` qui déclenche `postinstall` → `prisma
generate`). Lancer `npx prisma generate` à la main règle le problème.

## Tâches planifiées (cron)

Deux routes internes doivent être appelées régulièrement par un cron externe
(aucun cron n'est géré par l'application elle-même) avec le même jeton
`NOTIFICATIONS_CRON_SECRET` :

```bash
# Synchronisation MBN (frequence choisie par chaque utilisateur en reglages)
*/10 * * * * curl -fsS -H "Authorization: Bearer $NOTIFICATIONS_CRON_SECRET" https://votre-domaine/api/synchronisation/verifier

# Envoi des rappels dus (devoirs, contrôles et rappels personnalisés récurrents :
# ces derniers partent à l'heure choisie, à la précision de ce cron)
*/10 * * * * curl -fsS -H "Authorization: Bearer $NOTIFICATIONS_CRON_SECRET" https://votre-domaine/api/notifications/verifier
```

## Développement

```bash
npm run dev    # http://localhost:3000, Turbopack
npm run lint
npx tsc --noEmit
npm test       # Vitest : tests unitaires
# + tests d'intégration sur une base dédiée (nom terminé par _test, créée si besoin) :
SCOLAIRE_TEST_DATABASE_URL=postgresql://user:mdp@localhost:5432/scolaire_test npm test
```

Pour ouvrir l'app depuis un téléphone sur le réseau local pendant le dev,
adapter la liste `allowedDevOrigins` dans `next.config.ts` à l'adresse IP
affichée par `next dev` (ligne "Network").

## API pour Hub (facultative)

[Hub](https://github.com/Taigacraft34/hub) affiche les données scolaires dans
son propre design en appelant une API machine-à-machine (ADR-0003 de Hub) :

| Route | Rôle |
| --- | --- |
| `GET /api/v1/hub/etat` | Connexion MBN, dernière synchronisation |
| `GET /api/v1/hub/devoirs?jours=7` | Devoirs des prochains jours + devoirs en retard |
| `GET /api/v1/hub/controles?jours=14` | Contrôles à venir (faux positifs exclus) |
| `GET /api/v1/hub/seances?jour=AAAA-MM-JJ` | Emploi du temps d'un jour |
| `GET /api/v1/hub/rappels?jour=AAAA-MM-JJ` | Rappels personnalisés d'un jour |
| `POST /api/v1/hub/devoirs/{id}/statut` | `{ "fait": true }` ou `false` : coche ou décoche un devoir (report sur MBN sous le même verrou que la page Devoirs) |

- **Désactivée par défaut** : sans `HUB_SERVICE_TOKEN`, ces routes répondent 404.
  Scolaire ne dépend jamais de Hub (allumé, éteint ou absent).
- **Authentification** : `Authorization: Bearer <HUB_SERVICE_TOKEN>` (comparé en
  temps constant) et `X-Zitadel-Sub` (identifiant ZITADEL de l'utilisateur,
  le même dans les deux applications). L'API ne crée jamais de compte :
  `no_scolaire_account` (404) si l'utilisateur ne s'est jamais connecté ici,
  `account_disabled` (403) si son compte est désactivé.
- **Réseau local uniquement** : toute requête arrivée par le tunnel Cloudflare
  (en-tête `CF-Connecting-IP`) reçoit 404, même avec le bon jeton.
- Les jours sont calculés dans le fuseau de l'utilisateur (`fuseauHoraire`).
- **Un seul processus scolaire** doit tourner : le verrou qui protège le jeton
  Scolengo (à usage unique) est en mémoire.

### Notifications unifiées (facultatives)

Avec `HUB_URL` (adresse locale de Hub, ex. `http://127.0.0.1:3100`) en plus de
`HUB_SERVICE_TOKEN`, scolaire confie chaque rappel à Hub
(`POST {HUB_URL}/api/internal/notify`, délai de 3 s), qui l'envoie sur les
canaux réglés dans Hub (préférences, heures calmes). Scolaire l'envoie
elle-même, comme avant, si Hub est éteint ou injoignable, ne connaît pas
l'élève, n'a pas le service Scolaire activé ou n'a aucun canal pour le livrer.
La clé d'idempotence (`scolaire:notification:<id>`,
`scolaire:rappel:<id>:<jour>`) est la même à chaque essai : jamais de doublon
dans Hub. Sans `HUB_URL`, rien ne change.

## Documentation du projet

- `PRODUCT.md` — périmètre produit, utilisateurs, principes.
- `DESIGN.md` — système de design ("Le Cahier Seyès"), tokens de couleur/typo.
- `AGENTS.md` — particularités de ce fork de Next.js.
