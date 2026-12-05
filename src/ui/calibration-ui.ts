import { Calibrator, DEFAULT_BOX, parseStoredBox, type ControlBox, type GestureEngine } from "../gesture-engine";
import { clearToast, say } from "./toast";

const STORAGE_KEY = "spatial-ai.controlBox.v1";

const same = (a: ControlBox, b: ControlBox) => a.x0 === b.x0 && a.x1 === b.x1 && a.y0 === b.y0 && a.y1 === b.y1;

/** Stockage du navigateur : peut être absent ou refusé (navigation privée) sans que l'application en souffre. */
const store = {
  read: (): string | null => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  },
  write: (box: ControlBox | null) => {
    try {
      if (box) localStorage.setItem(STORAGE_KEY, JSON.stringify(box));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* tant pis : la zone vaut pour cette session seulement */
    }
  },
};

/**
 * Calibration de la zone de contrôle : l'utilisateur pince aux deux extrémités de sa zone confortable.
 * Le résultat est mémorisé dans ce navigateur (jamais envoyé nulle part).
 */
export function setupCalibration(engine: GestureEngine) {
  const calibrator = new Calibrator();
  const calBtn = document.getElementById("btn-calib") as HTMLButtonElement;
  const resetBtn = document.getElementById("btn-calib-reset") as HTMLButtonElement;

  const saved = parseStoredBox(store.read());
  if (saved) engine.setBox(saved);
  else if (store.read() !== null) store.write(null); // valeur illisible ou piégée : on la jette

  const refresh = () => {
    calBtn.setAttribute("aria-pressed", String(calibrator.active));
    resetBtn.disabled = same(engine.getBox(), DEFAULT_BOX);
  };

  const instructions = () =>
    calibrator.step === 1
      ? "Calibration 1/2 : pince au coin HAUT-GAUCHE de la zone où ta main est à l'aise (à ta portée, sans tendre le bras). Échap pour annuler."
      : "Calibration 2/2 : pince au coin BAS-DROIT de cette zone. Échap pour annuler.";

  const begin = () => {
    calibrator.start();
    say(instructions(), false, 0);
    refresh();
  };
  const cancel = (text?: string) => {
    calibrator.cancel();
    if (text) say(text);
    else clearToast();
    refresh();
  };

  calBtn.addEventListener("click", () => (calibrator.active ? cancel("Calibration annulée.") : begin()));
  resetBtn.addEventListener("click", () => {
    if (calibrator.active) calibrator.cancel();
    engine.setBox({ ...DEFAULT_BOX });
    store.write(null);
    say("Zone de contrôle remise par défaut.");
    refresh();
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && calibrator.active) cancel("Calibration annulée.");
  });
  refresh();

  return {
    get active() {
      return calibrator.active;
    },
    get firstCorner() {
      return calibrator.firstCorner;
    },
    /** À appeler pour chaque pincement pendant la calibration. */
    pinch(raw: { x: number; y: number } | undefined) {
      const r = calibrator.pinch(raw);
      if (r.kind === "first") say(instructions(), false, 0);
      else if (r.kind === "too-small") say("Zone trop petite : recommence en pinçant deux coins bien écartés (haut-gauche puis bas-droite).", true, 0);
      else if (r.kind === "done") {
        engine.setBox(r.box);
        store.write(r.box);
        say("Zone de contrôle enregistrée dans ce navigateur. Les bords de la zone atteignent maintenant les bords de l'écran.");
      }
      refresh();
    },
    describe(): string {
      const b = engine.getBox();
      const pct = (v: number) => `${Math.round(v * 100)}`;
      const where = `x ${pct(b.x0)}–${pct(b.x1)} %, y ${pct(b.y0)}–${pct(b.y1)} %`;
      if (calibrator.active) return `<b>calibration ${calibrator.step}/2</b>`;
      return same(b, DEFAULT_BOX) ? `par défaut (${where})` : `<b>calibrée</b> (${where})`;
    },
  };
}
