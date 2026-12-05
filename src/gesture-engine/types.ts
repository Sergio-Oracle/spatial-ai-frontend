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

export type GestureEventType =
  | "hand.move"
  | "hand.lost"
  | "pinch.start"
  | "pinch.move"
  | "pinch.end"
  | "pose.change"
  | "point.start"
  | "point.move"
  | "point.end"
  | "swipe.left"
  | "swipe.right"
  | "two.start"
  | "two.move"
  | "two.end";

/** Pose statique d'une main. `pinch` a priorité sur les autres. */
export type Pose = "open_palm" | "fist" | "point" | "pinch" | "other";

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
  /** Position brute du milieu pouce/index dans l'image de la caméra (non miroitée, non filtrée), pour la calibration. */
  raw?: { x: number; y: number };
  /** `pose.change` : la nouvelle pose stabilisée. */
  pose?: Pose;
  /** `two.*` : facteur d'échelle relatif au début du geste à deux mains (1 = inchangé). */
  scale?: number;
  /** `two.*` : rotation cumulée en radians depuis le début, positive dans le sens horaire à l'écran. */
  rotation?: number;
}

/** Indices des points MediaPipe utilisés. */
export const LM = {
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_TIP: 12,
  RING_PIP: 14,
  RING_TIP: 16,
  PINKY_PIP: 18,
  PINKY_TIP: 20,
} as const;
