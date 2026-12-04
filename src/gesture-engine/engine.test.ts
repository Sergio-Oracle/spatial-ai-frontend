import { describe, expect, it } from "vitest";
import { GestureEngine, nextPinchState, OneEuroFilter, pinchRatio, type HandFrame, type Landmark } from "./index";

/** Construit une main synthétique : poignet (0.5,0.8), base du majeur 0.2 plus haut, pouce/index écartés de `gap`. */
function hand(gap: number, cx = 0.5, cy = 0.4, label = "Right"): HandFrame {
  const lm: Landmark[] = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  lm[0] = { x: cx, y: cy + 0.4, z: 0 };
  lm[9] = { x: cx, y: cy + 0.2, z: 0 };
  lm[4] = { x: cx - gap / 2, y: cy, z: 0 };
  lm[8] = { x: cx + gap / 2, y: cy, z: 0 };
  return { hand: label, landmarks: lm, score: 0.95 };
}

describe("pinchRatio", () => {
  it("ne dépend pas de la distance à la caméra", () => {
    const near = pinchRatio(hand(0.04).landmarks, 1);
    // même main vue deux fois plus loin : toutes les distances divisées par 2
    const far = hand(0.04);
    far.landmarks.forEach((p) => ((p.x = 0.5 + (p.x - 0.5) / 2), (p.y = 0.5 + (p.y - 0.5) / 2)));
    expect(pinchRatio(far.landmarks, 1)).toBeCloseTo(near, 6);
  });
  it("corrige le rapport d'aspect", () => {
    const sq = pinchRatio(hand(0.1).landmarks, 1);
    const wide = pinchRatio(hand(0.1).landmarks, 16 / 9);
    expect(wide).not.toBeCloseTo(sq, 2);
  });
});

describe("hystérésis", () => {
  it("ne bascule pas entre les deux seuils", () => {
    expect(nextPinchState(false, 0.35)).toBe(false);
    expect(nextPinchState(true, 0.35)).toBe(true);
    expect(nextPinchState(true, 0.5)).toBe(false);
    expect(nextPinchState(false, 0.2)).toBe(true);
  });
});

describe("OneEuroFilter", () => {
  it("lisse un tremblement mais suit un vrai mouvement", () => {
    const f = new OneEuroFilter();
    let t = 0;
    const jitter: number[] = [];
    for (let i = 0; i < 60; i++) jitter.push(f.filter(0.5 + (i % 2 ? 0.004 : -0.004), (t += 33)));
    const spread = Math.max(...jitter.slice(30)) - Math.min(...jitter.slice(30));
    expect(spread).toBeLessThan(0.008);
    let v = 0;
    for (let i = 0; i < 30; i++) v = f.filter(0.5 + i * 0.02, (t += 33));
    expect(v).toBeGreaterThan(0.9);
  });
});

describe("GestureEngine", () => {
  const run = (frames: HandFrame[][], step = 33) => {
    const eng = new GestureEngine();
    const out: string[] = [];
    let t = 0;
    for (const fr of frames) {
      for (const e of eng.update(fr, (t += step), 1)) if (e.type !== "hand.move") out.push(e.type);
    }
    return { out, eng, t };
  };

  it("déclenche start après 2 images, move, puis end", () => {
    const { out } = run([
      [hand(0.2)],
      [hand(0.03)], // 1re image pincée : pas encore de start
      [hand(0.03)], // 2e : start
      [hand(0.03)], // move
      [hand(0.2)], // ouverte : end
    ]);
    expect(out).toEqual(["pinch.start", "pinch.move", "pinch.end"]);
  });

  it("ignore un pincement d'une seule image (parasite)", () => {
    const { out } = run([[hand(0.2)], [hand(0.03)], [hand(0.2)], [hand(0.2)]]);
    expect(out).toEqual([]);
  });

  it("relâche si la main disparaît pendant un pincement, après le délai de grâce", () => {
    const eng = new GestureEngine();
    let t = 0;
    const out: string[] = [];
    for (const g of [0.03, 0.03, 0.03]) eng.update([hand(g)], (t += 33), 1).forEach((e) => e.type !== "hand.move" && out.push(e.type));
    eng.update([], (t += 100), 1).forEach((e) => out.push(e.type)); // < 200 ms : on attend
    expect(out).toEqual(["pinch.start", "pinch.move"]);
    eng.update([], (t += 150), 1).forEach((e) => out.push(e.type)); // > 200 ms
    expect(out).toEqual(["pinch.start", "pinch.move", "pinch.end", "hand.lost"]);
  });

  it("applique le miroir : main à gauche de l'image → curseur à droite de l'écran", () => {
    const eng = new GestureEngine();
    const ev = [0.03, 0.03].flatMap((g, i) => eng.update([hand(g, 0.25)], 33 * (i + 1), 1));
    expect(ev[0].x).toBeGreaterThan(0.5);
  });

  it("suit deux mains indépendamment", () => {
    const eng = new GestureEngine();
    const out: string[] = [];
    for (let i = 0; i < 3; i++)
      eng.update([hand(0.03, 0.3, 0.4, "Left"), hand(0.2, 0.7, 0.4, "Right")], 33 * (i + 1), 1).forEach((e) =>
        e.type !== "hand.move" && out.push(`${e.hand}:${e.type}`),
      );
    expect(out).toEqual(["Left:pinch.start", "Left:pinch.move"]);
  });

  it("émet hand.move pour une main ouverte, sans pincement", () => {
    const eng = new GestureEngine();
    const ev = eng.update([hand(0.2)], 33, 1);
    expect(ev.map((e) => e.type)).toEqual(["hand.move"]);
  });
});
