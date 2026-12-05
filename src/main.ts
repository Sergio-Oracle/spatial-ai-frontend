import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { GestureEngine, type HandFrame } from "./gesture-engine";
import { createCube } from "./objects/cube";
import { Stage } from "./three/stage";
import { setupCalibration } from "./ui/calibration-ui";
import { setupToolbar } from "./ui/toolbar";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>("video");
const overlay = $<HTMLCanvasElement>("overlay");
const hud = $("hud");
const msg = $("msg");
const goBtn = $<HTMLButtonElement>("go");

const stage = new Stage($<HTMLCanvasElement>("scene"));
const engine = new GestureEngine();
stage.add(createCube());
setupToolbar(stage);
const calibration = setupCalibration(engine);

/** Moyenne glissante simple pour des mesures lisibles. */
class Avg {
  private v: number[] = [];
  constructor(private n = 30) {}
  push(x: number) {
    this.v.push(x);
    if (this.v.length > this.n) this.v.shift();
  }
  get mean() {
    return this.v.length ? this.v.reduce((a, b) => a + b, 0) / this.v.length : 0;
  }
  get max() {
    return this.v.length ? Math.max(...this.v) : 0;
  }
}
const inferMs = new Avg();
const e2eMs = new Avg();
let frames = 0;
let fps = 0;
let fpsT = performance.now();
let lastDebug = "—";
let latencyKind = "estimée";
let pendingCapture: number | null = null;
let debugFreeze = false;

// Réglages de comparaison par l'adresse : ?res=360|480|720 et ?delegate=cpu|gpu
const params = new URLSearchParams(location.search);
const RES = { "360": [640, 360], "480": [640, 480], "720": [1280, 720] } as const;
const resKey = (params.get("res") ?? "720") as keyof typeof RES;
const [reqW, reqH] = RES[resKey] ?? RES["720"];
const wantDelegate = params.get("delegate") === "cpu" ? "CPU" : "GPU";
let usedDelegate: "GPU" | "CPU" = wantDelegate;
let camInfo = "—";

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

