import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Renderer build. The same bundle serves both the Electron renderer and the
// browser preview (demo bridge) so the interface can be evaluated anywhere.
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    target: "es2022",
  },
  server: {
    host: true,
    port: 5173,
    strictPort: false,
    // Arena previews arrive on sandbox hostnames under e2b.app.
    allowedHosts: [".e2b.app", "localhost", "127.0.0.1"],
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globals: false,
  },
});
