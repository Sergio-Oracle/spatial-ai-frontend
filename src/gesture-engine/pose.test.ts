import { describe, expect, it } from "vitest";
import { classifyPose, GestureEngine, type GestureEvent, type HandFrame, type Landmark } from "./index";

/** Main synthétique : `f` = [index, majeur, annulaire, auriculaire] tendus ou repliés. Pouce loin de l'index (pas de pincement). */
function posed(f: [boolean, boolean, boolean, boolean], cx = 0.5, cy = 0.4, label = "Right"): HandFrame {
  const lm: Landmark[] = Array.from({ length: 21 }, () => ({ x: cx, y: cy + 0.2, z: 0 }));
  lm[0] = { x: cx, y: cy + 0.4, z: 0 }; // poignet
  lm[9] = { x: cx, y: cy + 0.2, z: 0 }; // base du majeur : taille de main 0.2
  const cols: Array<[number, number, number]> = [
    [6, 8, -0.03], [10, 12, -0.01], [14, 16, 0.01], [18, 20, 0.03],
  ]; // [pip, tip, décalage x]
  cols.forEach(([pip, tip, dx], i) => {
    lm[pip] = { x: cx + dx, y: cy + 0.12, z: 0 };
    lm[tip] = { x: cx + dx, y: f[i] ? cy : cy + 0.2, z: 0 }; // tendu : plus loin du poignet que le pip
  });
  lm[4] = { x: cx - 0.15, y: cy + 0.2, z: 0 }; // pouce écarté
  return { hand: label, landmarks: lm, score: 0.95 };
}

describe("classifyPose", () => {
  it("reconnaît paume ouverte, poing, index pointé", () => {
    expect(classifyPose(posed([true, true, true, true]).landmarks, 1, false)).toBe("open_palm");
    expect(classifyPose(posed([false, false, false, false]).landmarks, 1, false)).toBe("fist");
    expect(classifyPose(posed([true, false, false, false]).landmarks, 1, false)).toBe("point");
    expect(classifyPose(posed([true, true, false, false]).landmarks, 1, false)).toBe("other");
  });
  it("le pincement a priorité", () => {
    expect(classifyPose(posed([true, true, true, true]).landmarks, 1, true)).toBe("pinch");
  });
  it("ne dépend pas de l'orientation de la main (main tournée de 90°)", () => {
    const h = posed([true, true, true, true]);
    h.landmarks.forEach((p) => {
      const x = p.x - 0.5;
      const y = p.y - 0.6;
      p.x = 0.5 - y;
      p.y = 0.6 + x;
    });
    expect(classifyPose(h.landmarks, 1, false)).toBe("open_palm");
  });
});

describe("pose stabilisée", () => {
  const poses = (frames: HandFrame[][]) => {
    const eng = new GestureEngine();
    const out: string[] = [];
    frames.forEach((fr, i) => eng.update(fr, 33 * (i + 1), 1).forEach((e) => e.type === "pose.change" && out.push(e.pose!)));
    return out;
  };
  const rep = (h: HandFrame, n: number) => Array.from({ length: n }, () => [h]);

  it("n'émet qu'après 5 images identiques", () => {
    expect(poses(rep(posed([true, true, true, true]), 4))).toEqual([]);
    expect(poses(rep(posed([true, true, true, true]), 5))).toEqual(["open_palm"]);
  });
  it("ignore un clignotement d'une image", () => {
    const open = posed([true, true, true, true]);
    const fist = posed([false, false, false, false]);
    expect(poses([...rep(open, 6), [fist], ...rep(open, 6)])).toEqual(["open_palm"]);
  });
  it("enchaîne paume → poing", () => {
    expect(poses([...rep(posed([true, true, true, true]), 6), ...rep(posed([false, false, false, false]), 6)])).toEqual([
      "open_palm",
      "fist",
    ]);
  });
});

