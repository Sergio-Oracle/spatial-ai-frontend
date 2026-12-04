# SPATIAL AI — frontend

Interface spatiale pilotée par les mains : gestes (MediaPipe), scène 3D (Three.js), multi-écrans, hologrammes.
Projet de l'Université Numérique Cheikh Hamidou Kane. Dépôt compagnon : `spatial-ai-backend`.

**Licence : [MIT](LICENSE)** — logiciel libre : chacun peut utiliser, modifier et redistribuer ce code, y compris commercialement.

## État : phase 1 (en cours)

- **Phase 0 (validée)** : pincer le cube avec une main et le déplacer.
- **Phase 1, lot 1** : deux mains pincées sur le cube = agrandir/réduire (écartement) et tourner (angle entre les mains) ; poses stabilisées (paume ouverte, poing, index pointé) ; poing tenu 0,6 s = réinitialiser le cube.
- À venir : balayage (changer de diapositive), calibration de la zone de contrôle, cas d'usage « cours piloté par gestes ».

Le HUD affiche les FPS, le temps d'inférence, la latence image→rendu et le mode de calcul. Cibles : ≥ 25 FPS, < 100 ms.

La vidéo ne quitte jamais le navigateur ; le modèle et le WASM sont servis localement (aucun CDN).

## Lancer

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # tests du moteur gestuel
npm run build
```

La caméra n'est autorisée que sur `https` ou `http://localhost`. Si le serveur de dev tourne sur une autre machine :

```bash
ssh -L 5173:localhost:5173 utilisateur@serveur   # puis ouvrir http://localhost:5173 sur ton poste
```

L'inférence s'exécute dans **ton** navigateur : les mesures reflètent donc ton matériel, pas celui du serveur.

## Comparer les réglages

Le HUD indique le mode de calcul (GPU ou CPU) et la résolution réelle de la caméra. Par l'adresse :
`?res=360|480|720` (caméra) et `?delegate=cpu|gpu` (MediaPipe), par exemple `https://…/?res=480&delegate=gpu`.

## Aperçu HTTPS sur un VPS

La caméra exige HTTPS. `scripts/serve-static.mjs` sert la build (`dist/`) en HTTPS, lecture seule, sans dépendance :

```bash
npm run build
CERT=cert.pem KEY=key.pem ROOT=dist PORT=8443 node scripts/serve-static.mjs
```

Avec un certificat auto-signé, le navigateur affiche un avertissement à accepter une fois. Le certificat et sa clé ne sont jamais dans le dépôt.

## Structure

- `src/gesture-engine/` — points de main → événements (`pinch.*`, `hand.move`, `hand.lost`, `pose.change`, `two.start/move/end`). Indépendant du rendu et de MediaPipe. Pincement normalisé par la taille de la main, hystérésis, filtre One Euro, anti-parasites, délai de grâce.
- `src/three/` — scène et objets.
- `src/main.ts` — caméra, MediaPipe, mesures.
- `scripts/setup-assets.mjs` — (lancé par `npm install`) copie le WASM et télécharge le modèle `hand_landmarker.task` dans `public/` ; modèle MediaPipe Hand Landmarker (Google, licence Apache-2.0).

## Composants tiers

Three.js (MIT) et MediaPipe Tasks Vision (Apache-2.0) sont installés par npm. Le modèle `hand_landmarker.task` (Google, Apache-2.0) n'est pas redistribué dans ce dépôt : `npm install` le télécharge.
