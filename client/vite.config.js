import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  server: {
    port: 5173,
    // Forward API calls to the Express server so cookies stay same-origin in development
    proxy: { "/api": { target: "http://localhost:5001", changeOrigin: true } },
  },
});
