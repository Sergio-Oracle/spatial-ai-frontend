/** Message court affiché en haut à droite. `ms` = 0 : reste jusqu'au prochain message ou jusqu'à `clearToast`. */
let hideTimer = 0;

export function say(text: string, error = false, ms = 5000): void {
  const toast = document.getElementById("toast")!;
  toast.textContent = text;
  toast.className = error ? "show err" : "show";
  clearTimeout(hideTimer);
  if (ms > 0) hideTimer = window.setTimeout(() => (toast.className = ""), ms);
}

export function clearToast(): void {
  clearTimeout(hideTimer);
  document.getElementById("toast")!.className = "";
}
