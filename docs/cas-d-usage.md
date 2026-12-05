# Laboratoires virtuels : couverture par discipline

SPATIAL AI ne code pas « un labo » : il fournit des **briques** que chaque discipline assemble.
Un labo = des objets (modèles 3D, documents) + des interactions (saisir, agrandir, tourner, changer de page…) + plus tard des données.
Tout contenu est une donnée (un fichier), jamais du code propre à une discipline. Les fichiers restent dans le navigateur de l'utilisateur.

## Briques transverses

| Brique | État | Utile pour |
|---|---|---|
| Saisir / déplacer (une main) | fait | toutes |
| Agrandir, réduire, tourner à plat (deux mains) | fait | toutes |
| Balayage pour changer de page | fait | cours, procédures de TP |
| Document PDF comme objet 3D | fait | cours, énoncés, fiches de sécurité |
| Modèle 3D `.glb` (n'importe quel type d'objet) | fait (modèles légers) | toutes |
| Plusieurs objets en même temps | fait | toutes |
| Rotation 3D libre (orbite) d'un modèle, à l'index pointé | fait (à valider avec une vraie main) | chimie, archéologie, robotique, bâtiment |
| Étiquettes / annotations sur un point du modèle (création à la souris, export/import .json) | fait | toutes |
| Animations glTF, calques (afficher/masquer), transparence, coupe | à faire | robotique, bâtiment, anatomie des systèmes |
| Mesure (distance, angle) | à faire | archéologie, bâtiment, chimie |
| Gros modèles (> 200 Mo) : compression Draco/Meshopt/KTX2, niveaux de détail | à faire | archéologie, bâtiment |
| Paramètres réglables par geste (curseur virtuel) | à faire | physique, télécoms |
| Données temps réel (WebSocket) | à faire (backend) | réseaux, robotique, télécoms |
| Multi-écrans | prévu (phase 3) | toutes |
| Hologramme (aspect, puis relief avec suivi de tête) | prévu (phase 4) | toutes |

## Par discipline

| Discipline | Objets typiques | Source → format | Ce qui manque en plus |
|---|---|---|---|
| Physique | maquettes d'expériences, circuits, vecteurs de forces | Blender, CAD → glTF | paramètres par geste, graphiques en direct |
| Chimie | molécules, verrerie, structures cristallines | PDB/SDF/CIF → glTF (conversion externe ; un chargeur natif est possible) | sélection d'un atome, mesure de distances et d'angles |
| Archéologie | scans photogrammétriques, artefacts, sites, coupes | photogrammétrie → glTF/GLB | gros modèles, mesure, coupe stratigraphique, annotations |
| Informatique, réseaux | topologies, baies, serveurs | glTF + données de supervision | Digital Twin en lecture seule (phase 6), données temps réel |
| Robotique | robots, bras articulés | URDF → glTF | animations d'articulations, flux de capteurs (ex. ROS via WebSocket) |
| Télécoms | antennes, sites, couverture | glTF + cartes | diagrammes de rayonnement, paramètres, données temps réel |
| Bâtiment | maquettes de bâtiments | IFC (BIM) → glTF | gros modèles, calques par lot (structure, électricité…), coupe, mesure |

## Fichier d'annotations (implémenté, version 1)

Un enseignant prépare les étiquettes d'un modèle une fois, les exporte (« Exporter les notes ») et les redistribue ; un étudiant les applique en important le fichier (bouton ou glisser-déposer) après avoir ouvert le modèle du même nom. Les points sont dans le repère de l'objet : ils suivent ses déplacements, son échelle et ses rotations.

```json
{ "version": 1, "objets": [ { "nom": "octaedre", "annotations": [ { "point": [0, 1, 0], "texte": "Sommet" } ] } ] }
```

Le fichier est traité comme une entrée non fiable : 1 Mo maximum, types et nombres vérifiés, texte nettoyé et limité à 120 caractères, affiché dans un canvas (jamais en HTML).

## Proposition de manifeste de scène (non implémentée)

Pour qu'un enseignant décrive un labo sans programmer, une scène sera un fichier de données :

```json
{
  "titre": "TP : circuit RC",
  "objets": [
    { "fichier": "circuit.glb", "position": [0, 0, 0], "echelle": 1,
      "annotations": [{ "point": [0.4, 0.1, 0], "texte": "Condensateur C1" }] },
    { "fichier": "fiche-securite.pdf", "position": [3, 0, 0] }
  ]
}
```

## Principes

- **Simulation ≠ manipulation réelle** : un labo virtuel affiche et simule ; il ne pilote jamais un équipement réel sans autorisation explicite.
- **Licences** : vérifier la licence de chaque modèle 3D et de chaque document avant de le partager.
- **Ordre proposé** pour la suite : calques/animations/coupe → mesure → gros modèles → paramètres → temps réel.
