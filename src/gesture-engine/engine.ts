import { DEFAULT_BOX, isValidBox, type ControlBox } from "./calibration";
import { OneEuroFilter } from "./oneEuro";
import { DEFAULT_PINCH, handSize, nextPinchState, pinchRatio, type PinchThresholds } from "./pinch";
import { classifyPose } from "./pose";
import { LM, type GestureEvent, type HandFrame, type Pose } from "./types";

export interface EngineOptions {
  pinch: PinchThresholds;
  /** Images consécutives en pincement avant de déclencher `pinch.start` (anti-parasites). */
  startFrames: number;
  /** Images consécutives identiques avant de changer de pose (anti-clignotement). */
  poseFrames: number;
  /** Délai (ms) avant de considérer qu'une main disparue a lâché l'objet. */
  lostGraceMs: number;
  /** Zone de la caméra utilisée comme surface de contrôle (évite de tendre le bras jusqu'aux bords). Modifiable à chaud : voir `setBox`. */
  box: ControlBox;
  /** Taille de main de référence (en hauteur d'image) pour la profondeur relative. */
  refHandSize: number;
  /** Bornes du facteur d'échelle à deux mains. */
  scaleRange: [number, number];
  /** Balayage : fenêtre de temps (ms), course minimale (fraction de la largeur de la zone de contrôle), délai entre deux balayages (ms). */
  swipe: { windowMs: number; minTravel: number; cooldownMs: number };
  /** Délai (ms) après la fin d'un pincement avant qu'un index pointé soit pris en compte : la main relâchée passe par des formes voisines. */
  pointCooldownMs: number;
}

export const DEFAULT_OPTIONS: EngineOptions = {
  pinch: DEFAULT_PINCH,
  startFrames: 2,
  poseFrames: 5,
  lostGraceMs: 200,
  box: DEFAULT_BOX,
  refHandSize: 0.2,
  scaleRange: [0.25, 4],
  swipe: { windowMs: 350, minTravel: 0.4, cooldownMs: 800 },
  pointCooldownMs: 400,
};

interface HandState {
  pinching: boolean;
  below: number;
  pose: Pose;
  poseCand: Pose;
  poseCount: number;
  fx: OneEuroFilter;
  fy: OneEuroFilter;
  /** Filtres du bout de l'index (curseur quand la main pointe). */
  tx: OneEuroFilter;
  ty: OneEuroFilter;
  pointing: boolean;
  lastPinchEnd: number;
  /** Positions récentes du centre de la paume, uniquement tant que la main reste ouverte. */
  palm: Array<{ t: number; x: number; y: number }>;
  lastSwipe: number;
  lastSeen: number;
  last: { x: number; y: number; depth: number; confidence: number };
}

interface TwoState {
  hands: [string, string];
  d0: number;
  prevAngle: number;
  rotation: number;
}

export interface FrameDebug {
  hand: string;
  ratio: number;
  pinching: boolean;
  pose: Pose;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Ramène un angle dans ]-π, π]. */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Transforme les points de main en événements stables : pincement, poses, geste à deux mains.
 * Aucune dépendance au rendu 3D ni à MediaPipe : seulement des points en entrée.
 */
export class GestureEngine {
  private readonly hands = new Map<string, HandState>();
  private two: TwoState | null = null;
  private aspect = 1;
  readonly debug: FrameDebug[] = [];
  /** Copie propre à ce moteur : les valeurs par défaut partagées ne sont jamais modifiées. */
  private box: ControlBox;

  constructor(private readonly opt: EngineOptions = DEFAULT_OPTIONS) {
    this.box = { ...opt.box };
  }

  /** Change la zone de contrôle (calibration). Refuse une zone invalide ou trop petite, sans rien changer. */
  setBox(box: ControlBox): void {
    if (!isValidBox(box)) throw new Error("zone de contrôle invalide ou trop petite");
    this.box = { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1 };
  }

  /** Copie de la zone en cours. */
  getBox(): ControlBox {
    return { ...this.box };
  }

