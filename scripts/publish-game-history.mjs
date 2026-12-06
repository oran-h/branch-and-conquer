import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { historyPublication, HISTORY_BRANCH } from "./game-history.mjs";

const [source] = process.argv.slice(2);
const repository = process.env.GITHUB_REPOSITORY;
const token = process.env.GH_TOKEN;
if (!source || repository !== "oran-h/branch-and-conquer" || !token) {
  throw new Error("Expected capture directory and project repository token");
}
const capture = JSON.parse(
  await readFile(resolve(source, "capture.json"), "utf8"),
);
const image = await readFile(resolve(source, "game.jpg"));
const root = `https://api.github.com/repos/${repository}`;
async function api(path, method = "GET", body, allowMissing = false) {
  const response = await fetch(`${root}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (allowMissing && response.status === 404) return null;
  if (!response.ok)
    throw new Error(`GitHub ${method} ${path}: ${response.status}`);
  return response.json();
}

const ref = await api(
  `/git/ref/heads/${HISTORY_BRANCH}`,
  "GET",
  undefined,
  true,
);
const parent = ref ? await api(`/git/commits/${ref.object.sha}`) : null;
let entries = [];
if (ref) {
  // Read using the immutable branch head. A concurrent write is rejected below.
  const index = await api(`/contents/releases.json?ref=${ref.object.sha}`);
  entries = JSON.parse(Buffer.from(index.content, "base64").toString("utf8"));
}
const { files, added, latestRevision } = await historyPublication({
  entries,
  capture,
  image,
  repository,
  readRecordedImage: async (revision) => {
    if (!ref) throw new Error("No recorded production image exists");
    const archived = await api(
      `/contents/images/${revision}.jpg?ref=${ref.object.sha}`,
    );
    const blob = await api(`/git/blobs/${archived.sha}`);
    if (blob.encoding !== "base64")
      throw new Error("Unsupported archived image encoding");
    return Buffer.from(blob.content, "base64");
  },
});
if (!added) {
  // Backfill aliases for existing releases without a deployment or recapture.
  // Compare immutable Git blob identities so identical retries create no commit.
  for (const [path, content] of files) {
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const expected = createHash("sha1")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex");
    const existing = await api(
      `/contents/${path}?ref=${ref.object.sha}`,
      "GET",
      undefined,
      true,
    );
    if (existing?.type === "file" && existing.sha === expected)
      files.delete(path);
  }
  if (!files.size) {
    console.log(
      `Production ${capture.revision} and latest image already recorded`,
    );
    process.exit(0);
  }
}
const tree = [];
for (const [path, content] of files) {
  const blob = await api("/git/blobs", "POST", {
    content: Buffer.isBuffer(content) ? content.toString("base64") : content,
    encoding: Buffer.isBuffer(content) ? "base64" : "utf-8",
  });
  tree.push({ path, mode: "100644", type: "blob", sha: blob.sha });
}
const nextTree = await api("/git/trees", "POST", {
  ...(parent ? { base_tree: parent.tree.sha } : {}),
  tree,
});
const commit = await api("/git/commits", "POST", {
  message: added
    ? `Record production ${capture.revision.slice(0, 7)}`
    : `Reconcile latest production image ${latestRevision.slice(0, 7)}`,
  tree: nextTree.sha,
  parents: ref ? [ref.object.sha] : [],
});
if (ref) {
  // No force: a competing publisher cannot erase another capture.
  await api(`/git/refs/heads/${HISTORY_BRANCH}`, "PATCH", {
    sha: commit.sha,
    force: false,
  });
} else {
  await api("/git/refs", "POST", {
    ref: `refs/heads/${HISTORY_BRANCH}`,
    sha: commit.sha,
  });
}
console.log(
  added
    ? `Recorded production ${capture.revision} on ${HISTORY_BRANCH}`
    : `Reconciled latest production image ${latestRevision} on ${HISTORY_BRANCH}`,
);
