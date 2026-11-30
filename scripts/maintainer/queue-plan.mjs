/** Advisory scheduling only: this never authorizes verification or a merge. */
export function planQueue(queue, previous = {}, handoffs = {}, now) {
  if (!Number.isFinite(Date.parse(now))) throw new Error("Invalid queue time");
  const entries = {};
  for (const pr of queue) {
    const old = previous.entries?.[pr.number];
    const unchanged = old?.head === pr.head;
    // Updating a branch must not send an old contribution to the back again.
    const readySince = pr.draft
      ? null
      : (old?.readySince ?? (old?.draft ? now : (pr.createdAt ?? now)));
    const handoff = handoffs[pr.number];
    const currentHandoff =
      handoff?.head === pr.head &&
      handoff?.updatedAt === pr.updatedAt &&
      ["author", "peer", "maintainer"].includes(handoff.kind) &&
      /^[a-z\d](?:[a-z\d-]{0,38})$/i.test(handoff.actor ?? "") &&
      typeof handoff.action === "string" &&
      handoff.action.trim() &&
      /^https:\/\/github\.com\/dk8827\/branch-and-conquer\//.test(
        handoff.url ?? "",
      );
    const waitingOn = pr.draft
      ? { actor: pr.author, kind: "author", action: "Finish draft validation" }
      : currentHandoff
        ? handoff
        : {
            actor: "dk8827",
            kind: "maintainer",
            action: "Triage current discussion and review readiness",
          };
    entries[pr.number] = {
      ...pr,
      readySince,
      firstSeenAt: old?.firstSeenAt ?? now,
      changed:
        !unchanged ||
        old?.updatedAt !== pr.updatedAt ||
        old?.draft !== pr.draft ||
        old?.base !== pr.base,
      headChanged: !unchanged,
      waitingOn,
    };
  }
  const items = Object.values(entries).sort(
    (a, b) =>
      Number(a.draft) - Number(b.draft) ||
      Number(a.waitingOn.kind !== "maintainer") -
        Number(b.waitingOn.kind !== "maintainer") ||
      // Readiness age stays metadata; priority follows PR creation time.
      Date.parse(a.createdAt ?? a.readySince ?? a.firstSeenAt) -
        Date.parse(b.createdAt ?? b.readySince ?? b.firstSeenAt) ||
      a.number - b.number,
  );
  return {
    schema: 1,
    scannedAt: now,
    advisoryOnly: true,
    entries,
    summary: {
      open: items.length,
      changed: items.filter((pr) => pr.changed).length,
      drafts: items.filter((pr) => pr.draft).length,
      maintainer: items.filter(
        (pr) => !pr.draft && pr.waitingOn.kind === "maintainer",
      ).length,
      contributor: items.filter(
        (pr) => !pr.draft && pr.waitingOn.kind !== "maintainer",
      ).length,
    },
    // This is a shortlist, not a per-cycle limit. It contains unchanged ready
    // work too, so a quiet PR cannot disappear just because no one comments.
    suggested: items
      .filter((pr) => !pr.draft && pr.waitingOn.kind === "maintainer")
      .slice(0, 6)
      .map((pr) => pr.number),
    queue: items,
  };
}
