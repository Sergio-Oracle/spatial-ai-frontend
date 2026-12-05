import { describe, expect, it } from "vitest";
import { boxFromPoints, Calibrator, DEFAULT_BOX, isValidBox, parseStoredBox } from "./calibration";
import { GestureEngine, type HandFrame, type Landmark } from "./index";

describe("boxFromPoints", () => {
  it("accepte les deux points dans n'importe quel ordre", () => {
    const a = { x: 0.2, y: 0.15 };
    const b = { x: 0.8, y: 0.7 };
    expect(boxFromPoints(a, b)).toEqual({ x0: 0.2, x1: 0.8, y0: 0.15, y1: 0.7 });
    expect(boxFromPoints(b, a)).toEqual({ x0: 0.2, x1: 0.8, y0: 0.15, y1: 0.7 });
    expect(boxFromPoints({ x: 0.2, y: 0.7 }, { x: 0.8, y: 0.15 })).toEqual({ x0: 0.2, x1: 0.8, y0: 0.15, y1: 0.7 });
  });
  it("refuse une zone trop petite (deux pincements au même endroit)", () => {
    expect(boxFromPoints({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 })).toBeNull();
    expect(boxFromPoints({ x: 0.4, y: 0.3 }, { x: 0.55, y: 0.6 })).toBeNull(); // largeur 0.15 < 0.2
    expect(boxFromPoints({ x: 0.2, y: 0.4 }, { x: 0.8, y: 0.5 })).toBeNull(); // hauteur 0.1 < 0.15
  });
  it("ramène dans l'image les points qui en sortent", () => {
    expect(boxFromPoints({ x: -0.3, y: -1 }, { x: 1.4, y: 2 })).toEqual({ x0: 0, x1: 1, y0: 0, y1: 1 });
  });
  it("refuse NaN et Infinity", () => {
    expect(boxFromPoints({ x: NaN, y: 0.2 }, { x: 0.8, y: 0.7 })).toBeNull();
  });
});

describe("parseStoredBox (stockage du navigateur = entrée non fiable)", () => {
  const good = { x0: 0.1, x1: 0.9, y0: 0.1, y1: 0.8 };
  it("relit une zone valide", () => expect(parseStoredBox(JSON.stringify(good))).toEqual(good));
  it.each([
    ["null", null],
    ["vide", ""],
    ["pas du JSON", "{x0:"],
    ["tableau", "[1,2,3,4]"],
    ["chaînes", JSON.stringify({ x0: "0.1", x1: "0.9", y0: "0.1", y1: "0.8" })],
    ["hors de l'image", JSON.stringify({ x0: -0.5, x1: 0.9, y0: 0.1, y1: 0.8 })],
    ["inversée", JSON.stringify({ x0: 0.9, x1: 0.1, y0: 0.1, y1: 0.8 })],
    ["trop petite", JSON.stringify({ x0: 0.5, x1: 0.55, y0: 0.5, y1: 0.55 })],
    ["champ manquant", JSON.stringify({ x0: 0.1, x1: 0.9 })],
    ["démesurée", JSON.stringify({ x0: 0.1, x1: 0.9, y0: 0.1, y1: 0.8, junk: "x".repeat(1000) })],
  ])("refuse : %s", (_n, input) => expect(parseStoredBox(input as string | null)).toBeNull());
  it("isValidBox refuse null et les non-objets", () => {
    expect(isValidBox(null)).toBe(false);
    expect(isValidBox(42)).toBe(false);
    expect(isValidBox(DEFAULT_BOX)).toBe(true);
  });
});

/** Main pincée dont le milieu pouce/index est en (cx, cy). */
const pinched = (cx: number, cy: number): HandFrame => {
  const lm: Landmark[] = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  lm[0] = { x: cx, y: cy + 0.4, z: 0 };
  lm[9] = { x: cx, y: cy + 0.2, z: 0 };
  lm[4] = { x: cx - 0.01, y: cy, z: 0 };
  lm[8] = { x: cx + 0.01, y: cy, z: 0 };
  return { hand: "Right", landmarks: lm, score: 0.95 };
};
const run = (eng: GestureEngine, cx: number, cy: number, n = 40) => {
  let last;
  for (let i = 0; i < n; i++) for (const e of eng.update([pinched(cx, cy)], 33 * (i + 1), 1)) last = e;
  return last!;
};