describe("geste à deux mains", () => {
  /** Deux mains pincées ; cx/cy = position caméra du pincement. Left à droite de l'image = à gauche de l'écran (miroir). */
  const pair = (l: [number, number], r: [number, number]): HandFrame[] => {
    const h = (cx: number, cy: number, label: string): HandFrame => {
      const lm: Landmark[] = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
      lm[0] = { x: cx, y: cy + 0.4, z: 0 };
      lm[9] = { x: cx, y: cy + 0.2, z: 0 };
      lm[4] = { x: cx - 0.015, y: cy, z: 0 };
      lm[8] = { x: cx + 0.015, y: cy, z: 0 };
      return { hand: label, landmarks: lm, score: 0.95 };
    };
    return [h(l[0], l[1], "Left"), h(r[0], r[1], "Right")];
  };
  const run = (steps: Array<[HandFrame[], number]>) => {
    const eng = new GestureEngine();
    const ev: GestureEvent[] = [];
    let t = 0;
    for (const [fr, n] of steps) for (let i = 0; i < n; i++) ev.push(...eng.update(fr, (t += 33), 1));
    return ev.filter((e) => e.type.startsWith("two."));
  };

  it("démarre quand les deux mains pincent, et pas avec une seule", () => {
    const one = pair([0.7, 0.4], [0.3, 0.4]);
    one[1] = { ...one[1], landmarks: one[1].landmarks.map((p, i) => (i === 4 ? { ...p, x: p.x - 0.3 } : p)) }; // pouce écarté
    expect(run([[one, 6]])).toEqual([]);
    const ev = run([[pair([0.7, 0.4], [0.3, 0.4]), 6]]);
    expect(ev[0].type).toBe("two.start");
    expect(ev[0].scale).toBe(1);
  });

  it("l'échelle suit l'écartement des mains", () => {
    const ev = run([[pair([0.6, 0.4], [0.4, 0.4]), 6], [pair([0.7, 0.4], [0.3, 0.4]), 40]]);
    const last = ev[ev.length - 1];
    expect(last.type).toBe("two.move");
    expect(last.scale!).toBeGreaterThan(1.8);
    expect(last.scale!).toBeLessThan(2.2);
    const shrink = run([[pair([0.7, 0.4], [0.3, 0.4]), 6], [pair([0.6, 0.4], [0.4, 0.4]), 40]]);
    expect(shrink[shrink.length - 1].scale!).toBeLessThan(0.6);
  });

  it("la rotation est positive dans le sens horaire et reste continue", () => {
    // main droite (à droite de l'écran) qui descend : le vecteur gauche→droite tourne dans le sens horaire
    const ev = run([[pair([0.7, 0.4], [0.3, 0.4]), 6], [pair([0.7, 0.4], [0.3, 0.6]), 40]]);
    const rot = ev[ev.length - 1].rotation!;
    expect(rot).toBeGreaterThan(0.4);
    expect(rot).toBeLessThan(0.9);
  });

  it("pas de saut de rotation quand le vecteur passe par ±π", () => {
    // Left à droite de l'image puis déplacée : l'angle initial vaut π ou -π selon le signe de dy
    const ev = run([[pair([0.3, 0.4], [0.7, 0.4]), 6], [pair([0.3, 0.38], [0.7, 0.42]), 10]]);
    const rots = ev.filter((e) => e.type === "two.move").map((e) => e.rotation!);
    expect(Math.max(...rots.map(Math.abs))).toBeLessThan(0.5);
  });

  it("se termine quand une main relâche", () => {
    const open = pair([0.7, 0.4], [0.3, 0.4]);
    open[1] = { ...open[1], landmarks: open[1].landmarks.map((p, i) => (i === 4 ? { ...p, x: p.x - 0.3 } : p)) };
    const ev = run([[pair([0.7, 0.4], [0.3, 0.4]), 6], [open, 2]]);
    expect(ev.map((e) => e.type)).toContain("two.end");
  });
});

