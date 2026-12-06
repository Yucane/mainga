import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Cada build recebe um identificador novo. O site compara-o com /version.json
// e actualiza-se sozinho quando há uma versão mais recente.
const buildId = String(Date.now());

function versionFile() {
  return {
    name: "mainga-version-file",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ id: buildId }) });
    },
  };
}

export default defineConfig({
  plugins: [react(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(buildId) },
});
