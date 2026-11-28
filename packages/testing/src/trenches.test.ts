import { describe, expect, it } from "vitest";
import { TILE } from "@bac/shared";
import { MINE_COST, TRENCH_COST, TRENCH_LIMIT, tileCenter } from "@bac/content";
import {
  createGame,
  observe,
  validateCommand,
  validateTrench,
  findPath,
  hasTrench,
  isEntrenched,
  restore,
  serialize,
  shotDamage,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  walkable,
} from "@bac/simulation";

describe("trench digging", () => {
  it.each([0, 1] as const)(
    "keeps hidden mines private when player %i digs",
    (owner) => {
      const plain = createGame(42);
      plain.entities = plain.entities.filter((e) => e.kind === "headquarters");
      const unit = spawnEntity(plain, "soldier", owner, tileCenter(12, 13));
      const mined = restore(serialize(plain));
      const mine = {
        owner: (owner === 0 ? 1 : 0) as 0 | 1,
        tileX: 13,
        tileY: 13,
      };
      mined.mines.push(mine);
      expect(observe(mined, owner)).toEqual(observe(plain, owner));
      for (const state of [plain, mined]) {
        expect(validateTrench(state, owner, unit.id, 13, 13)).toEqual({
          ok: true,
        });
        expect(
          validateTrench(observe(state, owner), owner, unit.id, 13, 13),
        ).toEqual({ ok: true });
        const credits = state.players[owner].credits;
        expect(
          submitCommand(state, {
            type: "dig-trench",
            playerId: owner,
            tick: state.tick,
            sentinelId: unit.id,
            tileX: 13,
            tileY: 13,
          }),
        ).toEqual({ ok: true });
        step(state);
        expect(state.players[owner].credits).toBe(credits - TRENCH_COST);
        expect(state.trenches).toEqual([{ owner, tileX: 13, tileY: 13 }]);
      }
      expect(mined.mines).toEqual([mine]);
      expect(observe(mined, owner)).toEqual(observe(plain, owner));
      const friendly = createGame();
      friendly.entities = [];
      const digger = spawnEntity(
        friendly,
        "soldier",
        owner,
        tileCenter(12, 13),
      );
      friendly.mines.push({ ...mine, owner });
      expect(validateTrench(friendly, owner, digger.id, 13, 13).ok).toBe(false);
    },
  );

  it.each([0, 1] as const)(
    "validates static trench sites for owner %i",
    (owner) => {
      for (const terrain of [1, 2, 3, 4, 5, 6, 7]) {
        const state = createGame();
        state.map.terrain[13 * state.map.width + 13] = terrain;
        state.trenches = [{ owner, tileX: 13, tileY: 13 }];
        expect(() => restore(serialize(state))).toThrow("Invalid trench site");
      }
      for (const buildingOwner of [0, 1] as const) {
        const state = createGame();
        const building = state.entities.find(
          (e) => e.kind === "headquarters" && e.owner === buildingOwner,
        )!;
        state.trenches = [{ owner, ...tileOf(building) }];
        expect(() => restore(serialize(state))).toThrow("Invalid trench site");
      }
      const state = createGame();
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      spawnEntity(state, "medic", owner, tileCenter(13, 13));
      state.trenches = [{ owner, tileX: 13, tileY: 13 }];
      state.mines.push({ id: state.nextId++, owner, tileX: 13, tileY: 13 });
      state.players[owner].credits = 0;
      const resumed = restore(serialize(state));
      expect(resumed).toEqual(state);
      step(state);
      step(resumed);
      expect(resumed).toEqual(state);
      for (const invalid of [null, {}, "invalid"]) {
        const saved = JSON.parse(serialize(state));
        saved.trenches = invalid;
        expect(() => restore(JSON.stringify(saved))).toThrow(
          "Invalid trench list",
        );
      }
    },
  );

  // Tiles near each side's own base, outside vantage and enemy build areas.
  const mineSites = { 0: [12, 36, 2], 1: [59, 11, -2] } as const;

  it.each([0, 1] as const)(
    "refuses a mine in player %i's own trench without spending credits or a slot",
    (owner) => {
      const [x, y, dx] = mineSites[owner];
      const state = createGame(2026);
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      state.players[owner].credits = 1000;
      const digger = spawnEntity(state, "soldier", owner, tileCenter(x, y));
      const control = spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(x + dx, y),
      );
      const mine = (sentinelId: number) =>
        ({
          type: "place-mine",
          playerId: owner,
          tick: state.tick,
          sentinelId,
        }) as const;
      const denied = {
        ok: false,
        reason: "Mines cannot go in your own trench.",
      };

      // Same tick: a queued trench on the Sentinel's tile already refuses the mine.
      expect(
        submitCommand(state, {
          type: "dig-trench",
          playerId: owner,
          tick: state.tick,
          sentinelId: digger.id,
          tileX: x,
          tileY: y,
        }),
      ).toEqual({ ok: true });
      expect(submitCommand(state, mine(digger.id))).toEqual({
        ok: false,
        reason: "A trench is queued on this tile.",
      });
      step(state);
      expect(state.trenches).toEqual([{ owner, tileX: x, tileY: y }]);

      // Trench first, then mine: refused by validation for the player's own view too.
      expect(validateCommand(state, mine(digger.id))).toEqual(denied);
      expect(validateCommand(observe(state, owner), mine(digger.id))).toEqual(
        denied,
      );
      // Execution repeats the check, so a command that skipped validation does nothing.
      const credits = state.players[owner].credits;
      state.commands.push(mine(digger.id));
      step(state);
      expect(state.players[owner].credits).toBe(credits);
      expect(state.mines).toEqual([]);

      // Open ground beside the trench still accepts a mine.
      const mineId = state.nextId;
      expect(submitCommand(state, mine(control.id))).toEqual({ ok: true });
      step(state);
      expect(state.players[owner].credits).toBe(credits - MINE_COST);
      expect(state.mines).toEqual([
        { id: mineId, owner, tileX: x + dx, tileY: y },
      ]);

      // Mine first, then trench: digging on the friendly mine is still refused.
      expect(validateTrench(state, owner, control.id, x + dx, y)).toEqual({
        ok: false,
        reason: "Mine occupies this tile.",
      });
    },
  );

  it("spends credits, lets friendly infantry enter for 35% cover, and blocks enemies and vehicles", () => {
    const state = createGame(42);
    const blue = spawnEntity(state, "soldier", 0, tileCenter(12, 13));
    const blueTank = spawnEntity(state, "tank", 0, tileCenter(11, 13));
    const red = spawnEntity(state, "soldier", 1, tileCenter(14, 13));
    const startCredits = state.players[0].credits;

    expect(walkable(state, 13, 13)).toBe(true);
    const result = submitCommand(state, {
      type: "dig-trench",
      playerId: 0,
      tick: state.tick,
      sentinelId: blue.id,
      tileX: 13,
      tileY: 13,
    });
    expect(result).toEqual({ ok: true });
    step(state);

    expect(state.players[0].credits).toBe(startCredits - TRENCH_COST);
    expect(hasTrench(state, 13, 13)).toBe(true);
    // Friendly infantry can enter; enemy infantry and friendly vehicles cannot.
    expect(walkable(state, 13, 13, blue)).toBe(true);
    expect(walkable(state, 13, 13, red)).toBe(false);
    expect(walkable(state, 13, 13, blueTank)).toBe(false);

    // Enemy pathfinding routes around the trench instead of stepping onto (13, 13).
    const enemyPath = findPath(
      state,
      tileCenter(14, 13),
      tileCenter(12, 13),
      undefined,
      red,
    );
    expect(enemyPath.length).toBeGreaterThan(2);
    expect(
      enemyPath.some((p) => {
        const t = tileOf(p);
        return t.tileX === 13 && t.tileY === 13;
      }),
    ).toBe(false);

    // Digging directly under the Sentinel entrenches it immediately for 35% damage reduction.
    const openDamage = shotDamage(state, red, blue);
    const digSelf = submitCommand(state, {
      type: "dig-trench",
      playerId: 0,
      tick: state.tick,
      sentinelId: blue.id,
      tileX: 12,
      tileY: 13,
    });
    expect(digSelf).toEqual({ ok: true });
    step(state);
    expect(isEntrenched(state, blue)).toBe(true);
    const coveredDamage = shotDamage(state, red, blue);
    expect(coveredDamage).toBeLessThan(openDamage);
    expect(coveredDamage).toBe(
      Math.max(1, Math.floor((openDamage * 65 + 50) / 100)),
    );

    // Sentinels can still fire over trenches at enemies on the other side.
    const hpBefore = red.health;
    for (let i = 0; i < 20; i++) step(state);
    expect(red.health).toBeLessThan(hpBefore);
  });

  it("enforces range, ownership, credit, limit, and obstacle boundaries", () => {
    const state = createGame(7);
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(15, 14));
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(15, 15));
    const enemy = spawnEntity(state, "soldier", 1, tileCenter(17, 14));

    // Out of range (> 2 tiles).
    expect(
      submitCommand(state, {
        type: "dig-trench",
        playerId: 0,
        tick: state.tick,
        sentinelId: sentinel.id,
        tileX: 18,
        tileY: 14,
      }).ok,
    ).toBe(false);

    // Non-Sentinel or enemy unit cannot dig.
    expect(
      submitCommand(state, {
        type: "dig-trench",
        playerId: 0,
        tick: state.tick,
        sentinelId: harvester.id,
        tileX: 16,
        tileY: 14,
      }).ok,
    ).toBe(false);
    expect(
      submitCommand(state, {
        type: "dig-trench",
        playerId: 0,
        tick: state.tick,
        sentinelId: enemy.id,
        tileX: 16,
        tileY: 14,
      }).ok,
    ).toBe(false);

    // Tile occupied by another unit is rejected.
    expect(
      submitCommand(state, {
        type: "dig-trench",
        playerId: 0,
        tick: state.tick,
        sentinelId: sentinel.id,
        tileX: 15,
        tileY: 15,
      }).ok,
    ).toBe(false);

    // Enforces per-player TRENCH_LIMIT.
    state.players[0].credits = TRENCH_COST * (TRENCH_LIMIT + 2);
    for (let i = 0; i < TRENCH_LIMIT; i++) {
      state.trenches.push({ owner: 0, tileX: 10 + i * 2, tileY: 4 });
    }
    const overLimit = submitCommand(state, {
      type: "dig-trench",
      playerId: 0,
      tick: state.tick,
      sentinelId: sentinel.id,
      tileX: 16,
      tileY: 14,
    });
    expect(overLimit).toEqual({
      ok: false,
      reason: "Active trench limit reached.",
    });
  });

  it("preserves trenches across snapshots, migrates legacy snapshots, and rejects corrupt data", () => {
    const state = createGame(99);
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(12, 13));
    submitCommand(state, {
      type: "dig-trench",
      playerId: 0,
      tick: state.tick,
      sentinelId: sentinel.id,
      tileX: 13,
      tileY: 13,
    });
    step(state);

    const restored = restore(serialize(state));
    expect(restored.trenches).toEqual([{ owner: 0, tileX: 13, tileY: 13 }]);
    expect(walkable(restored, 13, 13)).toBe(false);

    // Legacy snapshot without `trenches` field migrates to empty list.
    const legacy = JSON.parse(serialize(state)) as Record<string, unknown>;
    delete legacy.trenches;
    expect(restore(JSON.stringify(legacy)).trenches).toEqual([]);

    // Corrupt entries (bad coordinates, duplicate tile, bad owner) are rejected.
    const badCoord = JSON.parse(serialize(state)) as { trenches: unknown[] };
    badCoord.trenches = [{ owner: 0, tileX: -1, tileY: 0 }];
    expect(() => restore(JSON.stringify(badCoord))).toThrow(
      "Invalid trench list",
    );

    const dup = JSON.parse(serialize(state)) as { trenches: unknown[] };
    dup.trenches = [
      { owner: 0, tileX: 13, tileY: 12 },
      { owner: 1, tileX: 13, tileY: 12 },
    ];
    expect(() => restore(JSON.stringify(dup))).toThrow("Invalid trench list");

    // Verify world coordinate helper consistency.
    expect(Math.floor(tileCenter(13, 12).x / TILE)).toBe(13);
  });

  it("ignores opponent future-tick trench reservations while keeping own duplicate reservation rejection", () => {
    for (const owner of [0, 1] as const) {
      const opponent = owner === 0 ? 1 : 0;
      const setup = () => {
        const state = createGame(77);
        state.players[0].credits = TRENCH_COST * 3;
        state.players[1].credits = TRENCH_COST * 3;
        const friendly = spawnEntity(
          state,
          "soldier",
          owner,
          tileCenter(12, 13),
        );
        const enemy = spawnEntity(
          state,
          "soldier",
          opponent,
          tileCenter(14, 13),
        );
        return { state, friendly, enemy };
      };

      const withoutEnemyOrder = setup();
      const withEnemyOrder = setup();
      const targetTile = { tileX: 13, tileY: 13 };

      const enemyQueued = submitCommand(withEnemyOrder.state, {
        type: "dig-trench",
        playerId: opponent,
        tick: withEnemyOrder.state.tick + 1,
        sentinelId: withEnemyOrder.enemy.id,
        ...targetTile,
      });
      expect(enemyQueued).toEqual({ ok: true });

      expect(observe(withEnemyOrder.state, owner).commands).toEqual(
        observe(withoutEnemyOrder.state, owner).commands,
      );

      const expected = validateTrench(
        withoutEnemyOrder.state,
        owner,
        withoutEnemyOrder.friendly.id,
        targetTile.tileX,
        targetTile.tileY,
      );
      expect(expected).toEqual({ ok: true });
      expect(
        validateTrench(
          withEnemyOrder.state,
          owner,
          withEnemyOrder.friendly.id,
          targetTile.tileX,
          targetTile.tileY,
        ),
      ).toEqual(expected);

      const accepted = submitCommand(withEnemyOrder.state, {
        type: "dig-trench",
        playerId: owner,
        tick: withEnemyOrder.state.tick,
        sentinelId: withEnemyOrder.friendly.id,
        ...targetTile,
      });
      expect(accepted).toEqual({ ok: true });

      const ownDuplicate = submitCommand(withEnemyOrder.state, {
        type: "dig-trench",
        playerId: owner,
        tick: withEnemyOrder.state.tick + 1,
        sentinelId: withEnemyOrder.friendly.id,
        ...targetTile,
      });
      expect(ownDuplicate).toEqual({
        ok: false,
        reason: "A trench is already queued there.",
      });
    }
  });

  it("excludes underground tunnel units from digging, surface occupancy, and surface trench cover", () => {
    const tunnelState = {
      id: 1,
      entry: 0 as const,
      progress: 50,
    };

    for (const owner of [0, 1] as const) {
      const opponent = owner === 0 ? 1 : 0;
      const setup = () => {
        const state = createGame(88);
        state.players[owner].credits = TRENCH_COST * 2;
        const friendly = spawnEntity(
          state,
          "soldier",
          owner,
          tileCenter(12, 13),
        );
        return { state, friendly };
      };

      // 1) Hidden underground traveller under an otherwise legal dig site does
      //    not leak into observe() or block public dig acceptance.
      const withoutTraveller = setup();
      const withTraveller = setup();
      const traveller = spawnEntity(
        withTraveller.state,
        "soldier",
        opponent,
        tileCenter(13, 13),
      );
      traveller.tunnel = { ...tunnelState };

      expect({ ...observe(withTraveller.state, owner), nextId: 0 }).toEqual({
        ...observe(withoutTraveller.state, owner),
        nextId: 0,
      });
      expect(
        validateTrench(
          withTraveller.state,
          owner,
          withTraveller.friendly.id,
          13,
          13,
        ),
      ).toEqual(
        validateTrench(
          withoutTraveller.state,
          owner,
          withoutTraveller.friendly.id,
          13,
          13,
        ),
      );
      expect(
        submitCommand(withTraveller.state, {
          type: "dig-trench",
          playerId: owner,
          tick: withTraveller.state.tick,
          sentinelId: withTraveller.friendly.id,
          tileX: 13,
          tileY: 13,
        }),
      ).toEqual({ ok: true });
      step(withTraveller.state);
      expect(hasTrench(withTraveller.state, 13, 13)).toBe(true);
      expect(traveller.tunnel).toBeDefined();

      // 2) Direct underground digging is rejected, and a queued surface dig
      //    fails cleanly without spending credits if the unit enters a tunnel.
      const directUnderground = setup();
      directUnderground.friendly.tunnel = { ...tunnelState };
      expect(
        submitCommand(directUnderground.state, {
          type: "dig-trench",
          playerId: owner,
          tick: directUnderground.state.tick,
          sentinelId: directUnderground.friendly.id,
          tileX: 13,
          tileY: 13,
        }),
      ).toEqual({ ok: false, reason: "Select one of your Sentinels." });

      const queuedThenEntered = setup();
      const creditsBefore = queuedThenEntered.state.players[owner].credits;
      expect(
        submitCommand(queuedThenEntered.state, {
          type: "dig-trench",
          playerId: owner,
          tick: queuedThenEntered.state.tick,
          sentinelId: queuedThenEntered.friendly.id,
          tileX: 13,
          tileY: 13,
        }),
      ).toEqual({ ok: true });
      queuedThenEntered.friendly.tunnel = { ...tunnelState };
      step(queuedThenEntered.state);
      expect(hasTrench(queuedThenEntered.state, 13, 13)).toBe(false);
      expect(queuedThenEntered.state.players[owner].credits).toBe(
        creditsBefore,
      );

      // 3) Same-tunnel underground combat ignores surface trenches overhead,
      //    while an ordinary surface defender still receives cover reduction.
      const openTunnelFight = createGame(89);
      const uAttacker = spawnEntity(
        openTunnelFight,
        "soldier",
        opponent,
        tileCenter(12, 13),
      );
      const uDefender = spawnEntity(
        openTunnelFight,
        "soldier",
        owner,
        tileCenter(13, 13),
      );
      uAttacker.tunnel = { ...tunnelState };
      uDefender.tunnel = { ...tunnelState };
      const plainUndergroundDamage = shotDamage(
        openTunnelFight,
        uAttacker,
        uDefender,
      );

      openTunnelFight.trenches.push({ owner, tileX: 13, tileY: 13 });
      expect(isEntrenched(openTunnelFight, uDefender)).toBe(false);
      expect(shotDamage(openTunnelFight, uAttacker, uDefender)).toBe(
        plainUndergroundDamage,
      );

      // Surface defender standing in its own trench still gets 35% reduction.
      const sAttacker = spawnEntity(
        openTunnelFight,
        "soldier",
        opponent,
        tileCenter(12, 14),
      );
      const sDefender = spawnEntity(
        openTunnelFight,
        "soldier",
        owner,
        tileCenter(13, 13),
      );
      expect(isEntrenched(openTunnelFight, sDefender)).toBe(true);
      expect(shotDamage(openTunnelFight, sAttacker, sDefender)).toBeLessThan(
        plainUndergroundDamage,
      );
    }
  });
});
