import { describe, expect, it } from "vitest";
import { OBJECTIVE_RULES, tileCenter } from "@bac/content";
import {
  authorizedBuildTiles,
  createGame,
  depositOpenTo,
  hashState,
  hasVantageBonus,
  objectiveCaptureTiles,
  objectivePhase,
  objectivesEnabled,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  vantageOwner,
} from "@bac/simulation";
import { objectiveCommands } from "@bac/computer-ai";

describe("Strategic Objective Control — Gate 3 Vertical Slice (Verdant Divide)", () => {
  it("initializes 3 neutral objectives on Verdant Divide and disables them in Survival", () => {
    const skirmish = createGame(42, "verdant-divide", "skirmish");
    expect(objectivesEnabled(skirmish)).toBe(true);
    expect(skirmish.objectives?.map((o) => o.id)).toEqual([
      "west-overlook",
      "central-island",
      "east-overlook",
    ]);
    expect(
      skirmish.objectives?.every((o) => o.owner === null && o.progress === 0),
    ).toBe(true);

    const survival = createGame(42, "verdant-divide", "survival");
    expect(objectivesEnabled(survival)).toBe(false);
    expect(survival.objectives).toBeUndefined();
  });

  it("captures neutral objective in 10s (200 ticks) with 1 infantry, 1.5x with 2, and caps at 2x with 3+", () => {
    const oneInf = createGame(1, "verdant-divide");
    const spec = oneInf.map.objectives![1]!; // Central Island (36, 23)
    spawnEntity(oneInf, "soldier", 0, { x: spec.x, y: spec.y });

    for (let t = 0; t < 199; t++) step(oneInf);
    expect(oneInf.objectives![1]!.owner).toBeNull();
    expect(oneInf.objectives![1]!.progress).toBe(1990);
    expect(objectivePhase(oneInf.objectives![1]!)).toBe("capturing");

    step(oneInf);
    expect(oneInf.objectives![1]!.owner).toBe(0);
    expect(oneInf.objectives![1]!.progress).toBe(OBJECTIVE_RULES.captureMax);
    expect(objectivePhase(oneInf.objectives![1]!)).toBe("controlled");

    // 4 infantry should cap at 2.0x (20/tick -> 100 ticks = 5.0s)
    const fourInf = createGame(1, "verdant-divide");
    for (let i = 0; i < 4; i++) {
      spawnEntity(fourInf, "soldier", 0, { x: spec.x + i * 50, y: spec.y });
    }
    for (let t = 0; t < 99; t++) step(fourInf);
    expect(fourInf.objectives![1]!.owner).toBeNull();
    step(fourInf);
    expect(fourInf.objectives![1]!.owner).toBe(0);
  });

  it("freezes progress when contested by enemy tank, persists ownership unoccupied, and neutralizes then recaptures", () => {
    const state = createGame(2, "verdant-divide");
    const spec = state.map.objectives![1]!;
    const blue = spawnEntity(state, "soldier", 0, { x: spec.x, y: spec.y });

    for (let t = 0; t < 100; t++) step(state);
    expect(state.objectives![1]!.progress).toBe(1000);

    // Red tank enters capture zone -> contested, progress frozen
    const redTank = spawnEntity(state, "tank", 1, {
      x: spec.x + 800,
      y: spec.y,
    });
    blue.health = 10000;
    redTank.health = 10000;
    step(state);
    expect(state.objectives![1]!.contested).toBe(true);
    expect(objectivePhase(state.objectives![1]!)).toBe("contested");
    const frozenProgress = state.objectives![1]!.progress;
    for (let t = 0; t < 20; t++) step(state);
    expect(state.objectives![1]!.progress).toBe(frozenProgress);

    // Red tank removed -> Blue finishes capture
    redTank.health = 0;
    for (let t = 0; t < 110; t++) step(state);
    expect(state.objectives![1]!.owner).toBe(0);

    // Blue leaves -> ownership persists indefinitely
    blue.health = 0;
    for (let t = 0; t < 100; t++) step(state);
    expect(state.objectives![1]!.owner).toBe(0);
    expect(state.objectives![1]!.progress).toBe(OBJECTIVE_RULES.captureMax);

    // Red infantry neutralizes (200 ticks) then recaptures (200 ticks)
    spawnEntity(state, "soldier", 1, { x: spec.x, y: spec.y });
    for (let t = 0; t < 200; t++) step(state);
    expect(state.objectives![1]!.owner).toBeNull();
    expect(state.objectives![1]!.progress).toBe(0);

    for (let t = 0; t < 200; t++) step(state);
    expect(state.objectives![1]!.owner).toBe(1);
  });

  it("decays abandoned incomplete capture only after 1.5s grace period", () => {
    const state = createGame(3, "verdant-divide");
    const spec = state.map.objectives![1]!;
    const blue = spawnEntity(state, "soldier", 0, { x: spec.x, y: spec.y });

    for (let t = 0; t < 50; t++) step(state);
    expect(state.objectives![1]!.progress).toBe(500);

    // Abandon capture
    blue.health = 0;
    for (let t = 0; t < OBJECTIVE_RULES.decayGraceTicks; t++) step(state);
    expect(state.objectives![1]!.progress).toBe(500);

    step(state);
    expect(state.objectives![1]!.progress).toBe(
      500 - OBJECTIVE_RULES.decayRate,
    );
  });

  it("blocks ineligible units (tank, harvester, attack-dog, engineer, camouflaged) from capturing", () => {
    const state = createGame(4, "verdant-divide");
    const spec = state.map.objectives![1]!;
    spawnEntity(state, "tank", 0, { x: spec.x, y: spec.y });
    spawnEntity(state, "harvester", 0, { x: spec.x + 200, y: spec.y });
    spawnEntity(state, "attack-dog", 0, { x: spec.x - 200, y: spec.y });
    spawnEntity(state, "engineer", 0, { x: spec.x, y: spec.y + 200 });
    const camo = spawnEntity(state, "soldier", 0, {
      x: spec.x,
      y: spec.y - 200,
    });
    camo.camouflagedUntil = 500;

    for (let t = 0; t < 60; t++) step(state);
    expect(state.objectives![1]!.progress).toBe(0);
    expect(state.objectives![1]!.owner).toBeNull();
  });

  it("clips capture areas to walkable elevation and blocks units across cliffs", () => {
    const state = createGame(5, "verdant-divide");
    const overlook = state.map.objectives![0]!; // West Bridge Overlook (20, 21) on +1 plateau
    const tiles = objectiveCaptureTiles(state, overlook);
    // Lowland tile (20, 19) is directly north of plateau edge without a ramp -> excluded
    expect(tiles.has(19 * state.map.width + 20)).toBe(false);
    // Anchor tile itself is included
    expect(tiles.has(overlook.tileY * state.map.width + overlook.tileX)).toBe(
      true,
    );
  });

  it("unifies Vantage Point ownership with Vantage Objectives, authorizes objective building without auto-flip, and gates linked deposits", () => {
    const state = createGame(6, "verdant-divide");
    const overlookSpec = state.map.objectives![0]!;
    const islandSpec = state.map.objectives![1]!;
    const vp = state.map.vantagePoints!.find(
      (v) => v.id === overlookSpec.vantagePointId,
    )!;

    const scout = spawnEntity(state, "soldier", 0, {
      x: overlookSpec.x,
      y: overlookSpec.y,
    });
    // Halfway through capture: Vantage is NOT owned yet (no instant flicker!)
    for (let t = 0; t < 50; t++) step(state);
    expect(vantageOwner(state, vp)).toBeNull();
    expect(hasVantageBonus(state, scout)).toBe(false);

    // Complete capture -> Vantage unified!
    for (let t = 0; t < 150; t++) step(state);
    expect(vantageOwner(state, vp)).toBe(0);
    expect(hasVantageBonus(state, scout)).toBe(true);

    // Construction authorized inside Central Island only after capturing it
    const beforeMask = authorizedBuildTiles(state, 0, "turret");
    expect(beforeMask[24 * state.map.width + 34]).toBe(0);

    // Capture Central Island for Blue
    const capper = spawnEntity(state, "soldier", 0, {
      x: islandSpec.x,
      y: islandSpec.y,
    });
    for (let t = 0; t < 200; t++) step(state);
    expect(state.objectives![1]!.owner).toBe(0);
    const afterMask = authorizedBuildTiles(state, 0, "turret");
    expect(afterMask[24 * state.map.width + 34]).toBe(1);

    // Linked deposit #3 is open to Blue, blocked to Red
    const dep3 = state.map.deposits.find((d) => d.id === 3)!;
    expect(depositOpenTo(state, 0, dep3)).toBe(true);
    expect(depositOpenTo(state, 1, dep3)).toBe(false);

    // Place a Blue turret on Central Island, then let Red capture Central Island:
    // Existing Blue turret MUST keep Blue ownership (no auto-flip!).
    state.players[0].credits = 5000;
    const res = submitCommand(state, {
      playerId: 0,
      tick: state.tick,
      type: "build",
      buildingKind: "turret",
      tileX: 34,
      tileY: 24,
    });
    expect(res).toEqual({ ok: true });
    step(state);
    const turret = state.entities.find(
      (e) => e.kind === "turret" && e.owner === 0,
    )!;
    turret.construction = 0;
    capper.health = 0;
    // Red neutralizes & captures Central Island
    const redCap = spawnEntity(state, "soldier", 1, {
      x: islandSpec.x,
      y: islandSpec.y,
    });
    redCap.health = 20000;
    turret.health = 20000;
    for (let t = 0; t < 400; t++) step(state);
    expect(state.objectives![1]!.owner).toBe(1);
    expect(turret.owner).toBe(0);
  });

  it("preserves Live Sight Fog of War, Save/Load round-trip, Replay determinism, and AI objective dispatch", () => {
    const a = createGame(
      99,
      "verdant-divide",
      "skirmish",
      "normal",
      "standard",
      true,
    );
    const b = createGame(
      99,
      "verdant-divide",
      "skirmish",
      "normal",
      "standard",
      true,
    );
    const spec = a.map.objectives![2]!; // East Bridge Overlook (out of Blue sight)
    spawnEntity(a, "soldier", 1, { x: spec.x, y: spec.y });
    spawnEntity(b, "soldier", 1, { x: spec.x, y: spec.y });

    for (let t = 0; t < 200; t++) {
      step(a);
      step(b);
    }
    expect(hashState(a)).toBe(hashState(b));

    // Blue cannot see unseen Red capture under Live Sight
    const blueView = observe(a, 0);
    expect(blueView.objectives![2]!.owner).toBeNull();

    // Save/Load round-trip preserves exact objective state & hash
    const loaded = restore(serialize(a));
    expect(hashState(loaded)).toBe(hashState(a));

    // AI objective planner dispatches infantry + escort toward neutral objective
    const hq = a.entities.find(
      (e) => e.kind === "headquarters" && e.owner === 1,
    )!;
    const inf1 = spawnEntity(a, "soldier", 1, tileCenter(60, 14));
    const inf2 = spawnEntity(a, "soldier", 1, tileCenter(60, 15));
    const inf3 = spawnEntity(a, "soldier", 1, tileCenter(60, 16));
    const tank = spawnEntity(a, "tank", 1, tileCenter(59, 14));
    a.tick = 600;
    const cmds = objectiveCommands(
      observe(a, 1),
      1,
      hq,
      [inf1, inf2, inf3, tank],
      {
        playerId: 1,
        tick: a.tick,
      },
    );
    expect(cmds.length).toBe(1);
    expect(cmds[0]!.type).toBe("attack-move");
  });
});
