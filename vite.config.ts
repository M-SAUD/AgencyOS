import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(root, "src") } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react-vendor", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: "motion-vendor", test: /node_modules[\\/](motion|motion-dom|motion-utils|framer-motion)[\\/]/, priority: 25 },
            { name: "board-vendor", test: /node_modules[\\/]@dnd-kit[\\/]/, priority: 20 },
            { name: "ui-vendor", test: /node_modules[\\/](@radix-ui|radix-ui|lucide-react)[\\/]/, priority: 15 },
            { name: "vendor", test: /node_modules/, priority: 5 },
          ],
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": { target: "http://127.0.0.1:8787", changeOrigin: true },
      "/manifest.webmanifest": { target: "http://127.0.0.1:8787", changeOrigin: true },
    },
  },
});
