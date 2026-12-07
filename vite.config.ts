import autoprefixerPlugin from "autoprefixer";
import react from "@vitejs/plugin-react";
import tailwindcssPlugin from "tailwindcss";
import { defineConfig } from "vite";

export default defineConfig(() => ({
  base: "",
  build: {
    outDir: "../../.ntli/site/static/ui",
  },
  css: {
    devSourcemap: true,
    postcss: {
      plugins: [autoprefixerPlugin, tailwindcssPlugin],
    },
  },
  plugins: [react()],
  root: "./src/ui",
  server: {
    strictPort: true,
  },
}));
