import * as THREE from "three";
import type { Annotation } from "../objects/annotation-data";
import type { SceneObject } from "../objects/types";

const LABEL_H = 0.26; // hauteur d'une étiquette dans la scène (unités monde, caméra à 6 : environ 4 % de l'écran)
const MAX_LINE_CHARS = 26;
/** Zone (fractions de l'écran) autour d'une étiquette où un curseur la met en évidence. */
const HOVER_X = 0.09;
const HOVER_Y = 0.05;

let counter = 0;
let dotTexture: THREE.CanvasTexture | null = null;

function dotTex(): THREE.CanvasTexture {
  if (dotTexture) return dotTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f0b24a";
  g.beginPath();
  g.arc(32, 32, 20, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "#070b10";
  g.lineWidth = 6;
  g.stroke();
  dotTexture = new THREE.CanvasTexture(c);
  return dotTexture;
}

/** Coupe le texte en 2 lignes au plus, aux espaces ; le texte n'est jamais interprété comme du HTML (rendu dans un canvas). */
function wrap(text: string): string[] {
  const words = text.split(" ");
  const lines: string[] = [""];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if ((cur + " " + w).trim().length <= MAX_LINE_CHARS || !cur) lines[lines.length - 1] = (cur + " " + w).trim();
    else if (lines.length < 2) lines.push(w);
    else {
      lines[1] = (lines[1] + " " + w).trim();
    }
  }
  return lines.map((l) => (l.length > MAX_LINE_CHARS + 6 ? l.slice(0, MAX_LINE_CHARS + 5) + "…" : l));
}

function drawLabel(canvas: HTMLCanvasElement, text: string, hot: boolean): void {
  const lines = wrap(text);
  const g = canvas.getContext("2d")!;
  const font = "600 30px system-ui, sans-serif";
  g.font = font;
  const w = Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width))) + 32;
  const h = lines.length * 38 + 20;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  g.font = font;
  g.clearRect(0, 0, w, h);
  g.fillStyle = hot ? "rgba(240,178,74,0.97)" : "rgba(8,18,26,0.9)";
  g.strokeStyle = hot ? "#fff" : "#5ee0d0";
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(2, 2, w - 4, h - 4, 12);
  g.fill();
  g.stroke();
  g.fillStyle = hot ? "#071016" : "#e6f1f8";
  g.textBaseline = "middle";
  lines.forEach((l, i) => g.fillText(l, 16, 10 + 19 + i * 38));
}

interface Item {
  id: string;
  obj: SceneObject;
  ann: Annotation;
  dot: THREE.Sprite;
  label: THREE.Sprite;
  line: THREE.Line;
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  hot: boolean;
  /** Position écran (fractions, origine en haut à gauche) de l'étiquette au dernier rendu. */
  sx: number;
  sy: number;
}

/**
 * Étiquettes posées sur des points d'objets. Les points sont dans le repère de l'objet, donc suivent ses déplacements,
 * son échelle et ses rotations ; les étiquettes restent de taille constante et face à l'écran.
 */
export class AnnotationLayer {
  private readonly items = new Map<string, Item>();
  private readonly group = new THREE.Group();
  private visible = true;
  private readonly v = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    this.group.renderOrder = 10;
    scene.add(this.group);
  }

  add(obj: SceneObject, ann: Annotation): string {
    const id = `note-${++counter}`;
    const canvas = document.createElement("canvas");
    drawLabel(canvas, ann.texte, false);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    // depthTest désactivé : une étiquette reste lisible même si le point est de l'autre côté du modèle.
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex(), depthTest: false, transparent: true }));
    dot.scale.setScalar(0.1);
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x5ee0d0, depthTest: false, transparent: true, opacity: 0.85 }));
    for (const o of [label, dot, line]) o.renderOrder = 10;
    this.group.add(line, dot, label);
    this.items.set(id, { id, obj, ann, dot, label, line, canvas, tex, hot: false, sx: -1, sy: -1 });
    return id;
  }

  private dispose(it: Item): void {
    this.group.remove(it.line, it.dot, it.label);
    it.tex.dispose();
    (it.label.material as THREE.Material).dispose();
    (it.dot.material as THREE.Material).dispose();
    it.line.geometry.dispose();
    (it.line.material as THREE.Material).dispose();
  }

  remove(id: string): void {
    const it = this.items.get(id);
    if (!it) return;
    this.dispose(it);
    this.items.delete(id);
  }

  removeAllFor(objId: string): void {
    for (const it of [...this.items.values()]) if (it.obj.id === objId) this.remove(it.id);
  }

  clear(): void {
    for (const id of [...this.items.keys()]) this.remove(id);
  }

  /** Annotations d'un objet, dans le repère de l'objet. */
  list(objId: string): Annotation[] {
    return [...this.items.values()].filter((i) => i.obj.id === objId).map((i) => ({ point: [...i.ann.point] as [number, number, number], texte: i.ann.texte }));
  }

  count(objId?: string): number {
    return objId ? [...this.items.values()].filter((i) => i.obj.id === objId).length : this.items.size;
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.group.visible = on;
  }

  get shown(): boolean {
    return this.visible;
  }

  /** À appeler à chaque image, après les déplacements d'objets. */
  update(): void {
    this.camera.updateMatrixWorld();
    this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(this.camera.matrixWorld, 1);
    for (const it of this.items.values()) {
      const root = it.obj.root;
      root.updateWorldMatrix(true, false);
      const a = this.v.set(...it.ann.point).applyMatrix4(root.matrixWorld); // point d'ancrage dans le monde
      it.dot.position.copy(a);

      const w = LABEL_H * (it.canvas.width / it.canvas.height);
      it.label.scale.set(w, LABEL_H, 1);
      const c = a.clone().addScaledVector(this.right, 0.2 + w / 2).addScaledVector(this.up, 0.32);
      it.label.position.copy(c);
      const edge = c.clone().addScaledVector(this.right, -w / 2);
      const pos = it.line.geometry.getAttribute("position") as THREE.BufferAttribute;
      pos.setXYZ(0, a.x, a.y, a.z);
      pos.setXYZ(1, edge.x, edge.y, edge.z);
      pos.needsUpdate = true;
      it.line.geometry.computeBoundingSphere();

      const ndc = c.clone().project(this.camera);
      it.sx = (ndc.x + 1) / 2;
      it.sy = (1 - ndc.y) / 2;
    }
  }

  private nearest(sx: number, sy: number): Item | null {
    let best: Item | null = null;
    let bd = Infinity;
    for (const it of this.items.values()) {
      const dx = Math.abs(it.sx - sx) / HOVER_X;
      const dy = Math.abs(it.sy - sy) / HOVER_Y;
      if (dx > 1 || dy > 1) continue;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = it;
      }
    }
    return best;
  }

  /** Met en évidence l'étiquette proche du curseur (fractions de l'écran). Renvoie son texte, ou null. */
  hoverAt(sx: number, sy: number): string | null {
    const hit = this.visible ? this.nearest(sx, sy) : null;
    for (const it of this.items.values()) {
      const hot = it === hit;
      if (hot !== it.hot) {
        it.hot = hot;
        drawLabel(it.canvas, it.ann.texte, hot);
        it.tex.needsUpdate = true;
      }
    }
    return hit?.ann.texte ?? null;
  }

  /** Identifiant de l'étiquette sous un point de l'écran (fractions), pour la supprimer à la souris. */
  pickAt(sx: number, sy: number): string | null {
    return this.visible ? (this.nearest(sx, sy)?.id ?? null) : null;
  }
}
