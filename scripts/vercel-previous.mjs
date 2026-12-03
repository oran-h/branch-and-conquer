#!/usr/bin/env node
// Picks the production deployment that is live before a promotion, so a failed
// live check can restore it. It fails closed: without a rollback target the
// workflow must not promote anything.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/**
 * @param {unknown} listing parsed `vercel list --json` output
 * @param {string} stagedUrl the deployment about to be promoted
 * @returns {string} an https URL for the newest READY production deployment
 */
export function previousProductionUrl(
  listing,
  stagedUrl,
  projectPrefix = "branch-and-conquer-",
) {
  const list = Array.isArray(listing)
    ? listing
    : Array.isArray(listing?.deployments)
      ? listing.deployments
      : null;
  if (!list) {
    throw new Error(
      "Unrecognised output from vercel list; refusing to promote",
    );
  }
  const staged = normalizeUrl(stagedUrl);
  for (const deployment of list) {
    const url = normalizeUrl(deployment?.url);
    if (!url || url === staged) continue;
    // Only deployments of this project may be restored; a listing that falls
    // back to other projects must not select a rollback target.
    if (!url.startsWith(`https://${projectPrefix}`)) continue;
    if (deployment.target && deployment.target !== "production") continue;
    const state = deployment.readyState ?? deployment.state;
    if (state && state !== "READY") continue;
    return url;
  }
  throw new Error(
    "No previous READY production deployment; refusing to promote without a rollback target",
  );
}

function normalizeUrl(url) {
  if (typeof url !== "string" || url === "") return null;
  return url.startsWith("https://") ? url : `https://${url}`;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [file, stagedUrl, projectPrefix] = process.argv.slice(2);
  const listing = JSON.parse(readFileSync(file, "utf8"));
  process.stdout.write(
    previousProductionUrl(listing, stagedUrl, projectPrefix) + "\n",
  );
}
