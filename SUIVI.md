# Dromail — où on en est (10 décembre 2026)

## Fait
- 11 déc : accueil minimaliste, l'enveloppe à ouvrir directement (illustration retirée).
- Site complet (server.js + public/) : lettres anonymes, réponse dans la prochaine enveloppe, faire suivre,
  globe monde / mon pays, drapeau du pays, traduction automatique (DeepL/Google), écriture gratuite illimitée,
  timbres sponsorisés (sponsors.json), petites annonces AdSense discrètes, partage X avec image de la lettre.
- Logo : dromadaire en lignes (public/logo.svg, public/favicon.svg).
- Aperçu en ligne (compte Claude requis) : https://claude.ai/artifact/1APjzrUjoEJFuR2jH6ocrM

## Prochaines étapes
1. Créer les comptes : GitHub, Render, nom de domaine (dromail.com ?), DeepL.
2. Traduire l'interface en anglais.
3. Écrire 20-30 lettres de départ.
4. Remplir mentions légales + e-mail de contact.
5. Mettre en ligne, tester avec des proches, puis lancer sur X (bio, 10 premiers posts).

## Relancer le site
    npm install
    npm start

## 11 déc. — En ligne sur Netlify
- Site public : https://creative-flan-f28559.netlify.app (à renommer en dromail.netlify.app)
- Hébergement gratuit : fonction Netlify + Netlify Blobs. Testé en ligne : pioche, sauvegarde, pays, page /l/, image de partage, sponsor.
- Reste à faire : clé DeepL (traduction), renommer le projet, mentions légales, posts X.

## 11 déc. — Prise de fonctions de l'agent admin
- Contrôle : le site répond sur https://dromail.netlify.app (renommage fait) ; l'ancienne adresse creative-flan-f28559 renvoie 404.
- /api/stats : 4 lettres, 4 en route, 1 pays. /api/config : traduction désactivée (pas de clé DeepL), pas de pub.
- Pioche de test (jeton testadmin) : aucune lettre disponible pour un nouveau lecteur (les 4 lettres sont sans doute en main ou réservées à un autre pays) ; rien n'a été modifié.
- Surveillance par mail activée : relevé toutes les heures (à hh:29), mail au propriétaire seulement si stats, disponibilité du site ou code changent. Mail d'état de départ envoyé.
- Alertes Telegram ajoutées au site (nouvelle lettre, réponse, signalement). Inactives tant que TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID ne sont pas mis dans Netlify. Testé en local avec un faux Telegram.
- Redéploiement lancé par l'agent pour activer les réglages Telegram ajoutés dans Netlify par le propriétaire.
- Alertes Telegram testées en vrai (reçues). À la demande du propriétaire : plus aucun contenu ni signature de lettre dans les alertes, seulement le type, le pays et les chiffres.
- Alertes Telegram simplifiées à la demande du propriétaire : seulement le type et le drapeau du pays (plus de chiffres).
- Mails de surveillance arrêtés à la demande du propriétaire : toutes les alertes passent par Telegram. Relevé horaire désactivé (réactivable).
- Relevé horaire réactivé, mail uniquement en cas de problème sérieux (site ou API en panne, puis retour).
