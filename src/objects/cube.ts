import * as THREE from "three";
import { makeFrame, nextId } from "./frame";
import type { SceneObject } from "./types";

/** Cube de test : sert à vérifier que les gestes fonctionnent, sans aucun fichier. */
export function createCube(): SceneObject {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshBasicMaterial({ color: 0x17b3a3, transparent: true, opacity: 0.18 });
  const frame = makeFrame(1, 1, 1);
  const root = new THREE.Group();
  root.add(new THREE.Mesh(geo, mat), frame.line);
  return {
    id: nextId("cube"),
    name: "Cube de test",
    root,
    spins: true,
    orbitable: true,
    annotatable: true,
    setState: frame.setState,
    dispose: () => {
      geo.dispose();
      mat.dispose();
      frame.dispose();
    },
  };
}
