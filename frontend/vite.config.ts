import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Read VITE_ settings from the repository's .env file. Only variables with
  // that prefix reach the browser, so private keys stay out of the app.
  envDir: "..",
  server: {
    port: 5173,
    strictPort: true,
  },
});
