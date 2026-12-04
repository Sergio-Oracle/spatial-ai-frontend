import { defineConfig } from "vite";

export default defineConfig({
  server: { port: 5173, strictPort: true },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
