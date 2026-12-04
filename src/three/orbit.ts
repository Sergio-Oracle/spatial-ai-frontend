import * as THREE from "three";

/** Rotation (radians) pour un déplacement du doigt d'une largeur entière de la zone de contrôle : 270°. */
export const ORBIT_GAIN = Math.PI * 1.5;

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

/**
 * Rotation « boule de commande » : le déplacement `dx`, `dy` du doigt (fractions de la zone de contrôle, y vers le bas)
 * fait tourner l'objet autour des axes de l'écran. Doigt vers la droite → la face avant va vers la droite ;
 * doigt vers le bas → la face avant descend. Modifie `q` sur place.
 */
export function applyOrbit(q: THREE.Quaternion, dx: number, dy: number, gain = ORBIT_GAIN): void {
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) return; // sous la précision du capteur : on ignore, pas de dérive
  q.premultiply(qa.setFromAxisAngle(AX, dy * gain));
  q.premultiply(qb.setFromAxisAngle(AY, dx * gain));
  q.normalize();
}

/** Rotation à plat autour de l'axe de visée (roulis) : `angle` positif = sens horaire à l'écran. */
export function applyRoll(q: THREE.Quaternion, base: THREE.Quaternion, angle: number): void {
  q.copy(base).premultiply(qa.setFromAxisAngle(AZ, -angle));
}

/** Rotation lente autour de la verticale, pour découvrir un objet laissé tranquille. */
export function applySpin(q: THREE.Quaternion, rad: number): void {
  q.premultiply(qa.setFromAxisAngle(AY, rad));
}
