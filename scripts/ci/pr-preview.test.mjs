import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  assertOpenPullAtHead,
  preparePrebuiltFromDist,
  verifyPrebuiltOutputDir,
  verifyPreviewDeploymentJson,
} from "./pr-preview.mjs";

const SHA = "a".repeat(40);
const VERCEL_JSON = {
  headers: [
    {
      source: "/assets/(.*)",
      headers: [
        {
          key: "Cache-Control",
          value: "public, max-age=31536000, immutable",
        },
      ],
    },
  ],
};

test("assertOpenPullAtHead accepts open PR at matching head and rejects closed or moved PRs", () => {
  assert.deepEqual(
    assertOpenPullAtHead(
      { number: 42, state: "open", head: { sha: SHA } },
      SHA,
    ),
    { prNumber: 42, headSha: SHA },
  );
  assert.throws(
    () =>
      assertOpenPullAtHead(
        { number: 42, state: "closed", head: { sha: SHA } },
        SHA,
      ),
    /not open/,
  );
  assert.throws(
    () =>
      assertOpenPullAtHead(
        { number: 42, state: "open", head: { sha: "b".repeat(40) } },
        SHA,
      ),
    /head moved/,
  );
});

test("preparePrebuiltFromDist and verifyPrebuiltOutputDir validate static bundle and strip _headers", () => {
  const scratch = mkdtempSync(join(tmpdir(), "bac-preview-test-"));
  try {
    const distDir = join(scratch, "dist");
    const outDir = join(scratch, "out");
    mkdirSync(join(distDir, "assets"), { recursive: true });
    writeFileSync(
      join(distDir, "index.html"),
      "<!doctype html><title>ok</title>",
    );
    writeFileSync(
      join(distDir, "build-info.json"),
      JSON.stringify({ version: "0.1.0", revision: SHA }),
    );
    writeFileSync(
      join(distDir, "assets", "index-AbCd1234.js"),
      "console.log(1);",
    );
    writeFileSync(
      join(distDir, "_headers"),
      "/assets/*\n  Cache-Control: immutable\n",
    );

    const prepared = preparePrebuiltFromDist({
      distDir,
      outDir,
      expectedRevision: SHA,
      vercelJson: VERCEL_JSON,
    });
    assert.equal(prepared.fileCount, 3);

    const verified = verifyPrebuiltOutputDir({
      outputDir: outDir,
      expectedRevision: SHA,
      vercelJson: VERCEL_JSON,
    });
    assert.equal(verified.staticFiles, 3);

    assert.throws(
      () =>
        verifyPrebuiltOutputDir({
          outputDir: outDir,
          expectedRevision: "c".repeat(40),
          vercelJson: VERCEL_JSON,
        }),
      /revision mismatch/,
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("verifyPreviewDeploymentJson rejects production targets and mismatched org/project", () => {
  const previewHost = "example.com";
  const ok = verifyPreviewDeploymentJson(
    {
      id: "dpl_1",
      url: previewHost,
      readyState: "READY",
      target: null,
      projectId: "prj_bac123",
      team: { id: "team_cortex123" },
    },
    { orgId: "team_cortex123", projectId: "prj_bac123" },
  );
  assert.equal(ok.url, "https://example.com");

  assert.throws(
    () =>
      verifyPreviewDeploymentJson(
        {
          id: "dpl_prod",
          url: "branch-and-conquer.vercel.app",
          readyState: "READY",
          target: "production",
        },
        {},
      ),
    /unexpectedly targeted production/,
  );

  assert.throws(
    () =>
      verifyPreviewDeploymentJson(
        {
          id: "dpl_wrong",
          url: "other.vercel.app",
          readyState: "READY",
          projectId: "prj_other",
        },
        { projectId: "prj_bac123" },
      ),
    /projectId mismatch/,
  );
});
