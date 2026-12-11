# Dromail — le dromadaire qui porte les lettres des inconnus

Un inconnu écrit une lettre → le dromadaire la porte au hasard chez un autre inconnu, n'importe où
dans le monde, **traduite dans sa langue** → il **répond** (la réponse arrive dans la prochaine
enveloppe de l'auteur) ou la **fait suivre**. Écrire est **gratuit et illimité**.

## Lancer en local
    npm install
    npm start        # http://localhost:3000

## Mettre en ligne sur Netlify (gratuit) — recommandé

1. Netlify → **Add new project** → **Import an existing project** → GitHub → dépôt **Dromail**.
2. Ne rien changer aux réglages (tout est dans `netlify.toml`) → **Deploy**.
3. *Site configuration → Environment variables* : ajouter `DEEPL_API_KEY` (traduction) et `ADMIN_KEY` (stats sponsors), puis redéployer.
4. *Domain management* : brancher le nom de domaine.

Les lettres sont stockées dans **Netlify Blobs** (aucune base à créer). Les routes `/api`, `/go`, `/og`, `/l`
passent par `netlify/functions/api.mjs` ; le reste (`public/`) est servi par le CDN.
Écritures conditionnelles (ETag) + lecture « forte » : pas de lettre perdue quand plusieurs personnes écrivent en même temps.
Structure : `dromail.js` = cœur du site, `server.js` = lancement classique, `netlify/functions/api.mjs` = lancement Netlify.

## Mettre en ligne (Render.com) — alternative payante
1. Mettre ce dossier sur GitHub.
2. Render → New → Web Service → ce dépôt. Build : `npm install` · Start : `npm start`.
3. Ajouter un **Disk** (1 Go, monté sur `/data`) et `DATA_FILE=/data/lettres.json`
   (sinon les lettres sont perdues à chaque redémarrage).
4. Nom de domaine (ex. dromail.com) via **Cloudflare** (gratuit : détection du pays plus fiable),
   puis `PUBLIC_URL=https://dromail.com`.

## Variables d'environnement
| Variable | Rôle |
|---|---|
| `DEEPL_API_KEY` | Traduction automatique (DeepL, ~30 langues, offre gratuite 500 000 caractères/mois). |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | Alertes Telegram au propriétaire : nouvelle lettre, nouvelle réponse, lettre signalée. |
| `GOOGLE_TRANSLATE_KEY` | Traduction pour les autres langues (Google Cloud Translation, 100+ langues). Les deux peuvent coexister. |
| `ADSENSE_CLIENT` / `ADSENSE_SLOT` | Petites annonces Google AdSense (discrètes, voir plus bas). |
| `ADMIN_KEY` | Accès aux statistiques des sponsors : `/api/admin/sponsors?key=...` |
| `PUBLIC_URL` | Adresse publique, pour les liens partagés sur X. |
| `SPONSORS_FILE` | Fichier des sponsors (par défaut `sponsors.json`). |

## Traduction automatique
- La langue du lecteur = celle de son navigateur. Chaque lettre (et sa signature) est traduite à la première
  lecture dans une langue, puis gardée en cache : on ne paie qu'une fois par lettre et par langue.
- « Voir l'original » permet toujours de lire le texte d'origine.
- Sans clé de traduction, les lettres s'affichent dans leur langue d'origine.

## Gagner de l'argent sans gâcher l'expérience
1. **Timbres sponsorisés** (le format principal) : le timbre de chaque enveloppe porte le nom, les couleurs
   (et le logo) d'une marque, avec « Timbre offert par… ». Vu au moment où l'on ouvre une lettre, ciblable par pays,
   sans pistage. Pour ajouter un sponsor, éditer `sponsors.json` (pris en compte en 5 secondes, sans redémarrer) :

       { "id": "cafe-x", "name": "Café X", "label": "le café des voyageurs",
         "url": "https://cafe-x.com", "color": "#2b4c7e", "logo": "/sponsors/cafe-x.png",
         "countries": ["FR", "BE"], "weight": 2, "active": true }

   (le logo se place dans `public/sponsors/`). Vues et clics : `/api/admin/sponsors?key=ADMIN_KEY`.
   Page de vente pour les marques : `/#sponsor`.
2. **Petites annonces AdSense** : au plus une fois sur 4 « pauses » (après avoir posté ou fait suivre une lettre),
   jamais pendant la lecture ou l'écriture, plus une sur les pages publiques des lettres partagées.
3. **Croissance via X** : chaque lettre partagée a sa page `/l/<id>` (traduite dans la langue du visiteur) et une
   image de la lettre manuscrite avec le timbre Dromail, qui s'affiche automatiquement dans le post.

## À compléter avant le lancement
- Mentions légales, e-mail de contact et e-mail partenariats dans `public/index.html`.
- AdSense en Europe exige un bandeau de consentement : AdSense → Confidentialité et messages.
- L'interface du site est en français : à traduire (au moins en anglais) pour un vrai lancement mondial.
