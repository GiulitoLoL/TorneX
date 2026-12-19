import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ command, mode }) => {
  const { VITE_API_URL } = loadEnv(
    mode,
    fileURLToPath(new URL(".", import.meta.url)),
    "VITE_",
  );
  const appVersion = command === "build" ? randomUUID() : "";

  return {
    define: {
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(appVersion),
    },
    plugins: [
      react(),
      {
        name: "app-version",
        apply: "build",
        generateBundle() {
          this.emitFile({
            type: "asset",
            fileName: "app-version.json",
            source: JSON.stringify({ version: appVersion }),
          });
        },
      },
    ],
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: VITE_API_URL?.trim() || "http://127.0.0.1:3000",
          changeOrigin: true,
        },
      },
    },
  };
});
