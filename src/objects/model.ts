import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { makeFrame, nextId } from "./frame";
import type { SceneObject } from "./types";

/** Taille (unités monde) du plus grand côté d'un modèle une fois normalisé : tous les modèles arrivent à la même échelle. */
const FIT = 2;

function disposeTree(o: THREE.Object3D) {
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  });
}

/**
 * Modèle 3D glTF binaire (.glb) : molécule, scan archéologique, robot, maquette de bâtiment, équipement télécoms…
 * Le modèle est recentré et mis à l'échelle ; aucun fichier ne quitte le navigateur.
 */
export async function createModel(file: File): Promise<SceneObject> {
  const gltf = await new GLTFLoader().parseAsync(await file.arrayBuffer(), "");
  const model = gltf.scene;

  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  if (!isFinite(longest) || longest <= 0) throw new Error("Le modèle ne contient aucune géométrie visible.");
  const k = FIT / longest;
  model.scale.multiplyScalar(k);
  const center = box.getCenter(new THREE.Vector3()).multiplyScalar(k);
  model.position.sub(center);

  const frame = makeFrame(size.x * k, size.y * k, size.z * k);
  const root = new THREE.Group();
  root.add(model, frame.line);

  // Un modèle sans lumière dans le fichier serait noir : on éclaire la scène du modèle.
  root.add(new THREE.HemisphereLight(0xffffff, 0x223344, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(2, 3, 4);
  root.add(sun);

  return {
    id: nextId("model"),
    name: file.name.replace(/\.(glb|gltf)$/i, ""),
    root,
    spins: true,
    orbitable: true,
    annotatable: true,
    setState: frame.setState,
    dispose: () => {
      disposeTree(model);
      frame.dispose();
    },
  };
}
