import { LM, type Landmark } from "./types";

/** Distance dans l'espace image, corrigée du rapport d'aspect (x est normalisé par la largeur, y par la hauteur). */
function dist(a: Landmark, b: Landmark, aspect: number): number {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/** Taille de référence de la main : poignet → base du majeur. Sert à normaliser les distances. */
export function handSize(lm: Landmark[], aspect: number): number {
  return dist(lm[LM.WRIST], lm[LM.MIDDLE_MCP], aspect);
}

/**
 * Rapport de pincement : écart pouce-index divisé par la taille de la main.
 * ~0.1-0.2 doigts joints, > 0.6 main ouverte. Indépendant de la distance à la caméra.
 */
export function pinchRatio(lm: Landmark[], aspect: number): number {
  const size = handSize(lm, aspect);
  if (size < 1e-6) return Number.POSITIVE_INFINITY;
  return dist(lm[LM.THUMB_TIP], lm[LM.INDEX_TIP], aspect) / size;
}

export interface PinchThresholds {
  /** En dessous : le pincement commence. */
  enter: number;
  /** Au-dessus : le pincement se termine. Doit être > enter (hystérésis). */
  exit: number;
}

export const DEFAULT_PINCH: PinchThresholds = { enter: 0.28, exit: 0.45 };

/** Hystérésis : évite le battement quand le ratio oscille autour d'un seuil unique. */
export function nextPinchState(wasPinching: boolean, ratio: number, th: PinchThresholds = DEFAULT_PINCH): boolean {
  return wasPinching ? ratio < th.exit : ratio < th.enter;
}
