import { OneEuroFilter } from "./oneEuro";
import { DEFAULT_PINCH, handSize, nextPinchState, pinchRatio, type PinchThresholds } from "./pinch";
import { LM, type GestureEvent, type HandFrame } from "./types";

export interface EngineOptions {
  pinch: PinchThresholds;
  /** Images consécutives en pincement avant de déclencher `pinch.start` (anti-parasites). */
  startFrames: number;
  /** Délai (ms) avant de considérer qu'une main disparue a lâché l'objet. */
  lostGraceMs: number;
  /** Zone de la caméra utilisée comme surface de contrôle (évite de tendre le bras jusqu'aux bords). */
  box: { x0: number; x1: number; y0: number; y1: number };
  /** Taille de main de référence (en hauteur d'image) pour la profondeur relative. */
  refHandSize: number;
}

export const DEFAULT_OPTIONS: EngineOptions = {
  pinch: DEFAULT_PINCH,
  startFrames: 2,
  lostGraceMs: 200,
  box: { x0: 0.12, x1: 0.88, y0: 0.1, y1: 0.8 },
  refHandSize: 0.2,
};

interface HandState {
  pinching: boolean;
  below: number;
  fx: OneEuroFilter;
  fy: OneEuroFilter;
  lastSeen: number;
  last: { x: number; y: number; depth: number; confidence: number };
}

export interface FrameDebug {
  hand: string;
  ratio: number;
  pinching: boolean;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Transforme les points de main en événements de pincement stables.
 * Aucune dépendance au rendu 3D ni à MediaPipe : seulement des points en entrée.
 */
export class GestureEngine {
  private readonly hands = new Map<string, HandState>();
  readonly debug: FrameDebug[] = [];

  constructor(private readonly opt: EngineOptions = DEFAULT_OPTIONS) {}

  /** `aspect` = largeur / hauteur de l'image vidéo. `t` en ms. */
  update(frames: HandFrame[], t: number, aspect: number): GestureEvent[] {
    const events: GestureEvent[] = [];
    this.debug.length = 0;
    const seen = new Set<string>();

    for (const f of frames) {
      seen.add(f.hand);
      const lm = f.landmarks;
      const st = this.stateFor(f.hand, t);
      st.lastSeen = t;

      const ratio = pinchRatio(lm, aspect);
      const raw = nextPinchState(st.pinching, ratio, this.opt.pinch);
      st.below = raw ? st.below + 1 : 0;

      const thumb = lm[LM.THUMB_TIP];
      const index = lm[LM.INDEX_TIP];
      const cx = (thumb.x + index.x) / 2;
      const cy = (thumb.y + index.y) / 2;
      const { x0, x1, y0, y1 } = this.opt.box;
      const sx = 1 - clamp01((cx - x0) / (x1 - x0)); // miroir : comme un reflet
      const sy = clamp01((cy - y0) / (y1 - y0));
      const x = st.fx.filter(sx, t);
      const y = st.fy.filter(sy, t);
      const size = handSize(lm, aspect);
      const depth = size > 1e-6 ? this.opt.refHandSize / size : 1;
      st.last = { x, y, depth, confidence: f.score };

      const base = { hand: f.hand, x, y, depth, confidence: f.score, timestamp: t };
      if (!st.pinching && raw && st.below >= this.opt.startFrames) {
        st.pinching = true;
        events.push({ type: "pinch.start", ...base });
      } else if (st.pinching && !raw) {
        st.pinching = false;
        events.push({ type: "pinch.end", ...base });
      } else if (st.pinching) {
        events.push({ type: "pinch.move", ...base });
      } else {
        events.push({ type: "hand.move", ...base });
      }
      this.debug.push({ hand: f.hand, ratio, pinching: st.pinching });
    }

    // Mains disparues : relâche après le délai de grâce, puis oublie la main.
    for (const [hand, st] of this.hands) {
      if (seen.has(hand) || t - st.lastSeen < this.opt.lostGraceMs) continue;
      const base = { hand, ...st.last, timestamp: t };
      if (st.pinching) events.push({ type: "pinch.end", ...base });
      events.push({ type: "hand.lost", ...base });
      this.hands.delete(hand);
    }
    return events;
  }

  private stateFor(hand: string, t: number): HandState {
    let st = this.hands.get(hand);
    if (!st) {
      st = {
        pinching: false,
        below: 0,
        fx: new OneEuroFilter(),
        fy: new OneEuroFilter(),
        lastSeen: t,
        last: { x: 0.5, y: 0.5, depth: 1, confidence: 0 },
      };
      this.hands.set(hand, st);
    }
    return st;
  }
}
