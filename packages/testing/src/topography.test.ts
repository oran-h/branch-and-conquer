import { describe, expect, it } from "vitest";
import {
  ELEVATION_HIGH_GROUND,
  ELEVATION_PLAIN,
  ELEVATION_VALLEY,
  TERRAIN_RAMP,
  TILE,
} from "@bac/shared";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  canTraverseElevation,
  controlledVantagePoints,
  createGame,
  effectiveAttackDamage,
  effectiveAttackRange,
  elevationAdjustedSpeed,
  entityElevation,
  findPath,
  maxEffectiveRange,
  hasVantageBonus,
  observe,
  revealVision,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
  tileElevation,
  vantageOwner,
} from "@bac/simulation";

describe("tactical topography", () => {
  it("builds a 180-degree symmetric elevation grid and reachable vantage points", () => {
    const state = createGame();
    const { width, height, elevation, terrain, vantagePoints } = state.map;
    expect(elevation).toBeDefined();
    expect(elevation).toHaveLength(width * height);
    expect(vantagePoints).toBeDefined();
    expect(vantagePoints).toHaveLength(6);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const a = elevation![y * width + x];
        const b = elevation![(height - 1 - y) * width + (width - 1 - x)];
        expect(a).toBe(b);
      }
    }

    const blueHq = tileCenter(8, 36);
    const redHq = tileCenter(63, 11);
    for (const vp of vantagePoints!) {
      expect(tileElevation(state, vp.tileX, vp.tileY)).toBe(
        ELEVATION_HIGH_GROUND,
      );
      expect(terrain[vp.tileY * width + vp.tileX]).toBe(0);
      expect(findPath(state, blueHq, vp).length).toBeGreaterThan(0);
      expect(findPath(state, redHq, vp).length).toBeGreaterThan(0);
    }
  });

  it("blocks direct cliff movement and routes units through TERRAIN_RAMP spurs", () => {
    const state = createGame();
    // (19, 19) is plain (0) and (19, 20) is West Bridge Overlook high ground (+1) with no ramp at (19, 19) or (19, 20)
    expect(tileElevation(state, 19, 19)).toBe(ELEVATION_PLAIN);
    expect(tileElevation(state, 19, 20)).toBe(ELEVATION_HIGH_GROUND);
    expect(canTraverseElevation(state, 19, 19, 19, 20)).toBe(false);

    // (20, 23) is a ramp tile (TERRAIN_RAMP) connecting plain (0) to high ground (20, 22) (+1)
    expect(state.map.terrain[23 * state.map.width + 20]).toBe(TERRAIN_RAMP);
    expect(canTraverseElevation(state, 20, 23, 20, 22)).toBe(true);
    expect(canTraverseElevation(state, 20, 22, 20, 23)).toBe(true);

    // Path from north of the cliff (19, 19) onto the plateau (20, 21) must route around via the south ramp (y=23)
    const path = findPath(state, tileCenter(19, 19), tileCenter(20, 21));
    expect(path.length).toBeGreaterThan(3);
    const crossesRamp = path.some((pt) => {
      const tx = Math.floor(pt.x / TILE);
      const ty = Math.floor(pt.y / TILE);
      return state.map.terrain[ty * state.map.width + tx] === TERRAIN_RAMP;
    });
    expect(crossesRamp).toBe(true);
  });

  it("adjusts movement speed to 80% when climbing uphill and 110% when descending", () => {
    const state = createGame();
    const baseSpeed = DEFINITIONS.soldier.movement!.speed;
    const onPlain = { x: tileCenter(20, 23).x, y: tileCenter(20, 23).y };
    const onHill = { x: tileCenter(20, 22).x, y: tileCenter(20, 22).y };

    expect(elevationAdjustedSpeed(state, onPlain, onHill, baseSpeed)).toBe(
      Math.floor((baseSpeed * 80) / 100),
    );
    expect(elevationAdjustedSpeed(state, onHill, onPlain, baseSpeed)).toBe(
      Math.floor((baseSpeed * 110) / 100),
    );
    expect(elevationAdjustedSpeed(state, onPlain, onPlain, baseSpeed)).toBe(
      baseSpeed,
    );
  });

  it("applies deterministic high-ground range/damage bonuses and uphill cover penalties", () => {
    const state = createGame();
    const hillPos = { ...tileCenter(21, 21), owner: 0 as const }; // E = +1, no vantage captured yet
    const plainPos = { ...tileCenter(21, 24), owner: 1 as const }; // E = 0
    const valleyPos = { ...tileCenter(31, 41), owner: 1 as const }; // E = -1

    expect(tileElevation(state, 21, 21)).toBe(ELEVATION_HIGH_GROUND);
    expect(tileElevation(state, 21, 24)).toBe(ELEVATION_PLAIN);
    expect(tileElevation(state, 31, 41)).toBe(ELEVATION_VALLEY);

    const baseRange = DEFINITIONS.soldier.weapon!.range; // 4400
    const baseDamage = DEFINITIONS.soldier.weapon!.damage; // 13

    // Downhill (+1 -> 0): +1000 range, +15% damage (round(13 * 1.15) = 15)
    expect(effectiveAttackRange(state, hillPos, plainPos, baseRange)).toBe(
      baseRange + 1000,
    );
    expect(effectiveAttackDamage(state, hillPos, plainPos, baseDamage)).toBe(
      15,
    );

    // Two-step downhill (+1 -> -1): +2000 range, +30% damage (round(13 * 1.30) = 17)
    expect(effectiveAttackRange(state, hillPos, valleyPos, baseRange)).toBe(
      baseRange + 2000,
    );
    expect(effectiveAttackDamage(state, hillPos, valleyPos, baseDamage)).toBe(
      17,
    );

    // Uphill (0 -> +1): -500 range, -20% damage (round(13 * 0.80) = 10)
    expect(effectiveAttackRange(state, plainPos, hillPos, baseRange)).toBe(
      baseRange - 500,
    );
    expect(effectiveAttackDamage(state, plainPos, hillPos, baseDamage)).toBe(
      10,
    );

    // Live combat verification: high-ground Sentinel hits a target 5000 units away (beyond 4400 base range)
    const liveState = createGame(
      2026,
      "verdant-divide",
      "skirmish",
      "normal",
      "standard",
      false,
      "disabled",
    );
    const hillSoldier = spawnEntity(
      liveState,
      "soldier",
      0,
      tileCenter(21, 22),
    );
    const plainTarget = spawnEntity(
      liveState,
      "harvester",
      1,
      tileCenter(21, 27),
    );
    revealVision(liveState);
    const initialHealth = plainTarget.health;
    step(liveState);
    expect(plainTarget.health).toBe(initialHealth - 15);
    expect(entityElevation(liveState, hillSoldier)).toBe(ELEVATION_HIGH_GROUND);
    expect(liveState.events).toContainEqual(
      expect.objectContaining({
        type: "shot",
        entityId: hillSoldier.id,
        hit: {
          shooterKind: "soldier",
          targetId: plainTarget.id,
          targetKind: "harvester",
          shield: "none",
        },
      }),
    );
  });

  it.each(["harvester", "heavy-harvester"] as const)(
    "%s cannot capture or contest for either player",
    (kind) => {
      for (const owner of [0, 1] as const) {
        const state = createGame(
          2026,
          "verdant-divide",
          "skirmish",
          "normal",
          "standard",
          false,
          "disabled",
        );
        const vantage = state.map.vantagePoints!.find((vp) => vp.id === 3)!;
        const opponent = owner === 0 ? 1 : 0;
        spawnEntity(state, kind, owner, vantage);
        expect(vantageOwner(state, vantage)).toBeNull();
        expect(siteCheck(state, owner, "turret", 22, 21).ok).toBe(false);
        const soldier = spawnEntity(state, "soldier", opponent, vantage);
        expect(vantageOwner(state, vantage)).toBe(opponent);
        expect(hasVantageBonus(state, soldier)).toBe(true);
        expect(siteCheck(state, opponent, "turret", 22, 21)).toEqual({
          ok: true,
        });
      }
    },
  );

  it("captures vantage points, grants +1000 aura range, and unlocks 3-tile forward turret construction", () => {
    const state = createGame(
      2026,
      "verdant-divide",
      "skirmish",
      "normal",
      "standard",
      false,
      "disabled",
    );
    state.players[0].credits = 2000;
    const westBridgeVp = state.map.vantagePoints!.find((vp) => vp.id === 3)!;
    expect(westBridgeVp.tileX).toBe(20);
    expect(westBridgeVp.tileY).toBe(21);

    // Uncontrolled initially: the hill (22, 21) is outside blue perimeter, so building there fails.
    expect(vantageOwner(state, westBridgeVp)).toBeNull();
    expect(siteCheck(state, 0, "turret", 22, 21)).toEqual({
      ok: false,
      reason:
        "Build within your headquarters perimeter or an expansion anchor zone.",
    });

    // Harvesters alone do not capture vantage points
    const harvester = spawnEntity(state, "harvester", 0, westBridgeVp);
    expect(vantageOwner(state, westBridgeVp)).toBeNull();
    harvester.health = 0;

    // Friendly Sentinel on the vantage point captures it
    const scout = spawnEntity(state, "soldier", 0, westBridgeVp);
    expect(vantageOwner(state, westBridgeVp)).toBe(0);
    expect(controlledVantagePoints(state, 0).map((vp) => vp.id)).toContain(3);
    expect(hasVantageBonus(state, scout)).toBe(true);

    // Range from hill with controlled vantage point against plain target: +1000 (hill) + 1000 (vantage) = +2000
    const plainPos = { ...tileCenter(20, 25), owner: 1 as const };
    expect(
      effectiveAttackRange(
        state,
        scout,
        plainPos,
        DEFINITIONS.soldier.weapon!.range,
      ),
    ).toBe(DEFINITIONS.soldier.weapon!.range + 2000);

    // Contested when an enemy combat unit enters the control radius
    const redContester = spawnEntity(state, "soldier", 1, {
      x: westBridgeVp.x + 400,
      y: westBridgeVp.y,
    });
    expect(vantageOwner(state, westBridgeVp)).toBeNull();
    state.entities = state.entities.filter((e) => e.id !== redContester.id);
    expect(vantageOwner(state, westBridgeVp)).toBe(0);

    // Forward construction within 3 tiles on the same high-ground plateau is now legal
    expect(siteCheck(state, 0, "turret", 22, 21)).toEqual({ ok: true });
    expect(siteCheck(state, 0, "sniper-tower", 22, 20)).toEqual({ ok: true });

    // Building directly on the Vantage Point tile or on a ramp tile is rejected
    expect(siteCheck(state, 0, "turret", 20, 21)).toEqual({
      ok: false,
      reason: "Keep ramps and vantage points clear.",
    });
    expect(siteCheck(state, 0, "turret", 20, 23)).toEqual({
      ok: false,
      reason: "Keep ramps and vantage points clear.",
    });

    // Submitting the forward build command places the turret on the hill
    const res = submitCommand(state, {
      type: "build",
      playerId: 0,
      tick: state.tick,
      buildingKind: "turret",
      tileX: 22,
      tileY: 21,
    });
    expect(res).toEqual({ ok: true });
    step(state);
    const turret = state.entities.find(
      (e) =>
        e.kind === "turret" &&
        e.owner === 0 &&
        Math.floor(e.x / TILE) === 22 &&
        Math.floor(e.y / TILE) === 21,
    );
    expect(turret).toBeDefined();
  });

  it("keeps observed and authoritative forward sites identical after a legacy mine and a control swap", () => {
    const legacy = createGame(
      2026,
      "verdant-divide",
      "skirmish",
      "normal",
      "standard",
      false,
      "disabled",
    );
    const west = legacy.map.vantagePoints!.find((vp) => vp.id === 3)!;
    const empty = restore(serialize(legacy));
    legacy.mines.push({ owner: 1, tileX: 22, tileY: 21 });
    const migrated = restore(serialize(legacy));
    expect(serialize(migrated)).toBe(serialize(empty));
    expect(serialize(restore(serialize(migrated)))).toBe(serialize(empty));

    for (const game of [empty, migrated]) {
      const blue = spawnEntity(game, "soldier", 0, west);
      revealVision(game);
      const checkSite = (player: 0 | 1, allowed: boolean) => {
        const preview = siteCheck(
          observe(game, player),
          player,
          "turret",
          22,
          21,
        );
        expect(preview.ok).toBe(allowed);
        expect(siteCheck(game, player, "turret", 22, 21)).toEqual(preview);
      };
      checkSite(0, true);
      spawnEntity(game, "soldier", 1, west);
      revealVision(game);
      checkSite(0, false);
      checkSite(1, false);
      Object.assign(blue, tileCenter(10, 12));
      checkSite(1, true);
    }
  });

  it("displays only downhill range bonuses within firing distance", () => {
    const state = createGame();
    const overlook = state.map.vantagePoints![0]!;
    const attacker = spawnEntity(state, "soldier", 0, overlook);
    const base = DEFINITIONS.soldier.weapon!.range;
    expect(maxEffectiveRange(state, attacker, base)).toBe(5 * TILE);

    // A valley diagonally inside the bounding box can still be outside the circle.
    const setValley = (dx: number, dy: number) => {
      state.map.elevation![
        (overlook.tileY + dy) * state.map.width + overlook.tileX + dx
      ] = ELEVATION_VALLEY;
    };
    setValley(5, 5);
    expect(maxEffectiveRange(state, attacker, base)).toBe(5 * TILE);
    setValley(5, 0);
    expect(maxEffectiveRange(state, attacker, base)).toBe(6 * TILE);
  });

  it("rejects corrupt elevation and vantage records on restore", () => {
    const state = createGame();
    const vp = state.map.vantagePoints![0]!;
    for (const points of [
      [null],
      [vp, vp],
      [{ ...vp, radius: -1 }],
      [{ ...vp, tileX: -1 }],
      [{ ...vp, x: 0 }],
    ]) {
      expect(() =>
        restore(
          JSON.stringify({
            ...state,
            map: { ...state.map, vantagePoints: points },
          }),
        ),
      ).toThrow("Invalid vantage points");
    }
    state.map.elevation![0] = 2;
    expect(() => restore(serialize(state))).toThrow("Invalid elevation map");
  });

  it("preserves topography in snapshots and hydrates legacy snapshots without elevation", () => {
    const state = createGame();
    const roundTrip = restore(serialize(state));
    expect(roundTrip.map.elevation).toEqual(state.map.elevation);
    expect(roundTrip.map.vantagePoints).toEqual(state.map.vantagePoints);

    const legacyRaw = JSON.parse(serialize(state)) as {
      map: { elevation?: number[]; vantagePoints?: unknown[] };
    };
    delete legacyRaw.map.elevation;
    delete legacyRaw.map.vantagePoints;
    const hydrated = restore(JSON.stringify(legacyRaw));
    expect(hydrated.map.elevation).toHaveLength(
      state.map.width * state.map.height,
    );
    expect(hydrated.map.elevation?.every((v) => v === 0)).toBe(true);
    expect(hydrated.map.vantagePoints).toEqual([]);
  });
});
