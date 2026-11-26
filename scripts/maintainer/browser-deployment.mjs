import { createHash } from "node:crypto";

export function browserAssetFailure(url, status, body, baseUrl, manifest) {
  const target = new URL(url),
    base = new URL(baseUrl);
  if (target.origin !== base.origin)
    return {
      kind: "runtime",
      url,
      reason: "Unexpected external bootstrap request",
    };
  const expected = manifest.find((file) => file.path === target.pathname);
  if (!expected || target.search)
    return { kind: "runtime", url, reason: "Unexpected bootstrap asset URL" };
  if (status !== 200)
    return { kind: "asset", url, status, reason: "Bootstrap HTTP " + status };
  if (
    body.length !== expected.bytes ||
    createHash("sha256").update(body).digest("hex") !== expected.digest
  )
    return {
      kind: "asset",
      url,
      reason: "Browser bytes differ from verified build",
    };
  return null;
}

/**
 * A byte-mismatched entry can reference the previous Vite entry's hashed JS
 * and CSS. Its direct same-origin references and their failed requests are
 * delivery evidence, not runtime evidence for the verified application.
 * Everything else stays fatal, including unexpected URLs on verified HTML.
 */
export function bootstrapDeliveryFailures(failures, baseUrl, required) {
  const base = new URL(baseUrl);
  if (
    !failures.some(
      (failure) =>
        failure.kind === "asset" &&
        failure.url === base.href &&
        failure.reason === "Browser bytes differ from verified build",
    )
  )
    return failures;
  const direct = new Set();
  for (const value of required) {
    try {
      const url = new URL(value);
      if (
        url.origin === base.origin &&
        !url.search &&
        !url.hash &&
        /^\/assets\/index-[A-Za-z0-9_-]{8}\.(?:js|css)$/.test(url.pathname)
      )
        direct.add(url.href);
    } catch {
      // Malformed references do not establish a known delivery dependency.
    }
  }
  return failures.map((failure) =>
    failure.kind === "runtime" && direct.has(failure.url)
      ? {
          ...failure,
          kind: "asset",
          originalKind: "runtime",
          deliveryContext: "byte-mismatched-entry-reference",
        }
      : failure,
  );
}

export function bootstrapVerdict({ failures, pageErrors, startReady }) {
  const all = [...failures];
  // Wrong/missing delivered code cannot establish an application regression.
  // Once all delivered bytes match, runtime errors/readiness failures are fatal.
  if (!all.some((failure) => failure.kind === "asset")) {
    all.push(...pageErrors.map((reason) => ({ kind: "runtime", reason })));
    if (!startReady)
      all.push({
        kind: "runtime",
        reason: "Exact-code bootstrap did not become ready",
      });
  }
  return {
    passed: all.length === 0 && startReady,
    retryable:
      all.length > 0 && all.every((failure) => failure.kind === "asset"),
    failures: all,
    pageErrors,
    startReady,
  };
}

export async function waitForBrowserDeployment(
  observe,
  {
    attempts = 8,
    pauseMs = 2000,
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    record = async () => {},
  } = {},
) {
  if (
    !Number.isInteger(attempts) ||
    attempts < 2 ||
    attempts > 12 ||
    !Number.isFinite(pauseMs) ||
    pauseMs < 0 ||
    pauseMs > 5000
  )
    throw new Error("Invalid bounded browser convergence options");
  const observations = [];
  let consecutive = 0;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const observation = await observe(attempt);
    if (
      typeof observation?.passed !== "boolean" ||
      typeof observation?.retryable !== "boolean" ||
      (observation.passed && observation.retryable)
    )
      throw new Error("Invalid browser observation");
    observations.push({ attempt, ...observation });
    await record(observations.at(-1));
    if (observation.passed) {
      if (++consecutive === 2) return observations;
    } else {
      consecutive = 0;
      if (!observation.retryable) {
        const error = new Error(
          "Exact-code browser bootstrap failed; not a convergence retry",
        );
        error.observations = observations;
        throw error;
      }
    }
    if (attempt < attempts) await wait(pauseMs);
  }
  const error = new Error(
    "Browser-delivered bootstrap assets did not converge",
  );
  error.observations = observations;
  throw error;
}

// Shared handoff between the combined browser session and the existing gallery.
export function hostedCapture({ revision, version, baseUrl, viewport, image }) {
  return {
    revision,
    version,
    capturedAt: new Date().toISOString(),
    productionUrl: new URL(baseUrl).href,
    viewport,
    imageSha256: createHash("sha256").update(image).digest("hex"),
    workflowUrl: null,
    source: "verified-hosted-journey",
  };
}
