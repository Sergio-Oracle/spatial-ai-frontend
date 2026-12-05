import * as THREE from "three";
import { makeFrame, nextId } from "./frame";
import type { SceneObject } from "./types";

/** Résolution de rendu d'une page (pixels de large). Assez fin pour lire un cours projeté, léger pour la mémoire GPU. */
const TEX_W = 1600;
/** Hauteur de la page dans la scène (unités monde). */
const WORLD_H = 2;

/**
 * Document PDF affiché comme un panneau 3D : on le saisit, le déplace, l'agrandit comme n'importe quel objet,
 * et on change de page par balayage. pdf.js n'est chargé qu'à l'ouverture d'un PDF.
 */
export async function createSlides(file: File): Promise<SceneObject> {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await loadingTask.promise;

  const first = await doc.getPage(1);
  const v1 = first.getViewport({ scale: 1 });
  const aspect = v1.width / v1.height;
  const canvas = document.createElement("canvas");
  canvas.width = TEX_W;
  canvas.height = Math.round(TEX_W / aspect);
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const w = WORLD_H * aspect;
  const geo = new THREE.PlaneGeometry(w, WORLD_H);
  const mat = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
  const frame = makeFrame(w, WORLD_H, 0.02);
  const root = new THREE.Group();
  root.add(new THREE.Mesh(geo, mat), frame.line);

  let current = 1;
  let token = 0;
  let task: { cancel(): void } | null = null;

  async function show(n: number) {
    const mine = ++token;
    task?.cancel();
    const page = await doc.getPage(n);
    if (mine !== token) return;
    const vp0 = page.getViewport({ scale: 1 });
    const scale = Math.min(canvas.width / vp0.width, canvas.height / vp0.height); // pages de formats différents : on les ajuste
    const vp = page.getViewport({ scale });
    // Rendu hors écran puis copie : on n'efface jamais la page affichée avant que la suivante soit prête.
    const buf = document.createElement("canvas");
    buf.width = canvas.width;
    buf.height = canvas.height;
    const bctx = buf.getContext("2d")!;
    bctx.fillStyle = "#fff";
    bctx.fillRect(0, 0, buf.width, buf.height);
    const render = page.render({
      canvas: buf,
      canvasContext: bctx,
      viewport: vp,
      transform: [1, 0, 0, 1, (buf.width - vp.width) / 2, (buf.height - vp.height) / 2],
    });
    task = render;
    try {
      await render.promise;
    } catch (e) {
      if ((e as Error).name === "RenderingCancelledException") return;
      throw e;
    }
    if (mine !== token) return;
    ctx.drawImage(buf, 0, 0);
    texture.needsUpdate = true;
  }

  await show(1);

  return {
    id: nextId("pdf"),
    name: file.name.replace(/\.pdf$/i, ""),
    root,
    spins: false,
    orbitable: false,
    annotatable: false,
    pages: {
      get page() {
        return current;
      },
      count: doc.numPages,
      next() {
        if (current < doc.numPages) void show(++current);
      },
      prev() {
        if (current > 1) void show(--current);
      },
    },
    setState: frame.setState,
    dispose: () => {
      token++;
      task?.cancel();
      void loadingTask.destroy();
      texture.dispose();
      geo.dispose();
      mat.dispose();
      frame.dispose();
    },
  };
}