/** Zone de contrôle en pointillés, dans le repère de l'image de la caméra (le même que les mains dessinées). */
function drawControlBox(ctx: CanvasRenderingContext2D) {
  const b = engine.getBox();
  const w = overlay.width;
  const h = overlay.height;
  ctx.save();
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = calibration.active ? "#f0b24a" : "rgba(94, 224, 208, .55)";
  ctx.strokeRect(b.x0 * w, b.y0 * h, (b.x1 - b.x0) * w, (b.y1 - b.y0) * h);
  const p = calibration.firstCorner;
  if (p) {
    ctx.setLineDash([]);
    ctx.fillStyle = "#f0b24a";
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawHands(hands: HandFrame[]) {
  const ctx = overlay.getContext("2d")!;
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  drawControlBox(ctx);
  ctx.lineWidth = 2;
  for (const h of hands) {
    ctx.strokeStyle = "#17b3a3";
    ctx.beginPath();
    for (const [a, b] of CONNECTIONS) {
      ctx.moveTo(h.landmarks[a].x * overlay.width, h.landmarks[a].y * overlay.height);
      ctx.lineTo(h.landmarks[b].x * overlay.width, h.landmarks[b].y * overlay.height);
    }
    ctx.stroke();
    ctx.fillStyle = "#f0b24a";
    for (const i of [4, 8]) {
      ctx.beginPath();
      ctx.arc(h.landmarks[i].x * overlay.width, h.landmarks[i].y * overlay.height, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function objectsLine(): string {
  const list = stage.list();
  if (!list.length) return "aucun";
  return list
    .map((o) => {
      const notes = stage.annotations.count(o.id);
      const extra = [o.pages ? `page ${o.pages.page}/${o.pages.count}` : "", notes ? `${notes} note${notes > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ");
      return extra ? `${o.name} (${extra})` : o.name;
    })
    .join(", ");
}

function updateHud() {
  const budget = e2eMs.mean;
  const ok = (good: boolean) => (good ? "" : ' class="warn"');
  hud.innerHTML = [
    `<b>SPATIAL AI</b> · phase 1`,
    `FPS détection : <span${ok(fps >= 25)}>${fps.toFixed(0)}</span> (cible ≥ 25)`,
    `Inférence : <span${ok(inferMs.mean <= 30)}>${inferMs.mean.toFixed(1)} ms</span> (max ${inferMs.max.toFixed(0)})`,
    `Latence image→rendu (${latencyKind}) : <span${ok(budget <= 100)}>${budget.toFixed(0)} ms</span> (cible &lt; 100)`,
    `Calcul : <b>${usedDelegate}</b> · caméra ${camInfo}`,
    `Zone de contrôle : ${calibration.describe()}`,
    `Mains : ${lastDebug}`,
    `Objets : ${objectsLine()} · ${stage.twoHanded ? "<b>deux mains</b>" : stage.grabbed ? "<b>saisi</b>" : stage.orbiting ? "<b>rotation</b>" : "libre"}${stage.focusScale === null ? "" : ` · échelle ${stage.focusScale.toFixed(2)}`}`,
    `<span style="color:#7d93a5">Pince : saisir · deux mains : taille + roulis<br>Index pointé sur un objet 3D : le faire tourner<br>Paume qui balaie : page · poing 0,6 s : tout remettre</span>`,
  ].join("<br>");
}

/** Poing tenu 0,6 s (une main, pas de saisie en cours) : le cube revient à son état initial. */
const FIST_HOLD_MS = 600;
const fistTimers = new Map<string, number>();
const poses = new Map<string, string>();

function handlePose(hand: string, pose: string) {
  poses.set(hand, pose);
  clearTimeout(fistTimers.get(hand));
  fistTimers.delete(hand);
  if (pose === "fist") {
    fistTimers.set(
      hand,
      window.setTimeout(() => {
        if (!stage.grabbed && !stage.twoHanded) stage.resetAll();
        fistTimers.delete(hand);
      }, FIST_HOLD_MS),
    );
  }
}

function changePage(dir: 1 | -1) {
  const target = stage.pageable();
  if (!target) return;
  if (dir === 1) target.pages.next();
  else target.pages.prev();
}

addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight") changePage(1);
  if (e.key === "ArrowLeft") changePage(-1);
});

function handle(hands: HandFrame[], t: number) {
  const aspect = video.videoWidth / video.videoHeight;
  const events = engine.update(hands, t, aspect);
  for (const e of events) {
    if (calibration.active) {
      // Pendant la calibration, les pincements servent à poser les coins : rien d'autre ne bouge dans la scène.
      // Seules les fins de geste passent, pour ne jamais laisser une saisie ou une rotation bloquée.
      if (e.type === "pinch.start") calibration.pinch(e.raw);
      if (!["hand.lost", "pinch.end", "point.end", "two.end"].includes(e.type)) continue;
    }
    if (e.type === "hand.lost") {
      stage.removeCursor(e.hand);
      poses.delete(e.hand);
      clearTimeout(fistTimers.get(e.hand));
      fistTimers.delete(e.hand);
      continue;
    }
    if (e.type === "pose.change") {
      handlePose(e.hand, e.pose!);
      continue;
    }
    if (e.type === "swipe.left" || e.type === "swipe.right") {
      // Main qui va vers la gauche de l'écran : page suivante, comme on tourne une page.
      changePage(e.type === "swipe.left" ? 1 : -1);
      continue;
    }
    if (e.type === "point.start" || e.type === "point.move" || e.type === "point.end") {
      // Index pointé : le curseur suit le bout du doigt ; posé sur un objet 3D, le déplacement du doigt le fait tourner.
      if (e.type === "point.end") {
        stage.orbitEnd(e.hand);
        continue;
      }
      stage.moveCursor(e.hand, e.x, e.y, false);
      if (e.type === "point.start") stage.orbitBegin(e.hand, e.x, e.y);
      else stage.orbitMove(e.hand, e.x, e.y);
      continue;
    }
    if (e.type === "two.start") {
      stage.beginTwoHand(e.x, e.y);
      continue;
    }
    if (e.type === "two.move") {
      stage.updateTwoHand(e.x, e.y, e.scale!, e.rotation!);
      continue;
    }
    if (e.type === "two.end") {
      stage.endTwoHand();
      continue;
    }
    stage.moveCursor(e.hand, e.x, e.y, e.type !== "pinch.end");
    if (e.type === "pinch.start") stage.tryGrab(e.hand, e.x, e.y);
    if (e.type === "pinch.end") stage.release(e.hand);
  }
  lastDebug = engine.debug.length
    ? engine.debug.map((d) => `${d.hand} ${d.ratio.toFixed(2)} ${d.pose}`).join(" | ")
    : "aucune";
}

async function start() {
  goBtn.disabled = true;
  msg.textContent = "Chargement du modèle…";
  const fileset = await FilesetResolver.forVisionTasks("/wasm");
  const make = (delegate: "GPU" | "CPU") =>
    HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "/models/hand_landmarker.task", delegate },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.6,
    });
  let landmarker: HandLandmarker;
  try {
    landmarker = await make(wantDelegate);
  } catch {
    usedDelegate = "CPU"; // repli signalé dans le HUD
    landmarker = await make("CPU");
  }

  msg.textContent = "Accès à la caméra…";
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: reqW }, height: { ideal: reqH }, frameRate: { ideal: 30 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  camInfo = `${video.videoWidth}×${video.videoHeight}`;
  overlay.width = video.videoWidth;
  overlay.height = video.videoHeight;
  $("start").remove();

  const onFrame: VideoFrameRequestCallback = (now, meta) => {
    const t0 = performance.now();
    const res = landmarker.detectForVideo(video, t0);
    const t1 = performance.now();
    const hands: HandFrame[] = res.landmarks.map((landmarks, i) => ({
      hand: res.handedness[i]?.[0]?.categoryName ?? `main${i}`,
      score: res.handedness[i]?.[0]?.score ?? 0,
      landmarks,
    }));
    drawHands(hands);
    if (!debugFreeze) handle(hands, t0);
    const t2 = performance.now();

    inferMs.push(t1 - t0);
    // captureTime : instant de capture réel de l'image par la caméra (Chrome). Sinon, repli sur le callback.
    const cap = (meta as VideoFrameCallbackMetadata & { captureTime?: number }).captureTime;
    // La latence est mesurée au prochain rendu réel (boucle d'affichage ci-dessous), pas à la fin du traitement.
    pendingCapture = cap ?? now;
    latencyKind = cap !== undefined ? "capteur→rendu" : "estimée, hors capteur";
    frames++;
    if (t2 - fpsT >= 1000) {
      fps = (frames * 1000) / (t2 - fpsT);
      frames = 0;
      fpsT = t2;
      updateHud();
    }
    video.requestVideoFrameCallback(onFrame);
  };
  video.requestVideoFrameCallback(onFrame);
  // Boucle d'affichage : l'unique endroit où la scène est dessinée (une seule fois par image écran).
  const draw = () => {
    stage.render();
    if (pendingCapture !== null) {
      e2eMs.push(performance.now() - pendingCapture);
      pendingCapture = null;
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

goBtn.addEventListener("click", () => {
  start().catch((err: Error) => {
    msg.textContent = `Erreur : ${err.name} — ${err.message}`;
    goBtn.disabled = false;
  });
});

if (!window.isSecureContext) {
  msg.textContent =
    "Contexte non sécurisé : la caméra n'est autorisée que sur https ou http://localhost. Ouvre la page via localhost.";
}
updateHud();

// Accès de test (?debug=1) : injecte des mains synthétiques dans le vrai moteur et la vraie scène, sans caméra réelle.
if (params.get("debug") === "1") {
  (window as unknown as { __spatial: unknown }).__spatial = {
    stage,
    engine,
    feed: (hands: HandFrame[], t: number) => handle(hands, t),
    freeze: (on: boolean) => (debugFreeze = on),
  };
}
