import * as THREE from "three";
import type { ObjectState } from "./types";

const COLORS: Record<ObjectState, number> = { idle: 0x5ee0d0, hover: 0xffffff, active: 0xf0b24a };

/** Cadre filaire autour d'un objet : montre qu'il est visé (blanc) ou saisi (ambre). */
export function makeFrame(w: number, h: number, d: number) {
  const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
  const mat = new THREE.LineBasicMaterial({ color: COLORS.idle });
  const line = new THREE.LineSegments(geo, mat);
  return {
    line,
    setState: (s: ObjectState) => mat.color.set(COLORS[s]),
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

let counter = 0;
export const nextId = (prefix: string) => `${prefix}-${++counter}`;
