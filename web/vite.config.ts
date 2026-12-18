import { fileURLToPath, URL } from "node:url";

import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import vueDevTools from "vite-plugin-vue-devtools";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), vueDevTools(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    // The app talks to one origin. In development the API is proxied so cookies and CSP behave as in production.
    proxy: {
      "/api": {
        target: process.env["API_PROXY_TARGET"] ?? "http://localhost:3000",
        changeOrigin: false,
      },
      "/webhooks": {
        target: process.env["API_PROXY_TARGET"] ?? "http://localhost:3000",
        changeOrigin: false,
      },
    },
  },
});
