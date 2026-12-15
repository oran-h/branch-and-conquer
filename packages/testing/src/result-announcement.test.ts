import { describe, expect, it } from "vitest";
import {
  resultAnnouncementText,
  type ResultAnnouncement,
} from "../../../apps/web/src/ui/result-announcement";

const defeat: ResultAnnouncement = {
  heading: "SKIRMISH COMPLETE",
  title: "Command lost.",
  description:
    "Your headquarters was destroyed. Regroup and try another approach.",
  time: "02:27",
  rows: [
    { label: "Credits gathered", you: "3,100", red: "6,900" },
    { label: "Units produced", you: "0", red: "20" },
    { label: "Units and buildings lost", you: "5", red: "1" },
  ],
  tip: "Next match, keep your headquarters producing: Red produced 20 units while you produced none.",
};

describe("result announcement", () => {
  it("reads the outcome, time, summary and tip in the card's order", () => {
    expect(resultAnnouncementText(defeat)).toBe(
      "Skirmish complete. Command lost. Your headquarters was destroyed. Regroup and try another approach. " +
        "Match time 02:27. " +
        "Credits gathered: you 3,100, Red 6,900. Units produced: you 0, Red 20. Units and buildings lost: you 5, Red 1. " +
        "Tip: Next match, keep your headquarters producing: Red produced 20 units while you produced none.",
    );
  });

  it("says nothing about a tip when the card shows none", () => {
    const text = resultAnnouncementText({ ...defeat, tip: null });
    expect(text).not.toContain("Tip");
    expect(text).toMatch(/Units and buildings lost: you 5, Red 1\.$/);
  });

  it("reads the uppercase heading as words for every mode", () => {
    for (const [heading, spoken] of [
      ["SURVIVAL COMPLETE", "Survival complete."],
      ["PRACTICE MATCH COMPLETE", "Practice match complete."],
    ] as const)
      expect(resultAnnouncementText({ ...defeat, heading })).toMatch(
        new RegExp(`^${spoken} Command lost\\.`),
      );
  });
});
