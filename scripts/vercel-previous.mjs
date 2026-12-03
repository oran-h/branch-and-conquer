#!/usr/bin/env node
// Resolves the currently live PROMOTED production deployment from Vercel project
// and production-domain metadata, never from unpromoted STAGED list entries.
// Fails closed if no verified rollback target exists.

/**
 * @param {{
 *   project: any,
 *   liveDeployment?: any,
 *   productionHost?: string,
 *   stagedId?: string,
 *   stagedUrl?: string,
 *   expectedOrgId?: string,
 *   expectedProjectId?: string,
 *   projectPrefix?: string,
 * }} input
 * @returns {{ id: string, url: string }}
 */
export function resolveLiveProductionDeployment({
  project,
  liveDeployment = null,
  productionHost = "branch-and-conquer.vercel.app",
  stagedId = "",
  stagedUrl = "",
  expectedOrgId = "",
  expectedProjectId = "",
  projectPrefix = "branch-and-conquer-",
}) {
  if (!isObject(project) || !isNonEmptyString(project.id)) {
    throw new Error("Invalid Vercel project payload; refusing to continue");
  }
  if (!isNonEmptyString(project.accountId)) {
    throw new Error("Vercel project payload lacks accountId");
  }
  if (expectedOrgId && project.accountId !== expectedOrgId) {
    throw new Error(
      `Project ${project.id} belongs to ${project.accountId}, expected ${expectedOrgId}`,
    );
  }
  if (expectedProjectId) {
    const matchesProject = expectedProjectId.startsWith("prj_")
      ? project.id === expectedProjectId
      : project.name === expectedProjectId || project.id === expectedProjectId;
    if (!matchesProject) {
      throw new Error(
        `Resolved project ${project.name ?? project.id} (${project.id}) does not match expected ${expectedProjectId}`,
      );
    }
  }

  const hostAlias = Array.isArray(project.alias)
    ? project.alias.find(
        (entry) =>
          isObject(entry) &&
          entry.domain === productionHost &&
          (entry.environment === "production" ||
            entry.target === "PRODUCTION") &&
          isObject(entry.deployment),
      )
    : null;

  const candidates = [
    liveDeployment
      ? { source: `deployment(${productionHost})`, data: liveDeployment }
      : null,
    isObject(project.targets?.production)
      ? {
          source: "project.targets.production",
          data: project.targets.production,
        }
      : null,
    hostAlias
      ? {
          source: `project.alias(${productionHost})`,
          data: hostAlias.deployment,
        }
      : null,
  ].filter(Boolean);

  if (candidates.length === 0) {
    throw new Error(
      `No live production deployment found for ${productionHost}; refusing to promote without a rollback target`,
    );
  }

  const validated = candidates.map(({ source, data }) =>
    validateProductionCandidate(data, {
      source,
      project,
      expectedOrgId,
      projectPrefix,
    }),
  );

  const primary = validated[0];
  for (const candidate of validated.slice(1)) {
    if (candidate.id !== primary.id) {
      throw new Error(
        `Live deployment mismatch between ${primary.source} (${primary.id}) and ${candidate.source} (${candidate.id})`,
      );
    }
  }

  if (stagedId && primary.id === stagedId) {
    throw new Error(
      `Live deployment ${primary.id} matches staged deployment; refusing to record staged upload as rollback target`,
    );
  }
  const normalizedStagedUrl = normalizeUrl(stagedUrl);
  if (normalizedStagedUrl && primary.url === normalizedStagedUrl) {
    throw new Error(
      `Live deployment ${primary.url} matches staged deployment URL; refusing to record staged upload as rollback target`,
    );
  }

  return { id: primary.id, url: primary.url };
}

function validateProductionCandidate(
  candidate,
  { source, project, expectedOrgId, projectPrefix },
) {
  if (!isObject(candidate) || !isNonEmptyString(candidate.id)) {
    throw new Error(`${source} is missing deployment id`);
  }
  const url = normalizeUrl(candidate.url);
  if (!url) {
    throw new Error(`${source} (${candidate.id}) is missing deployment url`);
  }
  if (projectPrefix && !url.startsWith(`https://${projectPrefix}`)) {
    throw new Error(
      `${source} (${url}) does not match expected project prefix ${projectPrefix}`,
    );
  }
  if (
    isNonEmptyString(candidate.projectId) &&
    candidate.projectId !== project.id
  ) {
    throw new Error(
      `${source} (${candidate.id}) belongs to project ${candidate.projectId}, expected ${project.id}`,
    );
  }
  const ownerId = candidate.team?.id ?? candidate.ownerId ?? candidate.teamId;
  if (isNonEmptyString(ownerId)) {
    const wantOwner = expectedOrgId || project.accountId;
    if (ownerId !== wantOwner) {
      throw new Error(
        `${source} (${candidate.id}) belongs to ${ownerId}, expected ${wantOwner}`,
      );
    }
  }
  if (isNonEmptyString(candidate.target) && candidate.target !== "production") {
    throw new Error(
      `${source} (${candidate.id}) has target=${candidate.target}, expected production`,
    );
  }
  const state = candidate.readyState ?? candidate.state;
  if (state !== "READY") {
    throw new Error(
      `${source} (${candidate.id}) is ${state ?? "unknown"}, expected READY`,
    );
  }
  if (
    isNonEmptyString(candidate.readySubstate) &&
    candidate.readySubstate !== "PROMOTED"
  ) {
    throw new Error(
      `${source} (${candidate.id}) has readySubstate=${candidate.readySubstate}; refusing non-PROMOTED deployment`,
    );
  }
  return { source, id: candidate.id, url };
}

export function normalizeUrl(url) {
  if (typeof url !== "string" || url.trim() === "") return null;
  const trimmed = url.trim();
  return trimmed.startsWith("https://")
    ? trimmed
    : trimmed.startsWith("http://")
      ? null
      : `https://${trimmed}`;
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.length > 0;
}
