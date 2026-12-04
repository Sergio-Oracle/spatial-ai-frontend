import * as THREE from "three";

export interface Grab {
  hand: string;
  /** Décalage entre le point saisi et le centre du cube, dans le plan z=0. */
  offset: THREE.Vector3;
}

/** Scène 3D minimale : un cube saisissable et un curseur par main. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  readonly cube: THREE.Group;
  private readonly cursors = new Map<string, THREE.Mesh>();
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private grab: Grab | null = null;
  private two: { baseScale: number; baseRotZ: number; offset: THREE.Vector3 } | null = null;
  private hover = false;
  private readonly edgeMat = new THREE.LineBasicMaterial({ color: 0x5ee0d0 });

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.background = new THREE.Color(0x070b10);
    this.camera.position.set(0, 0, 6);

    const grid = new THREE.GridHelper(20, 40, 0x16303f, 0x0d1d29);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.6;
    this.scene.add(grid);

    const geo = new THREE.BoxGeometry(1, 1, 1);
    const body = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: 0x17b3a3, transparent: true, opacity: 0.18 }),
    );
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), this.edgeMat);
    this.cube = new THREE.Group();
    this.cube.add(body, edges);
    this.scene.add(this.cube);

    this.resize();
    addEventListener("resize", () => this.resize());
  }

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
    c.position.z = 0.05;
    (c.material as THREE.MeshBasicMaterial).color.set(pinching ? 0xffffff : 0xf0b24a);
    c.scale.setScalar(pinching ? 0.7 : 1);
    if (this.grab?.hand === hand) {
      this.cube.position.copy(p).sub(this.grab.offset);
    } else if (!this.grab) {
      this.setHover(this.hits(p));
    }
  }

  private hits(p: THREE.Vector3): boolean {
    const half = 0.5 * this.cube.scale.x + 0.15; // petite tolérance de visée
    return Math.abs(p.x - this.cube.position.x) <= half && Math.abs(p.y - this.cube.position.y) <= half;
  }

  private setHover(on: boolean): void {
    if (on === this.hover) return;
    this.hover = on;
    this.edgeMat.color.set(on ? 0xffffff : 0x5ee0d0);
  }

  /** Tente de saisir le cube. Renvoie vrai si le pincement a eu lieu sur l'objet. */
  tryGrab(hand: string, x: number, y: number): boolean {
    if (this.grab) return false;
    const p = this.planePoint(x, y);
    if (!p || !this.hits(p)) return false;
    this.grab = { hand, offset: p.clone().sub(this.cube.position) };
    this.edgeMat.color.set(0xf0b24a);
    return true;
  }

  release(hand: string): void {
    if (this.grab?.hand !== hand) return;
    this.grab = null;
    this.setHover(false);
    this.edgeMat.color.set(0x5ee0d0);
  }

  /** Début du geste à deux mains. Vrai si le cube est visé, ou déjà saisi par une des deux mains. */
  beginTwoHand(x: number, y: number): boolean {
    const p = this.planePoint(x, y);
    if (!p || (!this.grab && !this.hits(p))) return false;
    this.grab = null;
    this.two = {
      baseScale: this.cube.scale.x,
      baseRotZ: this.cube.rotation.z,
      offset: p.clone().sub(this.cube.position),
    };
    this.edgeMat.color.set(0xf0b24a);
    return true;
  }

  /** `scale` relatif au début, `rotation` cumulée en radians (sens horaire à l'écran positif). */
  updateTwoHand(x: number, y: number, scale: number, rotation: number): void {
    if (!this.two) return;
    const p = this.planePoint(x, y);
    if (p) this.cube.position.copy(p).sub(this.two.offset);
    this.cube.scale.setScalar(this.two.baseScale * scale);
    this.cube.rotation.z = this.two.baseRotZ - rotation; // z de Three.js : antihoraire positif
  }

  endTwoHand(): void {
    if (!this.two) return;
    this.two = null;
    this.edgeMat.color.set(0x5ee0d0);
  }

  /** Remet le cube dans son état initial (poing maintenu). */
  resetCube(): void {
    this.grab = null;
    this.two = null;
    this.cube.position.set(0, 0, 0);
    this.cube.scale.setScalar(1);
    this.cube.rotation.set(0, this.cube.rotation.y, 0);
    this.edgeMat.color.set(0x5ee0d0);
  }

  removeCursor(hand: string): void {
    const c = this.cursors.get(hand);
    if (c) {
      this.scene.remove(c);
      this.cursors.delete(hand);
    }
    this.release(hand);
  }

  get grabbed(): boolean {
    return this.grab !== null;
  }

  get twoHanded(): boolean {
    return this.two !== null;
  }

  get scaleNow(): number {
    return this.cube.scale.x;
  }

  render(): void {
    this.cube.rotation.y += this.grab || this.two ? 0 : 0.004;
    this.renderer.render(this.scene, this.camera);
  }
}
