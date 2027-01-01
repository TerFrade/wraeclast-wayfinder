import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The first file has the code that the page needs at the start. The code of the passive tree is a file of its own, and it loads with the step "3. Tree".
  // The build warns if a file is larger than this limit in kB.
  build: { chunkSizeWarningLimit: 900 },
});
