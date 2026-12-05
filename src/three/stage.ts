import * as THREE from "three";
import type { Pageable, SceneObject } from "../objects/types";
import { AnnotationLayer } from "./annotations";
import { applyOrbit, applyRoll, applySpin } from "./orbit";

interface Home {
  position: THREE.Vector3;
  scale: number;
}
interface Grab {
  hand: string;
  obj: SceneObject;
  /** Décalage entre le point saisi et le centre de l'objet, dans le plan z=0. */
  offset: THREE.Vector3;
}
interface Two {
  obj: SceneObject;
  baseScale: number;
  baseQuat: THREE.Quaternion;
  offset: THREE.Vector3;
}
interface Orbit {
  hand: string;
  obj: SceneObject;
  x: number;
  y: number;
}

/** Marge (unités monde) autour d'un objet où la visée compte encore : la main n'est jamais parfaitement précise. */
const AIM_TOLERANCE = 0.15;

/** Scène 3D : une liste d'objets de tout type, saisissables à une ou deux mains, et un curseur par main. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  private readonly objects: SceneObject[] = [];
  private readonly homes = new Map<string, Home>();
  private readonly cursors = new Map<string, THREE.Mesh>();
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly box = new THREE.Box3();
  readonly annotations: AnnotationLayer;
  private grab: Grab | null = null;
  private two: Two | null = null;
  private orbit: Orbit | null = null;
  private hover: SceneObject | null = null;
  /** Objets déjà manipulés par l'utilisateur : ils cessent de tourner seuls. */
  private readonly touched = new Set<string>();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.background = new THREE.Color(0x070b10);
    this.camera.position.set(0, 0, 6);

    const grid = new THREE.GridHelper(20, 40, 0x16303f, 0x0d1d29);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.6;
    this.scene.add(grid);
    this.annotations = new AnnotationLayer(this.scene, this.camera);

    this.resize();
    addEventListener("resize", () => this.resize());
  }

  // ---- objets -------------------------------------------------------------------------------

  add(obj: SceneObject): void {
    // Chaque nouvel objet est légèrement plus en avant : il passe devant les précédents et est visé en premier.
    obj.root.position.set(0, 0, this.objects.length * 0.02);
    this.homes.set(obj.id, { position: obj.root.position.clone(), scale: 1 });
    this.objects.push(obj);
    this.scene.add(obj.root);
  }

  remove(id: string): void {
    const i = this.objects.findIndex((o) => o.id === id);
    if (i < 0) return;
    const [obj] = this.objects.splice(i, 1);
    if (this.grab?.obj === obj) this.grab = null;
    if (this.two?.obj === obj) this.two = null;
    if (this.orbit?.obj === obj) this.orbit = null;
    if (this.hover === obj) this.hover = null;
    this.scene.remove(obj.root);
    this.homes.delete(id);
    this.touched.delete(id);
    this.annotations.removeAllFor(id);
    obj.dispose();
  }

  clear(): void {
    for (const o of [...this.objects]) this.remove(o.id);
  }

  list(): readonly SceneObject[] {
    return this.objects;
  }

  /** Le contenu à pages le plus récent : cible des balayages et des flèches du clavier. */
  pageable(): { obj: SceneObject; pages: Pageable } | null {
    for (let i = this.objects.length - 1; i >= 0; i--) {
      const pages = this.objects[i].pages;
      if (pages) return { obj: this.objects[i], pages };
    }
    return null;
  }

  /** Remet tous les objets à leur place, leur taille et leur inclinaison d'origine. */
  resetAll(): void {
    this.grab = null;
    this.two = null;
    this.orbit = null;
    for (const o of this.objects) {
      const h = this.homes.get(o.id)!;
      o.root.position.copy(h.position);
      o.root.scale.setScalar(h.scale);
      o.root.quaternion.identity();
      o.setState("idle");
    }
    this.touched.clear(); // les objets 3D reprennent leur rotation lente
    this.hover = null;
  }

  // ---- visée et curseurs --------------------------------------------------------------------

  private resize(): void {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Point du plan z=0 sous le curseur (coordonnées écran [0,1], origine en haut à gauche). */
  private planePoint(x: number, y: number): THREE.Vector3 | null {
    this.ray.setFromCamera(new THREE.Vector2(x * 2 - 1, -(y * 2 - 1)), this.camera);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.plane, p) ? p : null;
  }

  /** Objet visé en `p` : le plus récent d'abord, avec une marge de tolérance. */
  private pick(p: THREE.Vector3): SceneObject | null {
    for (let i = this.objects.length - 1; i >= 0; i--) {
      this.box.setFromObject(this.objects[i].root).expandByScalar(AIM_TOLERANCE);
      if (p.x >= this.box.min.x && p.x <= this.box.max.x && p.y >= this.box.min.y && p.y <= this.box.max.y) return this.objects[i];
    }
    return null;
  }

  private cursor(hand: string): THREE.Mesh {
    let c = this.cursors.get(hand);
    if (!c) {
      c = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 16), new THREE.MeshBasicMaterial({ color: 0xf0b24a }));
      this.cursors.set(hand, c);
      this.scene.add(c);
    }
    return c;
  }

  moveCursor(hand: string, x: number, y: number, pinching: boolean): void {
    const p = this.planePoint(x, y);
    if (!p) return;
    const c = this.cursor(hand);
    c.position.copy(p);
    c.position.z = 0.5;
    (c.material as THREE.MeshBasicMaterial).color.set(pinching ? 0xffffff : 0xf0b24a);
    c.scale.setScalar(pinching ? 0.7 : 1);
    this.annotations.hoverAt(x, y); // l'étiquette proche du curseur de la main se met en évidence
    if (this.grab?.hand === hand) {
      this.grab.obj.root.position.x = p.x - this.grab.offset.x;
      this.grab.obj.root.position.y = p.y - this.grab.offset.y;
    } else if (!this.grab && !this.two && !this.orbit) {
      this.setHover(this.pick(p));
    }
  }

  private setHover(obj: SceneObject | null): void {
    if (obj === this.hover) return;
    this.hover?.setState("idle");
    this.hover = obj;
    obj?.setState("hover");
  }

  /**
   * Point de surface sous la souris (coordonnées du navigateur), exprimé dans le repère de l'objet touché.
   * Sert à poser une annotation. Ignore les objets qui n'en acceptent pas.
   */
  pickSurface(clientX: number, clientY: number): { obj: SceneObject; point: [number, number, number] } | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -(((clientY - r.top) / r.height) * 2 - 1)), this.camera);
    const owners = new Map<THREE.Object3D, SceneObject>();
    const meshes: THREE.Object3D[] = [];
    for (const o of this.objects) {
      if (!o.annotatable) continue;
      o.root.updateWorldMatrix(true, true);
      o.root.traverse((n) => {
        if ((n as THREE.Mesh).isMesh) {
          owners.set(n, o);
          meshes.push(n);
        }
      });
    }
    const hit = this.ray.intersectObjects(meshes, false)[0];
    const obj = hit && owners.get(hit.object);
    if (!hit || !obj) return null;
    const p = obj.root.worldToLocal(hit.point.clone());
    return { obj, point: [p.x, p.y, p.z] };
  }

  /** Étiquette sous la souris, pour la supprimer. */
  pickNote(clientX: number, clientY: number): string | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    return this.annotations.pickAt((clientX - r.left) / r.width, (clientY - r.top) / r.height);
  }

  // ---- saisie à une main --------------------------------------------------------------------

  /** Tente de saisir l'objet visé. Renvoie vrai si le pincement a eu lieu sur un objet. */
  tryGrab(hand: string, x: number, y: number): boolean {
    if (this.grab || this.two || this.orbit) return false;
    const p = this.planePoint(x, y);
    const obj = p && this.pick(p);
    if (!p || !obj) return false;
    this.hover = null;
    this.grab = { hand, obj, offset: p.clone().sub(obj.root.position) };
    this.touched.add(obj.id);
    obj.setState("active");
    return true;
  }

  release(hand: string): void {
    if (this.grab?.hand !== hand) return;
    this.grab.obj.setState("idle");
    this.grab = null;
  }

  removeCursor(hand: string): void {
    const c = this.cursors.get(hand);
    if (c) {
      this.scene.remove(c);
      this.cursors.delete(hand);
    }
    this.release(hand);
    this.orbitEnd(hand);
  }

  // ---- rotation 3D libre (index pointé) -----------------------------------------------------

  /** Début du pointage : si l'index est sur un objet pivotable, il est verrouillé comme cible jusqu'à la fin du geste. */
  orbitBegin(hand: string, x: number, y: number): boolean {
    if (this.grab || this.two || this.orbit) return false;
    const p = this.planePoint(x, y);
    const obj = p && this.pick(p);
    if (!obj || !obj.orbitable) return false;
    this.hover = null;
    this.orbit = { hand, obj, x, y };
    this.touched.add(obj.id);
    obj.setState("active");
    return true;
  }

  orbitMove(hand: string, x: number, y: number): void {
    if (this.orbit?.hand !== hand) return;
    applyOrbit(this.orbit.obj.root.quaternion, x - this.orbit.x, y - this.orbit.y);
    this.orbit.x = x;
    this.orbit.y = y;
  }

  orbitEnd(hand: string): void {
    if (this.orbit?.hand !== hand) return;
    this.orbit.obj.setState("idle");
    this.orbit = null;
  }

  // ---- saisie à deux mains ------------------------------------------------------------------

  /** Début du geste à deux mains. Vrai si un objet est visé, ou déjà saisi par une des deux mains. */
  beginTwoHand(x: number, y: number): boolean {
    const p = this.planePoint(x, y);
    if (!p) return false;
    const obj = this.grab?.obj ?? this.pick(p);
    if (!obj) return false;
    this.grab = null;
    this.hover = null;
    this.orbit?.obj.setState("idle");
    this.orbit = null;
    this.touched.add(obj.id);
    this.two = {
      obj,
      baseScale: obj.root.scale.x,
      baseQuat: obj.root.quaternion.clone(),
      offset: p.clone().sub(obj.root.position),
    };
    obj.setState("active");
    return true;
  }

  /** `scale` relatif au début, `rotation` cumulée en radians (sens horaire à l'écran positif). */
  updateTwoHand(x: number, y: number, scale: number, rotation: number): void {
    if (!this.two) return;
    const { obj, baseScale, baseQuat, offset } = this.two;
    const p = this.planePoint(x, y);
    if (p) {
      obj.root.position.x = p.x - offset.x;
      obj.root.position.y = p.y - offset.y;
    }
    obj.root.scale.setScalar(baseScale * scale);
    applyRoll(obj.root.quaternion, baseQuat, rotation);
  }

  endTwoHand(): void {
    if (!this.two) return;
    this.two.obj.setState("idle");
    this.two = null;
  }

  // ---- état et rendu ------------------------------------------------------------------------

  get grabbed(): boolean {
    return this.grab !== null;
  }

  get twoHanded(): boolean {
    return this.two !== null;
  }

  get orbiting(): boolean {
    return this.orbit !== null;
  }

  /** Échelle de l'objet manipulé en ce moment, sinon de l'objet visé, sinon du dernier ajouté. */
  get focusScale(): number | null {
    const o = this.two?.obj ?? this.grab?.obj ?? this.hover ?? this.objects[this.objects.length - 1];
    return o ? o.root.scale.x : null;
  }

  render(): void {
    for (const o of this.objects) if (o.spins && !this.touched.has(o.id)) applySpin(o.root.quaternion, 0.008);
    this.annotations.update();
    this.renderer.render(this.scene, this.camera);
  }
}
