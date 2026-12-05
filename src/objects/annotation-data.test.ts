import { describe, expect, it } from "vitest";
import { cleanText, MAX_FILE_BYTES, MAX_PER_OBJECT, MAX_TEXT, parseAnnotationFile, serializeAnnotations } from "./annotation-data";

const ok = (o: unknown) => JSON.stringify(o);
const base = { version: 1, objets: [{ nom: "octaedre", annotations: [{ point: [0, 1, 0], texte: "Sommet" }] }] };

describe("parseAnnotationFile", () => {
  it("lit un fichier valide", () => {
    expect(parseAnnotationFile(ok(base))).toEqual([{ nom: "octaedre", annotations: [{ point: [0, 1, 0], texte: "Sommet" }] }]);
  });
  it("aller-retour export → import", () => {
    const entries = parseAnnotationFile(ok(base));
    expect(parseAnnotationFile(serializeAnnotations(entries))).toEqual(entries);
  });
  it("l'export arrondit les coordonnées et omet les objets sans annotation", () => {
    const out = JSON.parse(serializeAnnotations([{ nom: "a", annotations: [{ point: [0.123456789, 1, 2], texte: "x" }] }, { nom: "vide", annotations: [] }]));
    expect(out.objets).toHaveLength(1);
    expect(out.objets[0].annotations[0].point[0]).toBe(0.1235);
  });
  it.each([
    ["JSON invalide", "{pas du json"],
    ["mauvaise version", ok({ ...base, version: 2 })],
    ["version absente", ok({ objets: [] })],
    ["objets absent", ok({ version: 1 })],
    ["un tableau à la racine", "[]"],
    ["nom vide", ok({ version: 1, objets: [{ nom: " ", annotations: [] }] })],
    ["annotations absent", ok({ version: 1, objets: [{ nom: "a" }] })],
    ["point à 2 valeurs", ok({ version: 1, objets: [{ nom: "a", annotations: [{ point: [1, 2], texte: "t" }] }] })],
    ["point non numérique", ok({ version: 1, objets: [{ nom: "a", annotations: [{ point: [1, "2", 3], texte: "t" }] }] })],
    ["coordonnée démesurée", ok({ version: 1, objets: [{ nom: "a", annotations: [{ point: [1e9, 0, 0], texte: "t" }] }] })],
    ["texte manquant", ok({ version: 1, objets: [{ nom: "a", annotations: [{ point: [0, 0, 0] }] }] })],
    ["texte vide après nettoyage", ok({ version: 1, objets: [{ nom: "a", annotations: [{ point: [0, 0, 0], texte: "\u0000\u0007  " }] }] })],
  ])("refuse : %s", (_n, input) => {
    expect(() => parseAnnotationFile(input)).toThrow();
  });
  it("refuse NaN/Infinity (JSON n'en connaît pas, mais 1e999 devient Infinity)", () => {
    expect(() => parseAnnotationFile('{"version":1,"objets":[{"nom":"a","annotations":[{"point":[1e999,0,0],"texte":"t"}]}]}')).toThrow();
  });
  it("refuse un fichier trop gros ou trop d'annotations", () => {
    expect(() => parseAnnotationFile(" ".repeat(MAX_FILE_BYTES + 1))).toThrow(/volumineux/);
    const many = Array.from({ length: MAX_PER_OBJECT + 1 }, () => ({ point: [0, 0, 0], texte: "t" }));
    expect(() => parseAnnotationFile(ok({ version: 1, objets: [{ nom: "a", annotations: many }] }))).toThrow(/trop d'annotations/);
  });
  it("nomme l'objet et le rang de l'annotation fautive", () => {
    expect(() => parseAnnotationFile(ok({ version: 1, objets: [{ nom: "robot", annotations: [{ point: [0, 0, 0], texte: "ok" }, { point: [0, 0], texte: "x" }] }] }))).toThrow(/robot.*n°2/);
  });
  it("neutralise le HTML : le texte reste du texte (il n'est jamais injecté dans la page)", () => {
    const [e] = parseAnnotationFile(ok({ version: 1, objets: [{ nom: "a", annotations: [{ point: [0, 0, 0], texte: "<img src=x onerror=alert(1)>" }] }] }));
    expect(e.annotations[0].texte).toBe("<img src=x onerror=alert(1)>"); // conservé tel quel : le rendu se fait dans un canvas
  });
});

describe("cleanText", () => {
  it("retire contrôles et caractères invisibles, normalise les espaces, tronque", () => {
    expect(cleanText("a\u0000b\u200bc\n\t d")).toBe("a b c d");
    expect(cleanText("x".repeat(500))).toHaveLength(MAX_TEXT);
  });
});
