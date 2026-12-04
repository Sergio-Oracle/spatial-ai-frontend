import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyOrbit, applyRoll, applySpin } from "./orbit";

const front = () => new THREE.Vector3(0, 0, 1); // face tournée vers le spectateur
const id = () => new THREE.Quaternion();

describe("applyOrbit", () => {
  it("doigt vers la droite : la face avant va vers la droite de l'écran", () => {
    const q = id();
    applyOrbit(q, 0.1, 0);
    const v = front().applyQuaternion(q);
    expect(v.x).toBeGreaterThan(0.3);
    expect(Math.abs(v.y)).toBeLessThan(1e-9);
  });
  it("doigt vers le bas : la face avant descend", () => {
    const q = id();
    applyOrbit(q, 0, 0.1);
    const v = front().applyQuaternion(q);
    expect(v.y).toBeLessThan(-0.3);
    expect(Math.abs(v.x)).toBeLessThan(1e-9);
  });
  it("une largeur entière de zone = 270°", () => {
    const q = id();
    applyOrbit(q, 1, 0);
    const v = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    // 270° autour de Y : (0,0,1) -> (-1,0,0)
    expect(v.x).toBeCloseTo(-1, 6);
    expect(v.z).toBeCloseTo(0, 6);
  });
  it("ignore les micro-déplacements (pas de dérive)", () => {
    const q = id();
    for (let i = 0; i < 1000; i++) applyOrbit(q, 5e-5, -5e-5);
    expect(q.angleTo(id())).toBe(0);
  });
  it("reste un quaternion unitaire après beaucoup de rotations", () => {
    const q = id();
    for (let i = 0; i < 5000; i++) applyOrbit(q, 0.013 * Math.sin(i), 0.011 * Math.cos(i * 0.7));
    expect(q.length()).toBeCloseTo(1, 9);
  });
  it("tourne autour des axes de l'écran même si l'objet est déjà incliné", () => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2); // objet couché
    const before = q.clone();
    applyOrbit(q, 0.1, 0);
    // rotation relative appliquée = après * avant⁻¹ : son axe doit être la verticale de l'écran (Y monde), pas un axe de l'objet
    const r = q.clone().multiply(before.clone().invert());
    const axis = new THREE.Vector3(r.x, r.y, r.z).normalize();
    expect(axis.y).toBeCloseTo(1, 6);
    expect(Math.abs(axis.x) + Math.abs(axis.z)).toBeLessThan(1e-9);
  });
});

describe("applyRoll", () => {
  it("angle positif = sens horaire à l'écran (x vers y négatif)", () => {
    const q = id();
    applyRoll(q, id(), Math.PI / 2);
    const v = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    expect(v.y).toBeCloseTo(-1, 6); // l'axe x pointe vers le bas : horaire
  });
  it("part toujours de l'orientation de départ (pas de cumul)", () => {
    const base = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
    const q = id();
    applyRoll(q, base, 0);
    applyRoll(q, base, 0);
    expect(q.angleTo(base)).toBeCloseTo(0, 9);
  });
});

describe("applySpin", () => {
  it("tourne autour de la verticale", () => {
    const q = id();
    applySpin(q, Math.PI / 2);
    const v = front().applyQuaternion(q);
    expect(v.x).toBeCloseTo(1, 6);
  });
});