  /** `aspect` = largeur / hauteur de l'image vidéo. `t` en ms. */
  update(frames: HandFrame[], t: number, aspect: number): GestureEvent[] {
    this.aspect = aspect;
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
      const { x0, x1, y0, y1 } = this.box;
      const sx = 1 - clamp01((cx - x0) / (x1 - x0)); // miroir : comme un reflet
      const sy = clamp01((cy - y0) / (y1 - y0));
      const x = st.fx.filter(sx, t);
      const y = st.fy.filter(sy, t);
      const size = handSize(lm, aspect);
      const depth = size > 1e-6 ? this.opt.refHandSize / size : 1;
      st.last = { x, y, depth, confidence: f.score };

      // Bout de l'index : curseur de pointage. Filtré à chaque image pour rester continu quand on bascule d'un mode à l'autre.
      const tip = lm[LM.INDEX_TIP];
      const tipX = st.tx.filter(1 - clamp01((tip.x - x0) / (x1 - x0)), t);
      const tipY = st.ty.filter(clamp01((tip.y - y0) / (y1 - y0)), t);

      const base = { hand: f.hand, x, y, depth, confidence: f.score, timestamp: t, raw: { x: cx, y: cy } };
      let idle = false;
      if (!st.pinching && raw && st.below >= this.opt.startFrames) {
        st.pinching = true;
        events.push({ type: "pinch.start", ...base });
      } else if (st.pinching && !raw) {
        st.pinching = false;
        st.lastPinchEnd = t;
        events.push({ type: "pinch.end", ...base });
      } else if (st.pinching) {
        events.push({ type: "pinch.move", ...base });
      } else {
        idle = true;
      }

      // Pose stabilisée : ne change qu'après `poseFrames` images identiques.
      const cand = classifyPose(lm, aspect, st.pinching);
      if (cand === st.pose) {
        st.poseCand = cand;
        st.poseCount = 0;
      } else {
        if (cand !== st.poseCand) {
          st.poseCand = cand;
          st.poseCount = 0;
        }
        st.poseCount++;
        if (st.poseCount >= this.opt.poseFrames) {
          st.pose = cand;
          st.poseCount = 0;
          events.push({ type: "pose.change", ...base, pose: cand });
        }
      }

      // Main libre : index pointé (pose stabilisée, hors délai après un pincement) = pointage, sinon simple suivi de main.
      const pointBase = { ...base, x: tipX, y: tipY };
      if (idle && st.pose === "point" && t - st.lastPinchEnd >= this.opt.pointCooldownMs) {
        events.push({ type: st.pointing ? "point.move" : "point.start", ...pointBase });
        st.pointing = true;
      } else {
        if (st.pointing) {
          st.pointing = false;
          events.push({ type: "point.end", ...pointBase });
        }
        if (idle) events.push({ type: "hand.move", ...base });
      }

      // Balayage : paume ouverte qui traverse rapidement la zone de contrôle, surtout à l'horizontale.
      if (cand === "open_palm") {
        const pm = lm[LM.MIDDLE_MCP];
        st.palm.push({ t, x: 1 - clamp01((pm.x - x0) / (x1 - x0)), y: clamp01((pm.y - y0) / (y1 - y0)) });
        while (st.palm.length && t - st.palm[0].t > this.opt.swipe.windowMs) st.palm.shift();
        const swipe = this.detectSwipe(st, t);
        if (swipe) events.push({ type: swipe, ...base });
      } else {
        st.palm.length = 0;
      }
      this.debug.push({ hand: f.hand, ratio, pinching: st.pinching, pose: st.pose });
    }

    // Mains disparues : relâche après le délai de grâce, puis oublie la main.
    for (const [hand, st] of this.hands) {
      if (seen.has(hand) || t - st.lastSeen < this.opt.lostGraceMs) continue;
      const base = { hand, ...st.last, timestamp: t };
      if (st.pinching) events.push({ type: "pinch.end", ...base });
      if (st.pointing) events.push({ type: "point.end", ...base });
      events.push({ type: "hand.lost", ...base });
      this.hands.delete(hand);
    }

