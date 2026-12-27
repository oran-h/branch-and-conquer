import { performance } from "node:perf_hooks";
import { SkirmishOpponent } from "@bac/computer-ai";
import type { OpeningKind } from "@bac/shared";
import {
  MonoUnitSpamPolicy,
  PassiveTurtlePolicy,
  evaluateCounterPair,
  runPairedArena,
} from "./balance-arena";

const start = performance.now();
const seeds = [2026, 2027, 2028] as const;
const openings: readonly OpeningKind[] = [
  "standard",
  "economy",
  "armored-defense",
];

const openingReports = openings.map((opening) => {
  const vsTurtle = runPairedArena({
    seeds,
    battlefield: "verdant-divide",
    difficulty: "hard",
    opening,
    policyA: new SkirmishOpponent(),
    policyB: new PassiveTurtlePolicy(),
    maxTicks: 900,
    checkInvariantsEveryTicks: 300,
  });
  for (const m of vsTurtle.matches) {
    if (
      m.policyATelemetry.rejectedCommands > 0 ||
      m.policyBTelemetry.rejectedCommands > 0
    ) {
      throw new Error(
        `Rejected commands observed in ${opening} seed=${m.seed} swapped=${m.swapped}`,
      );
    }
  }
  return {
    opening,
    matches: vsTurtle.totalMatches,
    policyAScoreRate: vsTurtle.policyAScoreRate,
    sideSwapFairnessDelta: vsTurtle.sideSwapFairnessDelta,
    meanActiveDiversity: vsTurtle.meanPolicyADiversityEntropy,
    meanActiveExplored: vsTurtle.meanPolicyAExploredShareEnd,
    turtleExplored: vsTurtle.meanPolicyBExploredShareEnd,
  };
});

const vsMonoSpam = runPairedArena({
  seeds,
  battlefield: "verdant-divide",
  difficulty: "normal",
  opening: "standard",
  policyA: new SkirmishOpponent(),
  policyB: new MonoUnitSpamPolicy("soldier", 5),
  maxTicks: 900,
  checkInvariantsEveryTicks: 300,
});

const tankMirror = evaluateCounterPair(["tank", "tank"], ["tank", "tank"]);
const flakVsAir = evaluateCounterPair(
  ["flak-truck", "flak-truck"],
  ["aircraft"],
);
const rpgVsTanks = evaluateCounterPair(
  ["rpg-soldier", "rpg-soldier", "rpg-soldier"],
  ["tank", "tank"],
);
const navalMirror = evaluateCounterPair(["gunboat"], ["gunboat"]);

if (tankMirror.dominanceIndexA !== 0 || navalMirror.dominanceIndexA !== 0) {
  throw new Error("Paired mirror fights violated side-swapped seat symmetry");
}
if (flakVsAir.costEfficiencyA < 1.35) {
  throw new Error(
    `Anti-air counter efficiency regressed: ${flakVsAir.costEfficiencyA} < 1.35`,
  );
}
if (rpgVsTanks.costEfficiencyA < 1.2) {
  throw new Error(
    `Anti-armor counter efficiency regressed: ${rpgVsTanks.costEfficiencyA} < 1.2`,
  );
}

const summary = {
  elapsedMs: Math.round(performance.now() - start),
  seeds,
  openingReports,
  vsMonoSpam: {
    matches: vsMonoSpam.totalMatches,
    policyAScoreRate: vsMonoSpam.policyAScoreRate,
    sideSwapFairnessDelta: vsMonoSpam.sideSwapFairnessDelta,
    activeDiversity: vsMonoSpam.meanPolicyADiversityEntropy,
    monoDiversity: vsMonoSpam.meanPolicyBDiversityEntropy,
  },
  counterMatrix: {
    tankMirrorCostEfficiency: tankMirror.costEfficiencyA,
    flakVsAirCostEfficiency: flakVsAir.costEfficiencyA,
    rpgVsTanksCostEfficiency: rpgVsTanks.costEfficiencyA,
    navalMirrorCostEfficiency: navalMirror.costEfficiencyA,
  },
};

console.log(JSON.stringify(summary, null, 2));
