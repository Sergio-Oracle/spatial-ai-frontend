/**
 * Format des annotations (fichier .json, version 1) :
 * {
 *   "version": 1,
 *   "objets": [ { "nom": "octaedre", "annotations": [ { "point": [x, y, z], "texte": "Sommet" } ] } ]
 * }
 * `point` est exprimé dans le repère de l'objet : il suit l'objet quand on le déplace, l'agrandit ou le fait tourner.
 */
export interface Annotation {
  point: [number, number, number];
  texte: string;
}

export interface AnnotationEntry {
  nom: string;
  annotations: Annotation[];
}

export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_OBJECTS = 50;
export const MAX_PER_OBJECT = 200;
export const MAX_TEXT = 120;
const MAX_COORD = 1e6;

const UNSAFE_CHARS = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e]", "g");

/** Retire les caractères de contrôle et normalise les espaces : le texte vient d'un fichier non fiable. */
export function cleanText(raw: string): string {
  return raw.replace(UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Lit et valide un fichier d'annotations. Lève une Error en français au premier problème. */
export function parseAnnotationFile(text: string): AnnotationEntry[] {
  if (text.length > MAX_FILE_BYTES) throw new Error("fichier trop volumineux (1 Mo maximum)");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("ce n'est pas un fichier JSON valide");
  }
  if (!isObj(data) || data.version !== 1) throw new Error("format non reconnu (attendu : « version »: 1)");
  if (!Array.isArray(data.objets)) throw new Error("« objets » manquant");
  if (data.objets.length > MAX_OBJECTS) throw new Error(`trop d'objets (${MAX_OBJECTS} maximum)`);

  return data.objets.map((o, i): AnnotationEntry => {
    if (!isObj(o) || typeof o.nom !== "string" || !o.nom.trim() || o.nom.length > 200) throw new Error(`objet n°${i + 1} : « nom » invalide`);
    if (!Array.isArray(o.annotations)) throw new Error(`« ${o.nom} » : « annotations » manquant`);
    if (o.annotations.length > MAX_PER_OBJECT) throw new Error(`« ${o.nom} » : trop d'annotations (${MAX_PER_OBJECT} maximum)`);
    const annotations = o.annotations.map((a, j): Annotation => {
      const where = `« ${o.nom} », annotation n°${j + 1}`;
      if (!isObj(a)) throw new Error(`${where} : format invalide`);
      const p = a.point;
      if (!Array.isArray(p) || p.length !== 3 || !p.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= MAX_COORD))
        throw new Error(`${where} : « point » doit être [x, y, z] (nombres)`);
      if (typeof a.texte !== "string") throw new Error(`${where} : « texte » manquant`);
      const texte = cleanText(a.texte);
      if (!texte) throw new Error(`${where} : « texte » vide`);
      return { point: [p[0], p[1], p[2]], texte };
    });
    return { nom: o.nom.trim(), annotations };
  });
}

/** Sérialise pour l'export ; les objets sans annotation sont omis. */
export function serializeAnnotations(entries: AnnotationEntry[]): string {
  const objets = entries
    .filter((e) => e.annotations.length > 0)
    .map((e) => ({ nom: e.nom, annotations: e.annotations.map((a) => ({ point: a.point.map((n) => Math.round(n * 1e4) / 1e4), texte: a.texte })) }));
  return JSON.stringify({ version: 1, objets }, null, 2);
}
