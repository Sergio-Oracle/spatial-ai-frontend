import type * as THREE from "three";

export type ObjectState = "idle" | "hover" | "active";

/** Contenu à pages (diaporama, document…). */
export interface Pageable {
  readonly page: number;
  readonly count: number;
  next(): void;
  prev(): void;
}

/**
 * Tout ce qui vit dans la scène : cube de test, document PDF, modèle 3D de labo…
 * La scène sait saisir, déplacer, agrandir et faire tourner n'importe quel SceneObject ;
 * chaque type de contenu n'a qu'à fournir sa géométrie et son aspect.
 */
export interface SceneObject {
  readonly id: string;
  readonly name: string;
  readonly root: THREE.Object3D;
  /** Tourne doucement sur lui-même au repos, jusqu'à ce qu'on le touche (utile pour découvrir un modèle 3D). */
  readonly spins: boolean;
  /** Peut être pivoté dans tous les sens (index pointé). Faux pour un document : le texte doit rester lisible. */
  readonly orbitable: boolean;
  /** Accepte des étiquettes posées sur sa surface. Faux pour un document à pages : une étiquette ne dit pas sur quelle page elle est. */
  readonly annotatable: boolean;
  readonly pages?: Pageable;
  setState(state: ObjectState): void;
  dispose(): void;
}
