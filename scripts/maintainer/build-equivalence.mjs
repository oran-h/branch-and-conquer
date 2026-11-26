import { createHash } from "node:crypto";
import { deploymentManifest } from "./deployed-assets.mjs";
import { readArtifact } from "./artifacts.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

// Compare data, never execute generated JavaScript. The source trees must have
// been compared separately. Only revision stamps and Vite content-hash names
// may differ; arbitrary generated code, assets or file additions may not.
function canonicalBuild(work, revision) {
  const manifest = deploymentManifest(work, revision);
  const replacements = new Map([[revision, "<verified-revision>"]]);
  const names = new Map();
  for (const file of manifest) {
    const logical = file.path.replace(
      /-([A-Za-z0-9_-]{8})(\.(?:js|css))$/,
      "-<vite-hash>$2",
    );
    if (names.has(logical)) throw new Error("Ambiguous build asset names");
    names.set(logical, file.path);
    if (logical !== file.path) {
      const actualName = file.path.split("/").at(-1);
      const logicalName = logical.split("/").at(-1);
      if (replacements.has(actualName))
        throw new Error("Ambiguous build asset references");
      replacements.set(actualName, logicalName);
    }
  }
  const normalize = (text) => {
    // One pass prevents replacing text introduced by a previous replacement.
    const keys = [...replacements.keys()].sort((a, b) => b.length - a.length);
    const expression = new RegExp(
      keys.map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
      "g",
    );
    return text.replace(expression, (value) => replacements.get(value));
  };
  return [...names]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, actual]) => {
      const bytes = readArtifact(
        work,
        "apps/web/dist/" +
          (actual === "/" ? "index.html" : decodeURIComponent(actual.slice(1))),
      );
      const text = actual === "/" || /\.(?:html|js|css|json)$/.test(actual);
      if (text && !Buffer.from(bytes.toString("utf8")).equals(bytes))
        throw new Error("Build text must be valid UTF-8");
      return {
        path,
        digest: hash(text ? normalize(bytes.toString("utf8")) : bytes),
      };
    });
}

export function equivalentBuilds(candidateWork, candidate, mainWork, main) {
  if (!/^[a-f0-9]{40}$/.test(candidate) || !/^[a-f0-9]{40}$/.test(main))
    throw new Error("Build equivalence needs exact revisions");
  const before = canonicalBuild(candidateWork, candidate);
  const after = canonicalBuild(mainWork, main);
  if (JSON.stringify(before) !== JSON.stringify(after))
    throw new Error("Actual-main build differs from the tested candidate");
  return {
    schema: 1,
    candidate,
    main,
    files: after.length,
    digest: hash(JSON.stringify(after)),
  };
}
