// Serveur HTTPS statique minimal pour tester la build sur un VPS (la caméra exige HTTPS).
// Usage : CERT=/chemin/cert.pem KEY=/chemin/key.pem ROOT=dist PORT=8443 node scripts/serve-static.mjs
// Ne sert que le contenu de ROOT, en lecture seule, sans liste de dossiers.
import { createServer } from "node:https";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = resolve(process.env.ROOT ?? "dist");
const PORT = Number(process.env.PORT ?? 8443);
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".wasm": "application/wasm", ".task": "application/octet-stream",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".map": "application/json",
};
const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".wasm", ".task", ".svg", ".map"]);

/** Charge tout en mémoire au démarrage (la build fait quelques dizaines de Mo) : aucune lecture disque par requête. */
const files = new Map();
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    const ext = extname(p);
    const raw = readFileSync(p);
    files.set("/" + p.slice(ROOT.length + 1).split(sep).join("/"), {
      type: TYPES[ext] ?? "application/octet-stream",
      raw,
      gz: COMPRESSIBLE.has(ext) ? gzipSync(raw, { level: 9 }) : null,
    });
  }
})(ROOT);

const HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
  "X-Frame-Options": "DENY",
};

createServer({ cert: readFileSync(process.env.CERT), key: readFileSync(process.env.KEY) }, (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD", ...HEADERS }).end();
    return;
  }
  let path;
  try { path = decodeURIComponent(new URL(req.url, "https://x").pathname); } catch { path = "/"; }
  if (path === "/") path = "/index.html";
  const f = files.get(path);
  if (!f) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", ...HEADERS }).end("Introuvable"); return; }
  const useGz = f.gz && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  const body = useGz ? f.gz : f.raw;
  res.writeHead(200, {
    "Content-Type": f.type,
    "Content-Length": body.length,
    "Cache-Control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    Vary: "Accept-Encoding",
    ...(useGz ? { "Content-Encoding": "gzip" } : {}),
    ...HEADERS,
  });
  res.end(req.method === "HEAD" ? undefined : body);
}).listen(PORT, () => console.log(`SPATIAL AI aperçu : https://0.0.0.0:${PORT} (${files.size} fichiers depuis ${ROOT})`));
