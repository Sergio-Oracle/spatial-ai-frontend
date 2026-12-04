/** Point normalisé renvoyé par MediaPipe (x, y dans [0,1], z relatif au poignet). */
export interface Landmark {
  x: number;
  y: number;
  z: number;
}

/** Une main détectée sur une image vidéo. `landmarks` contient les 21 points. */
export interface HandFrame {
  /** Étiquette de latéralité telle que fournie par le détecteur. */
  hand: string;
  landmarks: Landmark[];
  score: number;
}

export type GestureEventType = "hand.move" | "pinch.start" | "pinch.move" | "pinch.end" | "hand.lost";

/** Événement normalisé : le moteur 3D ne dépend jamais de MediaPipe. */
export interface GestureEvent {
  type: GestureEventType;
  hand: string;
  /** Position du curseur, écran [0,1] x [0,1], origine en haut à gauche, miroir appliqué. */
  x: number;
  y: number;
  /** Profondeur relative estimée à partir de la taille apparente de la main (1 = taille de référence). */
  depth: number;
  confidence: number;
  timestamp: number;
}

/** Indices des points MediaPipe utilisés. */
export const LM = {
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
} as const;