describe("moteur : zone réglable", () => {
  it("la zone détermine où le curseur arrive : le coin de la zone atteint le bord de l'écran", () => {
    const eng = new GestureEngine();
    eng.setBox({ x0: 0.3, x1: 0.7, y0: 0.2, y1: 0.6 });
    const e = run(eng, 0.3, 0.2); // coin haut-gauche de la zone, côté caméra
    expect(e.x).toBeCloseTo(1, 1); // miroir : bord gauche caméra = bord droit écran
    expect(e.y).toBeCloseTo(0, 1);
    const f = run(new (class extends GestureEngine {})(), 0.5, 0.4);
    expect(f.x).toBeCloseTo(0.5, 1);
  });
  it("une même position de main donne un curseur différent selon la zone", () => {
    const wide = new GestureEngine();
    const narrow = new GestureEngine();
    narrow.setBox({ x0: 0.4, x1: 0.6, y0: 0.3, y1: 0.5 });
    const a = run(wide, 0.55, 0.45);
    const b = run(narrow, 0.55, 0.45);
    expect(Math.abs(b.x - 0.5)).toBeGreaterThan(Math.abs(a.x - 0.5)); // zone étroite : plus sensible
  });
  it("refuse une zone invalide sans changer la zone en cours", () => {
    const eng = new GestureEngine();
    const before = { ...eng.getBox() };
    expect(() => eng.setBox({ x0: 0.5, x1: 0.5, y0: 0.1, y1: 0.8 })).toThrow();
    expect(eng.getBox()).toEqual(before);
  });
  it("ne modifie jamais les valeurs par défaut partagées", () => {
    const a = new GestureEngine();
    a.setBox({ x0: 0.3, x1: 0.7, y0: 0.2, y1: 0.6 });
    expect(new GestureEngine().getBox()).toEqual(DEFAULT_BOX);
    expect(DEFAULT_BOX).toEqual({ x0: 0.12, x1: 0.88, y0: 0.1, y1: 0.8 });
  });
  it("getBox renvoie une copie : la modifier ne change pas le moteur", () => {
    const eng = new GestureEngine();
    eng.getBox().x0 = 0.99;
    expect(eng.getBox().x0).toBe(DEFAULT_BOX.x0);
  });
  it("les événements portent la position brute de la caméra (pour calibrer)", () => {
    const e = run(new GestureEngine(), 0.37, 0.52, 5);
    expect(e.raw!.x).toBeCloseTo(0.37, 2);
    expect(e.raw!.y).toBeCloseTo(0.52, 2);
  });
});

describe("Calibrator (deux pincements)", () => {
  it("inactif : ignore tout", () => {
    const c = new Calibrator();
    expect(c.step).toBe(0);
    expect(c.pinch({ x: 0.3, y: 0.3 })).toEqual({ kind: "ignored" });
  });
  it("deux coins valides donnent la zone et terminent", () => {
    const c = new Calibrator();
    c.start();
    expect(c.step).toBe(1);
    expect(c.pinch({ x: 0.8, y: 0.7 })).toEqual({ kind: "first" });
    expect(c.step).toBe(2);
    expect(c.firstCorner).toEqual({ x: 0.8, y: 0.7 });
    expect(c.pinch({ x: 0.2, y: 0.15 })).toEqual({ kind: "done", box: { x0: 0.2, x1: 0.8, y0: 0.15, y1: 0.7 } });
    expect(c.active).toBe(false);
  });
  it("deux pincements au même endroit : refus, on repart du premier coin, toujours en calibration", () => {
    const c = new Calibrator();
    c.start();
    c.pinch({ x: 0.5, y: 0.5 });
    expect(c.pinch({ x: 0.5, y: 0.5 })).toEqual({ kind: "too-small" });
    expect(c.step).toBe(1);
    expect(c.active).toBe(true);
  });
  it("annuler remet à zéro", () => {
    const c = new Calibrator();
    c.start();
    c.pinch({ x: 0.5, y: 0.5 });
    c.cancel();
    expect(c.step).toBe(0);
    expect(c.firstCorner).toBeNull();
    c.start();
    expect(c.step).toBe(1); // le premier coin d'avant n'a pas survécu
  });
  it("ignore une position absente ou non numérique", () => {
    const c = new Calibrator();
    c.start();
    expect(c.pinch(undefined)).toEqual({ kind: "ignored" });
    expect(c.pinch({ x: NaN, y: 0.2 })).toEqual({ kind: "ignored" });
    expect(c.step).toBe(1);
  });
  it("firstCorner renvoie une copie", () => {
    const c = new Calibrator();
    c.start();
    c.pinch({ x: 0.3, y: 0.3 });
    c.firstCorner!.x = 0.99;
    expect(c.firstCorner!.x).toBe(0.3);
  });
});
