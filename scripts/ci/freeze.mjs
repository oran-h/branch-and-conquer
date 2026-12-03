import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  assertPrNumber,
  assertRepository,
  assertSha,
  createGitHubClient,
  isPositiveInt,
  isValidSha,
} from "./github.mjs";

export const FREEZE_SCHEMA_VERSION = 1;
export const FREEZE_BRANCH = "ops-state";
export const FREEZE_PATH = "release-freeze.json";

export function parseFreezeState(raw) {
  let data;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error("Invalid release-freeze.json: malformed JSON");
    }
  } else {
    data = raw;
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid release-freeze.json: expected object");
  }
  if (data.schema !== FREEZE_SCHEMA_VERSION) {
    throw new Error(
      `Invalid release-freeze.json: unsupported schema ${String(data.schema)}`,
    );
  }
  if (typeof data.frozen !== "boolean") {
    throw new Error("Invalid release-freeze.json: frozen must be boolean");
  }
  if (typeof data.reason !== "string" || !data.reason.trim()) {
    throw new Error("Invalid release-freeze.json: reason must be non-empty");
  }
  if (
    typeof data.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(data.updatedAt))
  ) {
    throw new Error(
      "Invalid release-freeze.json: updatedAt must be a valid ISO timestamp",
    );
  }
  if (typeof data.updatedBy !== "string" || !data.updatedBy.trim()) {
    throw new Error("Invalid release-freeze.json: updatedBy must be non-empty");
  }

  const quarantinedSha = data.quarantinedSha ?? null;
  if (quarantinedSha !== null) {
    if (!data.frozen) {
      throw new Error(
        "Invalid release-freeze.json: quarantinedSha is only allowed while frozen",
      );
    }
    if (!isValidSha(quarantinedSha)) {
      throw new Error(
        "Invalid release-freeze.json: quarantinedSha must be a 40-char SHA or null",
      );
    }
  }

  const repair = data.repair ?? null;
  if (repair !== null) {
    if (!data.frozen) {
      throw new Error(
        "Invalid release-freeze.json: repair is only allowed while frozen",
      );
    }
    if (
      typeof repair !== "object" ||
      Array.isArray(repair) ||
      !isPositiveInt(repair.pr) ||
      !isValidSha(repair.headSha)
    ) {
      throw new Error(
        "Invalid release-freeze.json: repair must specify valid pr and headSha",
      );
    }
  }

  return {
    schema: FREEZE_SCHEMA_VERSION,
    frozen: data.frozen,
    reason: data.reason.trim(),
    updatedAt: data.updatedAt,
    updatedBy: data.updatedBy.trim(),
    quarantinedSha,
    repair: repair ? { pr: repair.pr, headSha: repair.headSha } : null,
  };
}

export function freezeBlocks(freezeState, { prNumber, headSha } = {}) {
  if (!freezeState || typeof freezeState !== "object") {
    return {
      blocked: true,
      reason: "Release freeze state is missing or invalid (fail-closed)",
      repairAllowed: false,
    };
  }
  if (freezeState.schema !== FREEZE_SCHEMA_VERSION) {
    return {
      blocked: true,
      reason: "Unsupported release freeze schema (fail-closed)",
      repairAllowed: false,
    };
  }
  if (freezeState.frozen === false) {
    return { blocked: false, reason: null, repairAllowed: false };
  }
  if (freezeState.frozen === true) {
    if (
      freezeState.repair &&
      isPositiveInt(prNumber) &&
      isValidSha(headSha) &&
      freezeState.repair.pr === prNumber &&
      freezeState.repair.headSha === headSha
    ) {
      return { blocked: false, reason: null, repairAllowed: true };
    }
    return {
      blocked: true,
      reason: freezeState.reason || "Release lane is frozen",
      repairAllowed: false,
    };
  }
  return {
    blocked: true,
    reason: "Invalid release freeze flag (fail-closed)",
    repairAllowed: false,
  };
}

