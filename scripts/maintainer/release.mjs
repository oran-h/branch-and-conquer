import {
  assertMayPublish,
  beginRelease,
  completeRelease,
  freezeRelease,
  rollbackTarget,
  unexpectedProduction,
} from "./release-state.mjs";

export async function rollbackRelease(
  io,
  { reason, revision, rejectedRevision } = {},
) {
  const { ledger } = io;
  const main = rejectedRevision ?? (await io.main());
  ledger.save(
    "freeze-before-rollback",
    freezeRelease(
      ledger.state,
      main,
      reason ?? "Recover the previous known-good production version",
      true,
    ),
  );
  const target = rollbackTarget(ledger.state, revision);
  if (ledger.state.quarantined.includes(target.revision))
    throw new Error("Rollback target is quarantined");
  await io.rollback(target);
  ledger.save("rollback-verified", {
    ...ledger.state,
    rollback: { ...target, verifiedAt: new Date().toISOString() },
  });
  return { status: "frozen", rollback: target.revision, rejected: main };
}

export async function publishRelease(io, { recovery = false } = {}) {
  const { ledger } = io;
  const main = await io.main();
  // Once started, a release is pinned independently of later integrations.
  // A quarantined failed attempt instead requires a new recovery revision.
  const pending = ledger.state.attempt;
  const resumePending =
    pending &&
    pending.phase !== "complete" &&
    !ledger.state.quarantined.includes(pending.revision);
  const revision = resumePending ? pending.revision : main;
  if (ledger.state.mode === "frozen" && !recovery)
    return { status: "frozen", reason: ledger.state.reason, revision };
  assertMayPublish(ledger.state, revision, recovery);
  const live = await io.live();
  if (!live?.revision)
    throw new Error(
      "Production revision is unavailable; no deployment attempted",
    );
  const knownRecoveryTarget =
    recovery &&
    ledger.state.mode === "frozen" &&
    ledger.state.releases.some(
      (release) =>
        release.revision === live.revision &&
        !ledger.state.quarantined.includes(live.revision),
    );
  if (
    unexpectedProduction(ledger.state, live.revision) &&
    !knownRecoveryTarget
  ) {
    ledger.save(
      "unexpected-production",
      freezeRelease(
        ledger.state,
        revision,
        "Production changed outside the verified publisher; preserve it and investigate before recovery",
        true,
      ),
    );
    return {
      status: "frozen",
      reason: ledger.state.reason,
      revision,
      observed: live.revision,
    };
  }
  const archived = live.revision === revision && (await io.archived(revision));
  if (
    archived &&
    ledger.state.lastGood?.revision === revision &&
    ledger.state.attempt?.phase === "complete"
  )
    return { status: "current", revision };

  // A read-only control-plane failure precedes any attempted deployment.
  // Preserve the ledger; failures after begin-release still freeze normally.
  if (live.revision !== revision) await io.preflight();

  ledger.save("begin-release", beginRelease(ledger.state, revision, recovery));
  let stage = "verifying";
  function phase(next, extra = {}) {
    stage = next;
    ledger.save(next, {
      ...ledger.state,
      attempt: { ...ledger.state.attempt, ...extra, phase: next },
    });
  }
  try {
    const checked = await io.verify(revision);
    if (!resumePending && (await io.main()) !== revision) {
      ledger.save("release-superseded", { ...ledger.state, attempt: null });
      return { status: "superseded", revision };
    }
    if (live.revision !== revision) {
      phase("deploying");
      await io.deploy(checked);
    }
    phase("verifying-live");
    await io.verifyLive(revision, checked);
    const versionId = await io.version();
    phase("capturing", { versionId });
    if (!archived) {
      await io.capture(revision, checked);
      phase("archiving");
      await io.archive(checked);
    }
    ledger.save(
      "release-complete",
      completeRelease(ledger.state, {
        revision,
        versionId,
        buildDigest: checked.buildDigest,
        requirements: checked.requirements,
        verifiedAt: new Date().toISOString(),
      }),
    );
    return { status: "published", revision, versionId };
  } catch (error) {
    ledger.save("release-failed", {
      ...ledger.state,
      attempt: {
        ...ledger.state.attempt,
        phase: `${stage}-failed`,
        error: error.message,
      },
    });
    if (
      ["verifying", "deploying", "verifying-live"].includes(stage) &&
      !(stage === "verifying" && error.integrationUnavailable)
    ) {
      ledger.save(
        "freeze-failed-release",
        freezeRelease(
          ledger.state,
          revision,
          `${stage}: ${error.message}`,
          true,
        ),
      );
      if (stage !== "verifying" && ledger.state.attempt.previousGood) {
        try {
          await rollbackRelease(io, {
            reason: `Automatic recovery after ${stage} failed`,
            rejectedRevision: revision,
          });
        } catch (rollbackError) {
          ledger.save("rollback-failed", {
            ...ledger.state,
            recoveryError: rollbackError.message,
          });
        }
      }
    }
    // Capture/archive failures remain pending: a later cycle can repair the
    // same pinned release without deploying it again, even after main advances.
    throw error;
  }
}
