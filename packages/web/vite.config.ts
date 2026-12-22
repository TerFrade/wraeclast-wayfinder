import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The page needs almost all of its code at the start, so more files do not help. The build warns again if the code grows.
  build: { chunkSizeWarningLimit: 900 },
});