export function computeNextFreezeState(
  currentState,
  action,
  {
    reason,
    updatedBy,
    now = new Date().toISOString(),
    quarantinedSha = null,
    repairPr = null,
    repairHeadSha = null,
  } = {},
) {
  if (!Number.isFinite(Date.parse(now))) {
    throw new Error(`Invalid timestamp: ${String(now)}`);
  }
  if (typeof updatedBy !== "string" || !updatedBy.trim()) {
    throw new Error("updatedBy is required");
  }

  if (action === "freeze") {
    if (typeof reason !== "string" || !reason.trim()) {
      throw new Error("Freeze requires a non-empty reason");
    }
    if (quarantinedSha !== null && !isValidSha(quarantinedSha)) {
      throw new Error("quarantinedSha must be a 40-char SHA or null");
    }
    return parseFreezeState({
      schema: FREEZE_SCHEMA_VERSION,
      frozen: true,
      reason: reason.trim(),
      updatedAt: now,
      updatedBy: updatedBy.trim(),
      quarantinedSha,
      repair: null,
    });
  }

  if (action === "allow-repair") {
    if (!currentState?.frozen) {
      throw new Error("allow-repair requires the release lane to be frozen");
    }
    const pr = assertPrNumber(repairPr);
    const headSha = assertSha(repairHeadSha, "repair head SHA");
    return parseFreezeState({
      schema: FREEZE_SCHEMA_VERSION,
      frozen: true,
      reason:
        typeof reason === "string" && reason.trim()
          ? reason.trim()
          : currentState.reason,
      updatedAt: now,
      updatedBy: updatedBy.trim(),
      quarantinedSha: currentState.quarantinedSha ?? null,
      repair: { pr, headSha },
    });
  }

  if (action === "unfreeze") {
    const nextReason =
      typeof reason === "string" && reason.trim()
        ? reason.trim()
        : "Release freeze lifted";
    return parseFreezeState({
      schema: FREEZE_SCHEMA_VERSION,
      frozen: false,
      reason: nextReason,
      updatedAt: now,
      updatedBy: updatedBy.trim(),
      quarantinedSha: null,
      repair: null,
    });
  }

  throw new Error(`Unknown freeze action: ${String(action)}`);
}

export async function readFreezeState(
  client,
  repository,
  { branch = FREEZE_BRANCH, path = FREEZE_PATH } = {},
) {
  const file = await client.getFileContent(repository, path, branch);
  if (!file) {
    return {
      exists: false,
      sha: null,
      state: null,
      error: `Missing ${path} on ${branch} (fail-closed)`,
    };
  }
  try {
    return {
      exists: true,
      sha: file.sha,
      state: parseFreezeState(file.content),
      error: null,
    };
  } catch (error) {
    return {
      exists: true,
      sha: file.sha,
      state: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function writeFreezeState(
  client,
  repository,
  action,
  options = {},
) {
  const branch = options.branch ?? FREEZE_BRANCH;
  const path = options.path ?? FREEZE_PATH;
  const current = await readFreezeState(client, repository, { branch, path });
  if (action === "allow-repair" && !current.state) {
    throw new Error(
      current.error ?? "Cannot allow repair without a valid freeze record",
    );
  }
  const next = computeNextFreezeState(current.state, action, options);
  const message =
    options.commitMessage ??
    `ops-state: ${action} (${next.reason.slice(0, 72)})`;
  await client.putFileContent(repository, path, {
    branch,
    message,
    content: `${JSON.stringify(next, null, 2)}\n`,
    sha: current.sha ?? undefined,
  });
  return next;
}

export function evaluateMainHead(refData, expectedSha) {
  assertSha(expectedSha, "expected SHA");
  const liveSha = refData?.object?.sha;
  if (!isValidSha(liveSha)) {
    throw new Error("Could not resolve live heads/main SHA (fail-closed)");
  }
  return {
    current: liveSha === expectedSha,
    liveSha,
    expectedSha,
  };
}

async function main() {
  const action = process.argv[2];
  const repository = assertRepository(process.env.REPOSITORY);
  const client = createGitHubClient({ token: process.env.GH_TOKEN });

  if (action === "check-main-head") {
    const expectedSha = assertSha(process.env.EXPECTED_SHA, "EXPECTED_SHA");
    const refData = await client.getRef(repository, "heads/main");
    const result = evaluateMainHead(refData, expectedSha);
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        `superseded=${result.current ? "false" : "true"}\nlive_sha=${result.liveSha}\n`,
        "utf8",
      );
    }
    if (result.current) {
      console.log(`heads/main matches ${expectedSha}`);
    } else {
      console.log(
        `Superseded: heads/main is ${result.liveSha}, skipping older release ${expectedSha}`,
      );
    }
    return;
  }

  if (action === "status") {
    const record = await readFreezeState(client, repository);
    console.log(JSON.stringify(record, null, 2));
    return;
  }

  const next = await writeFreezeState(client, repository, action, {
    reason: process.env.FREEZE_REASON,
    updatedBy: process.env.UPDATED_BY ?? process.env.GITHUB_ACTOR ?? "ci",
    quarantinedSha: process.env.QUARANTINED_SHA || null,
    repairPr: process.env.REPAIR_PR ? Number(process.env.REPAIR_PR) : null,
    repairHeadSha: process.env.REPAIR_HEAD_SHA || null,
  });
  console.log(JSON.stringify(next, null, 2));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
