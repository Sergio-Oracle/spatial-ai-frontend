import { LM, type Landmark, type Pose } from "./types";

const dist = (a: Landmark, b: Landmark, aspect: number) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

/**
 * Un doigt est tendu quand son bout est plus loin du poignet que son articulation médiane.
 * Le test se fait en distances au poignet : il ne dépend pas de l'orientation de la main.
 */
function extended(lm: Landmark[], tip: number, pip: number, aspect: number): boolean {
  return dist(lm[tip], lm[LM.WRIST], aspect) > dist(lm[pip], lm[LM.WRIST], aspect) * 1.08;
}

export interface Fingers {
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}

/** Quatre doigts hors pouce : le pouce, trop variable d'une main à l'autre, n'entre pas dans les poses. */
export function fingers(lm: Landmark[], aspect: number): Fingers {
  return {
    index: extended(lm, LM.INDEX_TIP, LM.INDEX_PIP, aspect),
    middle: extended(lm, LM.MIDDLE_TIP, LM.MIDDLE_PIP, aspect),
    ring: extended(lm, LM.RING_TIP, LM.RING_PIP, aspect),
    pinky: extended(lm, LM.PINKY_TIP, LM.PINKY_PIP, aspect),
  };
}

/** Pose instantanée (non stabilisée). Le pincement est décidé ailleurs, avec son hystérésis. */
export function classifyPose(lm: Landmark[], aspect: number, pinching: boolean): Pose {
  if (pinching) return "pinch";
  const f = fingers(lm, aspect);
  const n = Number(f.index) + Number(f.middle) + Number(f.ring) + Number(f.pinky);
  if (n === 4) return "open_palm";
  if (n === 0) return "fist";
  if (f.index && n === 1) return "point";
  return "other";
}
