import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";
import project from "../../package.json" with { type: "json" };

let revision = process.env.VERCEL_GIT_COMMIT_SHA || "local";
try {
  revision = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
} catch {
  // Source archives without Git metadata still support local development.
}
const build = { version: project.version, revision };

export default defineConfig({
  define: { __BUILD_INFO__: JSON.stringify(build) },
  plugins: [
    {
      name: "build-information",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "build-info.json",
          source: JSON.stringify(build),
        });
      },
    },
  ],
});
