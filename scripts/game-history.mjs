import { createHash } from "node:crypto";

export const HISTORY_BRANCH = "game-history";

// Production captures come from the live site. The legacy Cloudflare URL stays
// accepted so existing history entries remain valid.
const ACCEPTED_PRODUCTION_URLS = new Set([
  "https://branch-and-conquer.vercel.app/",
  "https://branch-and-conquer.david-kalmanson.workers.dev/",
]);

export function addCapture(entries, capture, image) {
  if (
    !Array.isArray(entries) ||
    !/^[a-f0-9]{40}$/.test(capture.revision ?? "") ||
    !Number.isFinite(Date.parse(capture.capturedAt)) ||
    !ACCEPTED_PRODUCTION_URLS.has(capture.productionUrl) ||
    !image.length ||
    image.length > 5_000_000 ||
    image[0] !== 0xff ||
    image[1] !== 0xd8 ||
    createHash("sha256").update(image).digest("hex") !== capture.imageSha256
  ) {
    throw new Error("Invalid production capture");
  }
  // A workflow retry or redeploy of an identical build must not rewrite history.
  if (entries.some((entry) => entry.revision === capture.revision))
    return entries;
  return [capture, ...entries].sort((a, b) =>
    b.capturedAt.localeCompare(a.capturedAt),
  );
}

export function galleryFiles(entries, repository) {
  if (!/^oran-h\/branch-and-conquer$/.test(repository)) {
    throw new Error("History belongs to the project repository");
  }
  const perPage = 20;
  const count = Math.max(1, Math.ceil(entries.length / perPage));
  const files = new Map();
  for (let page = 0; page < count; page++) {
    const links = Array.from({ length: count }, (_, index) =>
      index === page
        ? `**${index + 1}**`
        : `[${index + 1}](${index ? `gallery-${index + 1}.md` : "README.md"})`,
    ).join(" · ");
    const cards = entries
      .slice(page * perPage, (page + 1) * perPage)
      .map((entry) => {
        const sha = entry.revision;
        const workflow = entry.workflowUrl
          ? ` · [Deployment checks](${entry.workflowUrl})`
          : "";
        return `## ${entry.capturedAt.slice(0, 10)} · ${sha.slice(0, 7)}

[Source revision](https://github.com/${repository}/commit/${sha})${workflow} · [Capture metadata](captures/${sha}.json)

![Production game at ${sha.slice(0, 7)}](images/${sha}.jpg)
`;
      })
      .join("\n");
    files.set(
      page ? `gallery-${page + 1}.md` : "README.md",
      `# Branch & Conquer: production history

Real screenshots of the deployed game, newest first. Each distinct production commit is captured automatically after publishing and revision verification. PR previews are excluded. History starts with the baseline capture; earlier releases are not reconstructed.

[Play production](https://branch-and-conquer.vercel.app/) · [Repository](https://github.com/${repository})

${entries.length} captured versions · Pages: ${links}

${cards}
Pages: ${links}
`,
    );
  }
  files.set("releases.json", JSON.stringify(entries, null, 2) + "\n");
  files.set(
    "vercel.json",
    JSON.stringify(
      {
        git: {
          deploymentEnabled: {
            [HISTORY_BRANCH]: false,
          },
        },
      },
      null,
      2,
    ) + "\n",
  );
  return files;
}

/** Files for one verified archive update, including stable README image links. */
export async function historyPublication({
  entries,
  capture,
  image,
  repository,
  readRecordedImage,
}) {
  if (repository !== "oran-h/branch-and-conquer")
    throw new Error("History belongs to the project repository");
  const updated = addCapture(entries, capture, image);
  const added = updated !== entries;
  const latest = [...updated].sort((a, b) =>
    b.capturedAt.localeCompare(a.capturedAt),
  )[0];
  if (!/^[a-f0-9]{40}$/.test(latest?.revision ?? ""))
    throw new Error("Invalid latest production revision");
  // A duplicate capture may have a different timestamp or image. Aliases must
  // still reproduce the original archived evidence, never that retry's bytes.
  const latestImage =
    createHash("sha256").update(image).digest("hex") === latest.imageSha256
      ? image
      : await readRecordedImage(latest.revision);
  addCapture([], latest, latestImage);
  const files = added ? galleryFiles(updated, repository) : new Map();
  if (added) {
    files.set(
      `captures/${capture.revision}.json`,
      JSON.stringify(capture, null, 2) + "\n",
    );
    files.set(`images/${capture.revision}.jpg`, image);
  }
  files.set("images/latest.jpg", latestImage);
  files.set("captures/latest.json", JSON.stringify(latest, null, 2) + "\n");
  return { files, added, latestRevision: latest.revision };
}