    this.updateTwoHands(events, t);
    return events;
  }

  private detectSwipe(st: HandState, t: number): "swipe.left" | "swipe.right" | null {
    const { minTravel, cooldownMs } = this.opt.swipe;
    if (st.palm.length < 3 || t - st.lastSwipe < cooldownMs) return null;
    const a = st.palm[0];
    const b = st.palm[st.palm.length - 1];
    const { x0, x1, y0, y1 } = this.box;
    const dx = b.x - a.x;
    // Course verticale en unités physiques, comparée à la course horizontale : on exige un geste franchement horizontal.
    const horiz = Math.abs(dx) * (x1 - x0) * this.aspect;
    const vert = Math.abs(b.y - a.y) * (y1 - y0);
    if (Math.abs(dx) < minTravel || vert > 0.6 * horiz) return null;
    st.lastSwipe = t;
    st.palm.length = 0;
    return dx > 0 ? "swipe.right" : "swipe.left";
  }

  /** Distance et angle entre les deux curseurs, en unités physiques (pas en fractions de boîte). */
  private geometry(a: HandState, b: HandState): { d: number; angle: number; cx: number; cy: number } {
    const { x0, x1, y0, y1 } = this.box;
    const dx = (b.last.x - a.last.x) * (x1 - x0) * this.aspect;
    const dy = (b.last.y - a.last.y) * (y1 - y0);
    return { d: Math.hypot(dx, dy), angle: Math.atan2(dy, dx), cx: (a.last.x + b.last.x) / 2, cy: (a.last.y + b.last.y) / 2 };
  }

  private updateTwoHands(events: GestureEvent[], t: number): void {
    const pinching = [...this.hands].filter(([, s]) => s.pinching).map(([h]) => h).sort();

    if (this.two) {
      const [ha, hb] = this.two.hands;
      const a = this.hands.get(ha);
      const b = this.hands.get(hb);
      if (!a || !b || !a.pinching || !b.pinching) {
        const ref = a ?? b;
        const g = a && b ? this.geometry(a, b) : { cx: ref?.last.x ?? 0.5, cy: ref?.last.y ?? 0.5, d: this.two.d0, angle: 0 };
        events.push({
          type: "two.end", hand: `${ha}+${hb}`, x: g.cx, y: g.cy, depth: 1, confidence: 1, timestamp: t,
          scale: clamp(g.d / this.two.d0, ...this.opt.scaleRange), rotation: this.two.rotation,
        });
        this.two = null;
        return;
      }
      const g = this.geometry(a, b);
      this.two.rotation += wrap(g.angle - this.two.prevAngle); // cumul continu, sans saut à ±π
      this.two.prevAngle = g.angle;
      events.push({
        type: "two.move", hand: `${ha}+${hb}`, x: g.cx, y: g.cy, depth: 1, confidence: Math.min(a.last.confidence, b.last.confidence),
        timestamp: t, scale: clamp(g.d / this.two.d0, ...this.opt.scaleRange), rotation: this.two.rotation,
      });
      return;
    }

    if (pinching.length >= 2) {
      const [ha, hb] = pinching;
      const g = this.geometry(this.hands.get(ha)!, this.hands.get(hb)!);
      if (g.d < 1e-3) return; // deux mains confondues : référence inutilisable
      this.two = { hands: [ha, hb], d0: g.d, prevAngle: g.angle, rotation: 0 };
      events.push({
        type: "two.start", hand: `${ha}+${hb}`, x: g.cx, y: g.cy, depth: 1, confidence: 1, timestamp: t, scale: 1, rotation: 0,
      });
    }
  }

  private stateFor(hand: string, t: number): HandState {
    let st = this.hands.get(hand);
    if (!st) {
      st = {
        pinching: false,
        below: 0,
        pose: "other",
        poseCand: "other",
        poseCount: 0,
        fx: new OneEuroFilter(),
        fy: new OneEuroFilter(),
        tx: new OneEuroFilter(),
        ty: new OneEuroFilter(),
        pointing: false,
        lastPinchEnd: -Infinity,
        palm: [],
        lastSwipe: -Infinity,
        lastSeen: t,
        last: { x: 0.5, y: 0.5, depth: 1, confidence: 0 },
      };
      this.hands.set(hand, st);
    }
    return st;
  }
}
