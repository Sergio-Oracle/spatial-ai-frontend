import { cleanText, MAX_PER_OBJECT, MAX_TEXT, parseAnnotationFile, serializeAnnotations } from "../objects/annotation-data";
import { createCube } from "../objects/cube";
import { createModel } from "../objects/model";
import { createSlides } from "../objects/slides";
import type { SceneObject } from "../objects/types";
import type { Stage } from "../three/stage";

const MAX_BYTES = 200 * 1024 * 1024;
const TEST_CUBE = "Cube de test";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Barre d'outils : ouvrir un PDF ou un modèle 3D (bouton ou glisser-déposer), annoter, exporter/importer les notes, tout retirer. Rien n'est envoyé hors du navigateur. */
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

  // ---- annotations --------------------------------------------------------------------------

  let annotating = false;
  const annotBtn = $("btn-annot");
  const canvas = stage.renderer.domElement;
  const setAnnotating = (on: boolean) => {
    annotating = on;
    annotBtn.setAttribute("aria-pressed", String(on));
    canvas.style.cursor = on ? "crosshair" : "";
    if (on) say("Mode annotation : clique sur un objet 3D pour poser une étiquette, sur une étiquette pour la supprimer. Échap pour quitter.", false, 6000);
    else toast.className = "";
  };

  /** Petite zone de saisie posée près du clic. Renvoie le texte validé (nettoyé), ou null si annulé. */
  function askText(x: number, y: number): Promise<string | null> {
    return new Promise((resolve) => {
      const box = document.createElement("div");
      box.id = "note-input";
      box.style.left = `${Math.min(x, innerWidth - 300)}px`;
      box.style.top = `${Math.min(y + 12, innerHeight - 70)}px`;
      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = MAX_TEXT;
      input.placeholder = "Texte de l'étiquette";
      input.setAttribute("aria-label", "Texte de l'étiquette");
      const hint = document.createElement("small");
      hint.textContent = "Entrée : valider · Échap : annuler";
      box.append(input, hint);
      document.body.append(box);
      input.focus();
      // Idempotent : retirer le champ de la page déclenche « blur », qui rappellerait done() pendant sa propre exécution.
      let finished = false;
      const done = (value: string | null) => {
        if (finished) return;
        finished = true;
        resolve(value);
        box.remove();
      };
      input.addEventListener("keydown", (e) => {
        e.stopPropagation(); // ni flèches (pages) ni Échap global pendant la saisie
        if (e.key === "Enter") done(cleanText(input.value) || null);
        else if (e.key === "Escape") done(null);
      });
      input.addEventListener("blur", () => done(null));
    });
  }

  let asking = false;
  canvas.addEventListener("click", async (e) => {
    if (!annotating || asking) return;
    const note = stage.pickNote(e.clientX, e.clientY);
    if (note) {
      stage.annotations.remove(note);
      return;
    }
    const hit = stage.pickSurface(e.clientX, e.clientY);
    if (!hit) return say("Clique sur un objet 3D (un document PDF ne reçoit pas d'étiquettes).", true, 3000);
    if (stage.annotations.count(hit.obj.id) >= MAX_PER_OBJECT) return say(`Limite atteinte : ${MAX_PER_OBJECT} étiquettes par objet.`, true);
    asking = true;
    const texte = await askText(e.clientX, e.clientY);
    asking = false;
    if (texte) stage.annotations.add(hit.obj, { point: hit.point, texte });
  });
  annotBtn.addEventListener("click", () => setAnnotating(!annotating));
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && annotating) setAnnotating(false);
  });

  const notesBtn = $("btn-notes");
  notesBtn.addEventListener("click", () => {
    stage.annotations.setVisible(!stage.annotations.shown);
    notesBtn.textContent = stage.annotations.shown ? "Masquer les notes" : "Afficher les notes";
  });

  $("btn-export").addEventListener("click", () => {
    const entries = stage.list().filter((o) => o.annotatable).map((o) => ({ nom: o.name, annotations: stage.annotations.list(o.id) }));
    if (!entries.some((e) => e.annotations.length)) return say("Aucune étiquette à exporter.", true);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([serializeAnnotations(entries)], { type: "application/json" }));
    a.download = "annotations.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    say("Étiquettes exportées dans annotations.json.");
  });

  /** Applique un fichier d'annotations : par nom d'objet, sans distinction de casse. Remplace les étiquettes existantes de l'objet. */
  async function importNotes(file: File) {
    if (file.size > 1024 * 1024) return say(`« ${file.name} » : fichier trop volumineux (1 Mo maximum).`, true);
    let entries;
    try {
      entries = parseAnnotationFile(await file.text());
    } catch (err) {
      return say(`« ${file.name} » refusé : ${(err as Error).message}.`, true, 8000);
    }
    let applied = 0;
    const missing: string[] = [];
    for (const entry of entries) {
      const targets = stage.list().filter((o) => o.annotatable && o.name.toLowerCase() === entry.nom.toLowerCase());
      if (!targets.length) {
        missing.push(entry.nom);
        continue;
      }
      for (const o of targets) {
        stage.annotations.removeAllFor(o.id);
        for (const a of entry.annotations) stage.annotations.add(o, a);
        applied += entry.annotations.length;
      }
    }
    if (missing.length) say(`${applied} étiquette(s) appliquée(s). Objet(s) introuvable(s) : ${missing.join(", ")} — ouvre d'abord le modèle du même nom.`, applied === 0, 9000);
    else say(`${applied} étiquette(s) appliquée(s).`);
  }

  // ---- fichiers -----------------------------------------------------------------------------

  async function load(file: File) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".json")) return importNotes(file);
    if (file.size > MAX_BYTES) return say(`« ${file.name} » dépasse 200 Mo.`, true);
    let make: ((f: File) => Promise<SceneObject>) | null = null;
    if (name.endsWith(".pdf")) make = createSlides;
    else if (name.endsWith(".glb")) make = createModel;
    else if (name.endsWith(".gltf")) return say("Format .gltf non pris en charge : exporte le modèle en .glb (un seul fichier).", true, 8000);
    else return say(`Format non reconnu : « ${file.name} ». Utilise un PDF, un modèle .glb ou un fichier d'annotations .json.`, true);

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
  $("btn-import").addEventListener("click", () => pickFile(".json,application/json"));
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
