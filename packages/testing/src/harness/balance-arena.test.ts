import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import { TERRITORY } from "@bac/content";
import {
  MonoUnitSpamPolicy,
  PassiveTurtlePolicy,
  evaluateCounterPair,
  runPairedArena,
} from "./balance-arena";

describe("PairedBalanceArena, Cost-Normalized Counter Matrix & Multi-Phase Telemetry (#1044)", () => {
  it("neutralizes #343 seat bias in mirror fights and verifies ground, anti-air, and naval counter efficiency", () => {
    // 1. Mirror control: a single fight favors Red (#343), but side-swapped pairing yields exact symmetry
    const mirror = evaluateCounterPair(["tank", "tank"], ["tank", "tank"]);
    expect(mirror.dominanceIndexA).toBe(0);
    expect(mirror.winsA).toBe(mirror.winsB);
    expect(mirror.costEfficiencyA).toBe(1);

    // 2. Anti-air counter (mixed air/ground extended arena): 2 Flak Trucks (320 credits) counter an Attack Helicopter (550 credits)
    const flakVsAir = evaluateCounterPair(
      ["flak-truck", "flak-truck"],
      ["aircraft"],
    );
    expect(flakVsAir.dominanceIndexA).toBe(1);
    expect(flakVsAir.costEfficiencyA).toBeGreaterThan(1.5);

    // 3. Anti-armor counter (pure ground laboratory): RPG Troopers trade cost-efficiently into Heavy Tanks
    const rpgVsTanks = evaluateCounterPair(
      ["rpg-soldier", "rpg-soldier", "rpg-soldier"],
      ["tank", "tank"],
    );
    expect(rpgVsTanks.costEfficiencyA).toBeGreaterThan(1.25);

    // 4. Naval symmetry & heavy naval matchup (open-water extended arena)
    const navalMirror = evaluateCounterPair(["gunboat"], ["gunboat"]);
    expect(navalMirror.dominanceIndexA).toBe(0);
    expect(navalMirror.costEfficiencyA).toBe(1);
  });

  it("collects multi-phase telemetry, map exploration, diversity entropy, and paired fairness against degenerate baselines", () => {
    const report = runPairedArena({
      seeds: [2026],
      battlefield: "verdant-divide",
      difficulty: "hard",
      opening: "armored-defense",
      policyA: new SkirmishOpponent(),
      policyB: new PassiveTurtlePolicy(),
      maxTicks: 480,
      checkInvariantsEveryTicks: 240,
    });

    expect(report.totalMatches).toBe(2);
    expect(report.matches[0]!.policyASeat).toBe(0);
    expect(report.matches[1]!.policyASeat).toBe(1);

    // Active SkirmishOpponent scouts far more of the map and fields higher combat diversity than PassiveTurtlePolicy
    expect(report.meanPolicyAExploredShareEnd).toBeGreaterThan(
      report.meanPolicyBExploredShareEnd,
    );
    expect(report.meanPolicyADiversityEntropy).toBeGreaterThan(
      report.meanPolicyBDiversityEntropy,
    );

    for (const match of report.matches) {
      expect(match.policyATelemetry.rejectedCommands).toBe(0);
      expect(match.policyBTelemetry.rejectedCommands).toBe(0);
      expect(match.policyATelemetry.firstHarvestDeliveryTick).not.toBeNull();
      expect(match.policyATelemetry.firstUnitProducedTick).not.toBeNull();
      expect(match.policyATelemetry.phaseCredits.early.samples).toBeGreaterThan(
        0,
      );
      expect(
        match.policyATelemetry.phaseCredits.early.peakFloatingCredits,
      ).toBeGreaterThanOrEqual(
        match.policyATelemetry.phaseCredits.early.meanFloatingCredits,
      );
    }

    // MonoUnitSpamPolicy("soldier") starts on standard opening with only soldiers -> strictly 0 diversity entropy
    const monoReport = runPairedArena({
      seeds: [2027],
      battlefield: "verdant-divide",
      difficulty: "normal",
      policyA: new SkirmishOpponent(),
      policyB: new MonoUnitSpamPolicy("soldier", 4),
      maxTicks: 320,
    });
    expect(monoReport.totalMatches).toBe(2);
    expect(monoReport.meanPolicyBDiversityEntropy).toBe(0);
    expect(monoReport.sideSwapFairnessDelta).toBeGreaterThanOrEqual(0);
    expect(monoReport.sideSwapFairnessDelta).toBeLessThanOrEqual(1);
  });

  it("supports in-memory territory rule ablations without mutating global TERRITORY constants", () => {
    const originalStartRadius = TERRITORY.startRadiusTiles;
    const originalBaseRate = TERRITORY.baseRate;

    const expandedTerritory = runPairedArena({
      seeds: [3030],
      battlefield: "copper-spring",
      objectivesSetting: "disabled",
      policyA: new SkirmishOpponent(),
      policyB: new PassiveTurtlePolicy(),
      territoryOverrides: {
        startRadiusTiles: 12,
        baseRate: 200,
      },
      maxTicks: 160,
    });

    const compactTerritory = runPairedArena({
      seeds: [3030],
      battlefield: "copper-spring",
      objectivesSetting: "disabled",
      policyA: new SkirmishOpponent(),
      policyB: new PassiveTurtlePolicy(),
      territoryOverrides: {
        startRadiusTiles: 6,
        baseRate: 50,
      },
      maxTicks: 160,
    });

    // Global shipped rules remain untouched
    expect(TERRITORY.startRadiusTiles).toBe(originalStartRadius);
    expect(TERRITORY.baseRate).toBe(originalBaseRate);

    // Larger start radius / capture rate measurably increases territory share on the exact same seed
    expect(expandedTerritory.meanPolicyATerritoryShareEnd).toBeGreaterThan(
      compactTerritory.meanPolicyATerritoryShareEnd,
    );
  });
});
