# Kasa Backend (API Express + SQLite)

Backend minimaliste pour l’application Kasa. Il expose une API REST (Express 5) documentée via OpenAPI, utilise SQLite pour le stockage des données, gère l’authentification par JWT et propose des fonctionnalités autour des biens (propriétés), des utilisateurs, des notes (ratings), des favoris, ainsi que l’upload et la suppression d’images.

## Sommaire
- Présentation
- Prérequis
- Installation & démarrage
- Configuration (variables d’environnement)
- Base de données & données de démo
- Documentation API (OpenAPI)
- Authentification & rôles
- Routes principales
- Upload & suppression d’images
- Exemples rapides (curl)
- Dépannage (FAQ)

---

## Présentation
Ce projet fournit une API HTTP permettant de :
- Lister, créer, modifier, supprimer des propriétés (biens) et consulter leur détail.
- Gérer des utilisateurs et leurs informations publiques.
- Ajouter des notes (ratings) sur les propriétés.
- Gérer des favoris (properties préférées) par utilisateur connecté.
- Envoyer des images et récupérer une URL publique; supprimer une ou plusieurs images et nettoyer leurs références en base.
- Échanger des messages entre utilisateurs connectés (messagerie).

Le serveur est écrit avec Express 5 et persiste les données dans un fichier SQLite. Les routes sont sécurisées par des middlewares d’authentification/autorisation basés sur JWT.

## Prérequis
- Node.js 18+ (recommandé)
- npm

## Installation & démarrage
1. Installer les dépendances:
   - npm install
2. Lancer le serveur:
   - npm start
3. Le serveur écoute par défaut sur http://localhost:3000 (configurable via PORT), sur cet ordinateur seulement (voir HOST).

## Configuration (variables d’environnement)
- PORT: port d’écoute HTTP (par défaut 3000).
- HOST: adresse d’écoute (par défaut 127.0.0.1: l’API reste privée, seul le serveur lui-même (le site Next.js) peut l’appeler). HOST=0.0.0.0 l’ouvre à toutes les interfaces réseau.
- JWT_EXPIRES_IN: durée de validité des tokens JWT (par défaut 7d; le cookie de connexion du site Kasa dure aussi 7 jours).
- JWT_SECRET: secret pour signer/vérifier les tokens JWT. Sans lui, un secret aléatoire est créé à chaque démarrage (avertissement dans la console): les connexions se terminent alors à chaque redémarrage. En ligne, définissez toujours une valeur longue, aléatoire et secrète.
- NODE_ENV: mettez NODE_ENV=production en ligne (le token de réinitialisation du mot de passe n’est alors plus renvoyé dans la réponse).

En ligne, par exemple:
- NODE_ENV=production JWT_SECRET="un-long-secret-aleatoire" PORT=4000 npm start (HOST reste 127.0.0.1 par défaut)

## Base de données & données de démo
- SGBD: SQLite, fichier: data/kasa.sqlite3
- À l’initialisation, le schéma est créé automatiquement. Si aucune propriété n’existe, un seed est effectué depuis data/properties.json (si présent).
- Le schéma inclut: users, properties, property_pictures, property_equipments, property_tags, ratings, favorites, messages.
- Les slugs des propriétés sont générés automatiquement et uniques.

Sauvegarde: le fichier SQLite (data/kasa.sqlite3) est persistant. Pour repartir de zéro, stoppez le serveur et supprimez ce fichier (et relancez pour recréer/seed).

## Documentation API (OpenAPI)
- Spécification: public/openapi.json
- UI de test/exploration: http://localhost:3000/docs.html (après démarrage)

Les endpoints sont groupés par tags: Auth, Properties, Users, Ratings, Favorites, Messages, Uploads. Les schémas de requête/réponse sont détaillés dans la spec.

## Authentification & rôles
- Authentification: JWT via l’en-tête Authorization: Bearer <token>.
- Secret: JWT_SECRET
- Rôles supportés: client, owner, admin.
  - Certaines routes nécessitent d’être connecté (requireAuth).
  - D’autres nécessitent un rôle spécifique, par ex. owner ou admin pour mettre à jour/supprimer des propriétés ou supprimer des images. Créer une propriété et uploader une image: tout utilisateur connecté.
  - Attention: PATCH/DELETE /api/properties/:id et DELETE /api/uploads/images vérifient seulement le rôle, pas le propriétaire du bien (un owner peut modifier ou supprimer le bien d’un autre). Et POST /auth/register laisse chacun choisir le rôle owner. Ce n’est sûr que parce que l’API reste privée (HOST par défaut 127.0.0.1, pas de HOST=0.0.0.0 en ligne): seul le site Kasa l’appelle.
  - Certaines routes autorisent self-or-admin (ex: consulter/mettre à jour son propre profil ou administrateur).

Endpoints d’auth principaux (voir OpenAPI pour le détail):
- POST /auth/register: inscription email/mot de passe (email avec "@", 254 caractères max; mot de passe 8 caractères min; role facultatif: client/owner; défaut: client)
- POST /auth/login: authentification, retourne un token JWT (l’email est comparé sans tenir compte des majuscules)
- POST /auth/request-reset, POST /auth/reset-password: flux de réinitialisation de mot de passe (pour développement, le token peut être renvoyé dans la réponse lorsque ce n’est pas en production).

