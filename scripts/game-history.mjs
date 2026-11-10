import { createHash } from "node:crypto";

export const HISTORY_BRANCH = "game-history";

export function addCapture(entries, capture, image) {
  if (
    !Array.isArray(entries) ||
    !/^[a-f0-9]{40}$/.test(capture.revision ?? "") ||
    !Number.isFinite(Date.parse(capture.capturedAt)) ||
    capture.productionUrl !==
      "https://branch-and-conquer.david-kalmanson.workers.dev/" ||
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
  if (!/^dk8827\/branch-and-conquer$/.test(repository)) {
    throw new Error("History belongs to the personal course repository");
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

[Play production](https://branch-and-conquer.david-kalmanson.workers.dev/) · [Course repository](https://github.com/${repository})

${entries.length} captured versions · Pages: ${links}

${cards}
Pages: ${links}
`,
    );
  }
  files.set("releases.json", JSON.stringify(entries, null, 2) + "\n");
  return files;
}
