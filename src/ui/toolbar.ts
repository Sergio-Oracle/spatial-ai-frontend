import { createCube } from "../objects/cube";
import { createModel } from "../objects/model";
import { createSlides } from "../objects/slides";
import type { SceneObject } from "../objects/types";
import type { Stage } from "../three/stage";

const MAX_BYTES = 200 * 1024 * 1024;
const TEST_CUBE = "Cube de test";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Barre d'outils : ouvrir un PDF ou un modèle 3D (bouton ou glisser-déposer), cube de test, tout retirer. Rien n'est envoyé hors du navigateur. */
export function setupToolbar(stage: Stage): void {
  const toast = $("toast");
  let hideTimer = 0;
  const say = (text: string, error = false, ms = 5000) => {
    toast.textContent = text;
    toast.className = error ? "show err" : "show";
    clearTimeout(hideTimer);
    if (ms > 0) hideTimer = window.setTimeout(() => (toast.className = ""), ms);
  };

  /** Le cube de test n'a de sens que scène vide : il s'efface dès qu'un vrai contenu arrive. */
  const dropTestCube = () => stage.list().filter((o) => o.name === TEST_CUBE).forEach((o) => stage.remove(o.id));

  async function load(file: File) {
    const name = file.name.toLowerCase();
    if (file.size > MAX_BYTES) return say(`« ${file.name} » dépasse 200 Mo.`, true);
    let make: ((f: File) => Promise<SceneObject>) | null = null;
    if (name.endsWith(".pdf")) make = createSlides;
    else if (name.endsWith(".glb")) make = createModel;
    else if (name.endsWith(".gltf")) return say("Format .gltf non pris en charge : exporte le modèle en .glb (un seul fichier).", true, 8000);
    else return say(`Format non reconnu : « ${file.name} ». Utilise un PDF ou un modèle .glb.`, true);

    say(`Chargement de « ${file.name} »…`, false, 0);
    try {
      const obj = await make(file);
      dropTestCube();
      stage.add(obj);
      say(`« ${obj.name} » ajouté. Pince pour le saisir.`);
    } catch (e) {
      say(`Impossible d'ouvrir « ${file.name} » : ${(e as Error).message}`, true, 8000);
    }
  }

  const pickFile = (accept: string) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = true;
    input.onchange = () => [...(input.files ?? [])].forEach((f) => void load(f));
    input.click();
  };

  $("btn-pdf").addEventListener("click", () => pickFile(".pdf,application/pdf"));
  $("btn-glb").addEventListener("click", () => pickFile(".glb,model/gltf-binary"));
  $("btn-cube").addEventListener("click", () => {
    if (!stage.list().some((o) => o.name === TEST_CUBE)) stage.add(createCube());
  });
  $("btn-clear").addEventListener("click", () => stage.clear());

  addEventListener("dragover", (e) => e.preventDefault());
  addEventListener("drop", (e) => {
    e.preventDefault();
    [...(e.dataTransfer?.files ?? [])].forEach((f) => void load(f));
  });
}