## Routes principales (aperçu)
Base: /api
- GET /api/properties: liste des propriétés
- GET /api/properties/:id: détail d’une propriété
- POST /api/properties: création (tout utilisateur connecté). Sauf pour un admin: l’hôte est toujours l’utilisateur connecté (host_id, host et id ignorés), cover et pictures doivent être des URLs /uploads/... renvoyées par POST /api/uploads/image (fichier existant), et les limites du formulaire Kasa s’appliquent: title (100 caractères max), description (2000 max), location (108 max), price_per_night (nombre entier de 1 à 10000) et cover obligatoires; tags: 29 max de 30 caractères max; equipments: 50 caractères max chacun; pictures: 21 max. Sinon 400. Compte supprimé (token encore valide): 401.
- PATCH /api/properties/:id: mise à jour (rôle: owner ou admin)
- DELETE /api/properties/:id: suppression (rôle: owner ou admin)

- GET /api/users: liste (admin)
- GET /api/users/:id: détail (self ou admin)
- POST /api/users: création (admin)
- PATCH /api/users/:id: mise à jour (self ou admin; seul admin peut définir role=admin; name: 101 caractères max sauf pour un admin)

- GET /api/properties/:id/ratings: lister les notes d’une propriété
- POST /api/properties/:id/ratings: ajouter une note

- POST /api/properties/:id/favorite: ajouter aux favoris (utilisateur connecté)
- DELETE /api/properties/:id/favorite: retirer des favoris (utilisateur connecté)
- GET /api/users/:id/favorites: lister les favoris d’un utilisateur (self ou admin)

- GET /api/messages: conversations de l’utilisateur connecté (la plus récente d’abord), avec le dernier message et le nombre de messages non lus
- GET /api/messages/:userId: messages avec un autre utilisateur (le plus ancien d’abord); marque comme lus les messages reçus
- POST /api/messages/:userId: envoyer un message ({ "content": "..." }, 1 à 2000 caractères; compte supprimé avec un token encore valide: 401)
- Messages: seulement avec un hôte (au moins une propriété) ou une personne avec qui une conversation existe déjà; sinon 404. Pas de message à soi-même (400).

- POST /api/uploads/image: uploader une image JPEG, PNG, WebP, AVIF ou GIF (10 Mo max, type vérifié sur les premiers octets; tout utilisateur connecté). Répond avec une URL publique /uploads/... et des instructions pour l’utiliser (cover, gallery, etc.), à utiliser dans l’heure (voir Nettoyage automatique).
- DELETE /api/uploads/images: supprimer une ou plusieurs images (rôle: owner ou admin). Accepte des noms de fichiers ou des URLs; nettoie les références en base.

## Upload & suppression d’images
- Dossier public: public/uploads (servi statiquement par Express)
- Upload (multipart/form-data): champ file obligatoire (un seul fichier). Champs optionnels: purpose (property-cover | property-picture | user-picture | other), property_id (validation d’existence); 5 champs texte max, 1 Ko chacun.
- Réponse: url, filename, size, mimetype, purpose, instructions pour l’usage suivant. Utilisez l’URL dans l’heure (bien ou photo de profil), sinon l’image est supprimée.
- Nettoyage automatique: au démarrage puis toutes les heures, les images de public/uploads de plus d’1 heure qu’aucun bien (cover, pictures) ni utilisateur (picture) n’utilise (comparées par nom de fichier) sont supprimées (formulaire qui a échoué, photo de profil remplacée).
- Suppression: DELETE /api/uploads/images accepte dans le body JSON filename, filenames[], url, urls[] (ou équivalents en query). Sécurisé contre la traversée de chemins.

## Exemples rapides (curl)
Inscription (crée le compte et renvoie un token):
- curl -s -X POST http://localhost:3000/auth/register -H "Content-Type: application/json" -d '{"name":"Alice Martin","email":"alice@example.com","password":"secret123"}'

Authentification (login, avec le compte créé ci-dessus):
- curl -s -X POST http://localhost:3000/auth/login -H "Content-Type: application/json" -d '{"email":"alice@example.com","password":"secret123"}'

Uploader une image (nécessite un token):
- curl -s -X POST http://localhost:3000/api/uploads/image \
  -H "Authorization: Bearer $TOKEN" \
  -F file=@/chemin/vers/image.jpg \
  -F purpose=property-cover \
  -F property_id=chez-alice

Supprimer des images (par URL):
- curl -s -X DELETE http://localhost:3000/api/uploads/images \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"urls":["/uploads/1692971234-a1b2c3d4.jpg","/uploads/1692971299-ffeedd.png"]}'

Créer une propriété (utilisateur connecté; cover = URL renvoyée par l’upload):
- curl -s -X POST http://localhost:3000/api/properties \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Charmant Studio","description":"Studio calme près du centre.","location":"Lyon (69001)","cover":"/uploads/1692971234-a1b2c3d4.jpg","price_per_night":95}'

Envoyer un message à l’utilisateur 1:
- curl -s -X POST http://localhost:3000/api/messages/1 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"content":"Bonjour, le logement est-il libre en juin ?"}'

## Dépannage (FAQ)
- 401 authentication required: ajoutez l’en-tête Authorization: Bearer <token> (obtenu via /auth/login).
- 403 insufficient role / forbidden: l’utilisateur connecté n’a pas le rôle requis (owner/admin) ou n’est pas autorisé sur la ressource (self-or-admin requis).
- 409 duplicate/UNIQUE: tentative de création d’un enregistrement avec un id/valeur unique déjà existant.
- Upload non disponible: assurez-vous que la dépendance multer est installée (elle l’est par défaut via package.json) et que vous envoyez bien un champ file.
- Port déjà utilisé: changez PORT ou libérez le port.
- Repartir de zéro: stoppez le serveur, supprimez data/kasa.sqlite3, relancez (recréation du schéma et seed depuis data/properties.json si disponible).
