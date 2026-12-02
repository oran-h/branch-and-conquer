import { chromium, expect } from "@playwright/test";
import {
  mkdirSync,
  writeFileSync,
  lstatSync,
  existsSync,
  copyFileSync,
  readFileSync,
} from "node:fs";
import { resolve, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { productionJourney } from "./production-journey.mjs";
import { deploymentManifest } from "./deployed-assets.mjs";
import {
  browserAssetFailure,
  bootstrapDeliveryFailures,
  hostedCapture,
  bootstrapVerdict,
  waitForBrowserDeployment,
} from "./browser-deployment.mjs";

export function browserBootstrapObserver(
  browser,
  baseUrl,
  manifest,
  revision,
  output,
  options = {},
) {
  const base = new URL(baseUrl);
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.pathname !== "/" ||
    base.search ||
    base.hash ||
    !/^[a-f0-9]{40}$/.test(revision)
  )
    throw new Error("Expected an ordinary origin and full revision");
  return async (attempt) => {
    const folder = resolve(
      output,
      "attempt-" + String(attempt).padStart(2, "0"),
    );
    mkdirSync(folder);
    const viewport =
      options.journey && attempt % 2 === 0
        ? { width: 1920, height: 1080 }
        : { width: 1366, height: 768 };
    const context = await browser.newContext({
      viewport,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(60000);
    context.setDefaultNavigationTimeout(60000);
    const failures = [],
      pageErrors = [],
      network = [],
      pending = [],
      verified = new Set();
    let signalFailure;
    const bad = new Promise((resolve) => {
      signalFailure = resolve;
    });
    const fail = (failure) => {
      failures.push(failure);
      signalFailure();
    };
    const boundedBody = async (response) => {
      let timer;
      try {
        return await Promise.race([
          response.body(),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("Response body exceeded30 seconds")),
              30000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };
    await context.tracing.start({
      screenshots: true,
      snapshots: true,
      sources: true,
    });
    const page = await context.newPage();
    let startReady = false,
      readinessError = null;
    try {
      page.on("pageerror", (error) => {
        pageErrors.push(error.message);
        signalFailure();
      });
      page.on("requestfailed", (request) =>
        fail({
          kind: manifest.some(
            (file) => new URL(file.path, base).href === request.url(),
          )
            ? "asset"
            : "runtime",
          url: request.url(),
          reason: request.failure()?.errorText ?? "Browser request failed",
        }),
      );
      page.on("response", (response) => {
        const task = (async () => {
          const url = response.url(),
            parsed = new URL(url);
          network.push({
            url,
            status: response.status(),
            cfRay: response.headers()["cf-ray"] ?? null,
          });
          if (parsed.origin !== base.origin) {
            fail({
              kind: "runtime",
              url,
              reason: "Unexpected external bootstrap response",
            });
            return;
          }
          // Phaser decodes already downloaded images through same-origin blob
          // URLs. These are in-browser derived data, not served static files.
          // Their ordinary HTTP source responses are still hashed below.
          if (parsed.protocol === "blob:") return;
          try {
            const bytes =
              response.status() === 200
                ? await boundedBody(response)
                : Buffer.alloc(0);
            const problem = browserAssetFailure(
              url,
              response.status(),
              bytes,
              baseUrl,
              manifest,
            );
            if (problem) fail(problem);
            else verified.add(parsed.pathname);
          } catch (error) {
            fail({
              kind: "asset",
              url,
              reason: "Browser response body unavailable: " + error.message,
            });
          }
        })();
        pending.push(task);
      });
      try {
        await page.goto(base.href, {
          waitUntil: "domcontentloaded",
          timeout: 30000,
        });
      } catch (error) {
        if (
          !failures.some(
            (failure) => failure.kind === "asset" && failure.url === base.href,
          )
        )
          fail({
            kind: "runtime",
            url: base.href,
            reason:
              "Navigation failed without an identified asset transport failure: " +
              error.message,
          });
      }
      const metadata = page
        .evaluate(async () => {
          const response = await fetch("/build-info.json", {
            signal: AbortSignal.timeout(30000),
          });
          if (!response.ok) throw new Error("Metadata HTTP " + response.status);
          return response.json();
        })
        .catch((error) => {
          fail({
            kind: "asset",
            url: new URL("/build-info.json", base).href,
            reason: error.message,
          });
          return null;
        });
      const ready = (async () => {
        const start = page.getByRole("button", {
          name: "Start skirmish",
        });
        await expect
          .poll(
            async () => (await start.isVisible()) && (await start.isEnabled()),
            { timeout: 30000 },
          )
          .toBeTruthy();
        startReady = true;
      })().catch((error) => {
        readinessError = error.message;
      });
      await Promise.race([ready, bad]);
      const build = await metadata;
      if (build?.revision !== revision)
        fail({
          kind: "asset",
          reason: "Browser metadata revision differs from verified build",
        });
      for (let consumed = 0; consumed < pending.length;) {
        const batch = pending.slice(consumed);
        consumed = pending.length;
        await Promise.all(batch);
      }
      const required = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'script[src],link[rel="stylesheet"],link[rel="modulepreload"]',
          ),
        ].map((element) => element.src || element.href),
      );
      for (const url of [
        base.href,
        new URL("/build-info.json", base).href,
        ...required,
      ]) {
        const target = new URL(url),
          path = target.pathname;
        if (
          target.origin !== base.origin ||
          target.search ||
          !manifest.some((file) => file.path === path)
        )
          fail({
            kind: "runtime",
            url,
            reason: "Document references an unexpected bootstrap URL",
          });
        else if (!verified.has(path))
          fail({
            kind: "asset",
            url,
            reason: "Required browser response was not verified",
          });
      }
      const verdict = bootstrapVerdict({
        failures: bootstrapDeliveryFailures(failures, baseUrl, required),
        pageErrors,
        startReady,
      });
      let capture, captureError;
      if (verdict.passed && options.journey) {
        capture =
          viewport.width === 1920 ? resolve(folder, "game.jpg") : undefined;
        // A functional failure on verified bytes is fatal, never retried as CDN convergence.
        await productionJourney(page, {
          capture,
          onCaptureError: (error) => {
            captureError = error.message;
          },
        });
        const after = await page.evaluate(async () =>
          (
            await fetch("/build-info.json", {
              signal: AbortSignal.timeout(30000),
            })
          ).json(),
        );
        if (after.revision !== revision)
          throw new Error("Hosted revision changed during native verification");
        for (let consumed = 0; consumed < pending.length;) {
          const batch = pending.slice(consumed);
          consumed = pending.length;
          await Promise.all(batch);
        }
        if (pageErrors.length || failures.length)
          throw new Error(
            "Hosted functional session failed: " +
              JSON.stringify({ pageErrors, failures }),
          );
      }
      const observation = {
        ...verdict,
        viewport,
        ...(options.journey && verdict.passed ? { functional: true } : {}),
        ...(capture && !captureError ? { capture } : {}),
        ...(captureError ? { captureError } : {}),
        verifiedPaths: [...verified].sort(),
        network,
        readinessError,
      };
      if (!options.journey)
        await page.screenshot({
          path: resolve(folder, "page.png"),
          fullPage: true,
        });
      writeFileSync(
        resolve(folder, "observation.json"),
        JSON.stringify(observation, null, 2) + "\n",
      );
      return observation;
    } finally {
      try {
        await context.tracing.stop({ path: resolve(folder, "trace.zip") });
      } finally {
        await context.close();
      }
    }
  };
}

function validateOutput(work, output) {
  const within = relative(resolve(work), resolve(output));
  if (!within || within === ".." || within.startsWith(".." + sep))
    throw new Error("Browser evidence must stay inside the snapshot");
  let parent = resolve(work);
  for (const part of within.split(sep)) {
    parent = resolve(parent, part);
    if (existsSync(parent)) {
      if (
        lstatSync(parent).isSymbolicLink() ||
        !lstatSync(parent).isDirectory()
      )
        throw new Error("Browser evidence paths must be regular directories");
    } else mkdirSync(parent);
  }
}

export async function verifyBrowserDeployment(
  baseUrl,
  revision,
  work,
  output,
  options = {},
) {
  validateOutput(work, output);
  const manifest = deploymentManifest(work, revision);
  const started = Date.now();
  const browser = await chromium.launch({
    timeout: 60000,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const observations = [];
  try {
    await waitForBrowserDeployment(
      browserBootstrapObserver(
        browser,
        baseUrl,
        manifest,
        revision,
        output,
        options,
      ),
      {
        ...options,
        record: async (observation) => {
          observations.push(observation);
          writeFileSync(
            resolve(output, "observations.json"),
            JSON.stringify(observations, null, 2) + "\n",
          );
        },
      },
    );
    if (options.journey) {
      const successful = observations.slice(-2);
      if (
        !successful.every((row) => row.passed && row.functional) ||
        new Set(successful.map((row) => row.viewport.width)).size !== 2
      )
        throw new Error("Both fresh viewport journeys must pass");
      const target = resolve(work, "output/production-capture");
      try {
        const capture = successful.find((row) => row.capture);
        if (!capture)
          throw new Error(
            successful.find((row) => row.captureError)?.captureError ??
              "Large capture unavailable",
          );
        validateOutput(work, target);
        for (const name of ["game.jpg", "capture.json"])
          if (
            existsSync(resolve(target, name)) &&
            (lstatSync(resolve(target, name)).isSymbolicLink() ||
              !lstatSync(resolve(target, name)).isFile())
          )
            throw new Error("Capture evidence must be regular files");
        const bytes = readFileSync(capture.capture);
        copyFileSync(capture.capture, resolve(target, "game.jpg"));
        const build = JSON.parse(
          readFileSync(resolve(work, "apps/web/dist/build-info.json")),
        );
        writeFileSync(
          resolve(target, "capture.json"),
          JSON.stringify(
            hostedCapture({
              revision,
              version: build.version,
              baseUrl,
              viewport: capture.viewport,
              image: bytes,
            }),
            null,
            2,
          ) + "\n",
        );
      } catch (error) {
        // Gallery-only failures are reported to release.capture, after functional
        // verification. They hold the pinned archive; they must not roll back a
        // healthy release or quarantine source as a gameplay failure.
        writeFileSync(
          resolve(output, "capture-failure.json"),
          JSON.stringify({ revision, error: error.message }) + "\n",
        );
      }
    }
    const result = {
      passed: true,
      revision,
      observations,
      seconds: Math.ceil((Date.now() - started) / 1000),
      scope: options.journey
        ? "Two fresh viewport sessions verify bootstrap asset bytes, native controls and the actual large capture. Disabled-WebGL recovery is tested locally. Not global CDN propagation proof."
        : "Two consecutive fresh1366 Chromium bootstrap paths. Not global CDN propagation proof.",
    };
    writeFileSync(
      resolve(output, "result.json"),
      JSON.stringify(result, null, 2) + "\n",
    );
    return result;
  } catch (error) {
    writeFileSync(
      resolve(output, "result.json"),
      JSON.stringify(
        {
          passed: false,
          revision,
          observations,
          error: error.message,
          seconds: Math.ceil((Date.now() - started) / 1000),
        },
        null,
        2,
      ) + "\n",
    );
    throw error;
  } finally {
    await browser.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [
    baseUrl,
    revision,
    work = "/work",
    target = "output/production-readiness",
  ] = process.argv.slice(2);
  const result = await verifyBrowserDeployment(
    baseUrl,
    revision,
    work,
    resolve(work, target, randomUUID()),
    { journey: process.argv.includes("--journey") },
  );
  console.log(
    `Verified two consecutive Chromium bootstrap observations in ${result.seconds}s; ${result.observations.length} attempts retained`,
  );
}
