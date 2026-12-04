// Prépare les ressources tierces servies en local (aucun CDN à l'exécution) :
//  - WASM MediaPipe, copié depuis node_modules ;
//  - modèle Hand Landmarker, téléchargé une fois depuis le dépôt de modèles de Google.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";

const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const wasmSrc = "node_modules/@mediapipe/tasks-vision/wasm";
if (existsSync(wasmSrc)) {
  mkdirSync("public/wasm", { recursive: true });
  for (const f of readdirSync(wasmSrc)) copyFileSync(join(wasmSrc, f), join("public/wasm", f));
  console.log("WASM MediaPipe copié dans public/wasm");
}

const model = "public/models/hand_landmarker.task";
if (!existsSync(model) || statSync(model).size < 1_000_000) {
  mkdirSync("public/models", { recursive: true });
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`Téléchargement du modèle impossible : HTTP ${res.status}`);
  writeFileSync(model, Buffer.from(await res.arrayBuffer()));
  console.log("Modèle Hand Landmarker téléchargé");
}