describe("balayage", () => {
  /** Paume ouverte dont le centre passe de cx0 à cx1 en `n` images de 33 ms. */
  const sweep = (cx0: number, cx1: number, n: number, dy = 0, pose: [boolean, boolean, boolean, boolean] = [true, true, true, true]) => {
    const eng = new GestureEngine();
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const k = n > 1 ? i / (n - 1) : 0;
      eng.update([posed(pose, cx0 + (cx1 - cx0) * k, 0.4 + dy * k)], 33 * (i + 1), 1).forEach((e) => e.type.startsWith("swipe") && out.push(e.type));
    }
    return out;
  };

  it("main qui va vers la droite de l'écran → swipe.right (miroir : x caméra décroissant)", () => {
    expect(sweep(0.7, 0.3, 8)).toEqual(["swipe.right"]);
  });
  it("main qui va vers la gauche de l'écran → swipe.left", () => {
    expect(sweep(0.3, 0.7, 8)).toEqual(["swipe.left"]);
  });
  it("ignore un mouvement lent ou trop court", () => {
    expect(sweep(0.55, 0.45, 8)).toEqual([]); // course trop faible
    expect(sweep(0.7, 0.3, 30)).toEqual([]); // trop lent : sort de la fenêtre de 350 ms
  });
  it("ignore un geste surtout vertical", () => {
    expect(sweep(0.6, 0.4, 8, 0.3)).toEqual([]);
  });
  it("ignore une main qui n'est pas une paume ouverte", () => {
    expect(sweep(0.7, 0.3, 8, 0, [false, false, false, false])).toEqual([]);
  });
  it("un seul balayage même si la main continue (délai de repos)", () => {
    const eng = new GestureEngine();
    const out: string[] = [];
    for (let i = 0; i < 20; i++) {
      eng.update([posed([true, true, true, true], 0.85 - i * 0.04, 0.4)], 33 * (i + 1), 1).forEach((e) => e.type.startsWith("swipe") && out.push(e.type));
    }
    expect(out).toEqual(["swipe.right"]);
  });
});

describe("pointage (index tendu)", () => {
  const run = (frames: HandFrame[], step = 33) => {
    const eng = new GestureEngine();
    const ev: GestureEvent[] = [];
    frames.forEach((f, i) => ev.push(...eng.update([f], step * (i + 1), 1)));
    return ev;
  };
  const rep = (h: HandFrame, n: number) => Array.from({ length: n }, () => h);
  const point = () => posed([true, false, false, false]);
  const types = (ev: GestureEvent[]) => ev.map((e) => e.type).filter((t) => t.startsWith("point."));

  it("démarre une fois la pose stabilisée, puis suit, puis termine quand la main s'ouvre", () => {
    const ev = run([...rep(point(), 10), ...rep(posed([true, true, true, true]), 6)]);
    const t = types(ev);
    expect(t[0]).toBe("point.start");
    expect(t.filter((x) => x === "point.start")).toHaveLength(1);
    expect(t).toContain("point.move");
    expect(t[t.length - 1]).toBe("point.end");
  });

  it("n'émet rien avant la stabilisation de la pose (5 images identiques)", () => {
    expect(types(run(rep(point(), 4)))).toEqual([]);
    expect(types(run(rep(point(), 5)))).toEqual(["point.start"]);
  });

  it("utilise le bout de l'index comme curseur, miroir appliqué", () => {
    const ev = run(rep(posed([true, false, false, false], 0.3), 12)).filter((e) => e.type === "point.start" || e.type === "point.move");
    expect(ev.length).toBeGreaterThan(0);
    expect(ev[0].x).toBeGreaterThan(0.5); // main à gauche de l'image → curseur à droite de l'écran
    expect(ev[0].y).toBeCloseTo((0.4 - 0.1) / 0.7, 1); // bout de l'index à y = 0.4 dans l'image
  });

  it("pas de pointage dans les 400 ms qui suivent la fin d'un pincement", () => {
    const pinched = (() => {
      const h = point();
      h.landmarks[4] = { ...h.landmarks[8] }; // pouce sur l'index
      return h;
    })();
    const eng = new GestureEngine();
    const ev: GestureEvent[] = [];
    let t = 0;
    for (let i = 0; i < 4; i++) ev.push(...eng.update([pinched], (t += 33), 1)); // pincement établi
    for (let i = 0; i < 9; i++) ev.push(...eng.update([point()], (t += 33), 1)); // ~300 ms après le lâcher
    expect(types(ev)).toEqual([]);
    for (let i = 0; i < 6; i++) ev.push(...eng.update([point()], (t += 33), 1)); // > 400 ms
    expect(types(ev)).toContain("point.start");
  });

  it("termine le pointage si la main disparaît", () => {
    const eng = new GestureEngine();
    const ev: GestureEvent[] = [];
    let t = 0;
    for (let i = 0; i < 10; i++) ev.push(...eng.update([point()], (t += 33), 1));
    ev.push(...eng.update([], (t += 300), 1));
    expect(types(ev).pop()).toBe("point.end");
  });

  it("n'émet pas hand.move pendant le pointage (un seul flux de curseur)", () => {
    const ev = run(rep(point(), 14));
    const afterStart = ev.slice(ev.findIndex((e) => e.type === "point.start"));
    expect(afterStart.some((e) => e.type === "hand.move")).toBe(false);
  });
});
