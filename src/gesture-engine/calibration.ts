/** Zone de la caméra (fractions de l'image, repère de la caméra non miroité) qui commande tout l'écran. */
export interface ControlBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export const DEFAULT_BOX: ControlBox = { x0: 0.12, x1: 0.88, y0: 0.1, y1: 0.8 };

/** Taille minimale : en dessous, un millimètre de main ferait sauter le curseur de l'écran entier. */
export const MIN_WIDTH = 0.2;
export const MIN_HEIGHT = 0.15;

/** Tolérance d'arrondi : 0,6 − 0,4 vaut 0,19999999999999996 en flottant. */
const EPS = 1e-9;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function isValidBox(b: unknown): b is ControlBox {
  if (typeof b !== "object" || b === null) return false;
  const { x0, x1, y0, y1 } = b as Record<string, unknown>;
  return (
    [x0, x1, y0, y1].every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1) &&
    (x1 as number) - (x0 as number) >= MIN_WIDTH - EPS &&
    (y1 as number) - (y0 as number) >= MIN_HEIGHT - EPS
  );
}

/**
 * Zone définie par deux points pincés aux extrémités de la zone confortable (dans n'importe quel ordre).
 * Renvoie null si la zone est trop petite : l'utilisateur a probablement pincé deux fois au même endroit.
 */
export function boxFromPoints(a: { x: number; y: number }, b: { x: number; y: number }): ControlBox | null {
  const box = {
    x0: clamp01(Math.min(a.x, b.x)),
    x1: clamp01(Math.max(a.x, b.x)),
    y0: clamp01(Math.min(a.y, b.y)),
    y1: clamp01(Math.max(a.y, b.y)),
  };
  return isValidBox(box) ? box : null;
}

/** Relit une zone mémorisée (texte venant du stockage du navigateur : on ne lui fait pas confiance). */
export function parseStoredBox(text: string | null): ControlBox | null {
  if (!text || text.length > 500) return null;
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    const box = { x0: v?.x0, x1: v?.x1, y0: v?.y0, y1: v?.y1 };
    return isValidBox(box) ? box : null;
  } catch {
    return null;
  }
}

export type CalibrationResult =
  | { kind: "ignored" }
  | { kind: "first" } // premier coin pris, on attend le second
  | { kind: "done"; box: ControlBox }
  | { kind: "too-small" }; // zone refusée : on repart du premier coin

/**
 * Machine à états de la calibration : l'utilisateur pince deux fois, aux extrémités de la zone où il se sent à l'aise
 * (par exemple haut-gauche puis bas-droite, à la longueur de son bras). Pure : ne touche ni la caméra ni l'écran.
 */
export class Calibrator {
  private firstPoint: { x: number; y: number } | null = null;
  private running = false;

  get active(): boolean {
    return this.running;
  }

  /** 0 : inactive, 1 : attend le premier coin, 2 : attend le second. */
  get step(): 0 | 1 | 2 {
    return !this.running ? 0 : this.firstPoint ? 2 : 1;
  }

  /** Point déjà pris (pour le dessiner), sinon null. */
  get firstCorner(): { x: number; y: number } | null {
    return this.firstPoint ? { ...this.firstPoint } : null;
  }

  start(): void {
    this.running = true;
    this.firstPoint = null;
  }

  cancel(): void {
    this.running = false;
    this.firstPoint = null;
  }

  /** À appeler à chaque début de pincement, avec la position brute (image de la caméra). */
  pinch(raw: { x: number; y: number } | undefined): CalibrationResult {
    if (!this.running || !raw || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return { kind: "ignored" };
    if (!this.firstPoint) {
      this.firstPoint = { x: raw.x, y: raw.y };
      return { kind: "first" };
    }
    const box = boxFromPoints(this.firstPoint, raw);
    if (!box) {
      this.firstPoint = null;
      return { kind: "too-small" };
    }
    this.cancel();
    return { kind: "done", box };
  }
}
