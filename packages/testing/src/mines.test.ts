import { describe, expect, it } from "vitest";
import { MINE_COST, MINE_DAMAGE, MINE_LIMIT, tileCenter } from "@bac/content";
import {
  createGame,
  observe,
  validateCommand,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { GameState, PlayerId } from "@bac/shared";
import { advance } from "./index";

const place = (
  s: GameState,
  sentinelId = 3,
  playerId: PlayerId = 0,
  tick = s.tick,
) => submitCommand(s, { type: "place-mine", playerId, tick, sentinelId });

describe("crystal mines", () => {
  it.each([0, 1] as const)(
    "applies the public vantage radius for player %s",
    (owner) => {
      for (const occupants of [[], [0], [1], [0, 1]] as PlayerId[][]) {
        const s = createGame();
        const vp = s.map.vantagePoints![0]!;
        for (const side of occupants)
          spawnEntity(s, "soldier", side, tileCenter(vp.tileX, vp.tileY));
        const unit = spawnEntity(
          s,
          "soldier",
          owner,
          tileCenter(vp.tileX + 3, vp.tileY),
        );
        const command = {
          type: "place-mine",
          playerId: owner,
          tick: s.tick,
          sentinelId: unit.id,
        } as const;
        const denied = { ok: false, reason: "Too close to a vantage point." };
        expect(validateCommand(observe(s, owner), command)).toEqual(denied);
        expect(submitCommand(s, command)).toEqual(denied);
        Object.assign(unit, tileCenter(vp.tileX + 3, vp.tileY + 1));
        expect(validateCommand(observe(s, owner), command).ok).toBe(true);
        expect(submitCommand(s, command).ok).toBe(true);
      }
    },
  );

  it("removes legacy vantage mines without refunds and rechecks queued orders without spending", () => {
    const s = createGame();
    const vp = s.map.vantagePoints![0]!;
    const outside = { owner: 1, tileX: vp.tileX + 4, tileY: vp.tileY } as const;
    for (const owner of [0, 1] as const) {
      s.mines.push({ owner, tileX: vp.tileX + 3, tileY: vp.tileY });
      const unit = spawnEntity(
        s,
        "soldier",
        owner,
        tileCenter(vp.tileX, vp.tileY),
      );
      s.commands.push({
        type: "place-mine",
        playerId: owner,
        tick: s.tick,
        sentinelId: unit.id,
      });
    }
    s.mines.push(outside);
    const loaded = restore(serialize(s));
    expect(loaded.mines).toEqual([outside]);
    expect(loaded.players).toEqual(s.players);
    const control = restore(serialize(loaded));
    control.commands = [];
    step(control);
    step(loaded);
    expect(loaded.mines).toEqual([outside]);
    expect(loaded.players).toEqual(control.players);
  });

  it("allows Shielded Sentinels on both teams to place mines and absorbs mine blasts through shield before health", () => {
    const s = createGame();
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    const blueShielded = spawnEntity(
      s,
      "shielded-sentinel",
      0,
      tileCenter(10, 12),
    );
    const redShielded = spawnEntity(
      s,
      "shielded-sentinel",
      1,
      // (15, 12): a 3×3 Storm Beacon lets Blue build up to (14, 12), where
      // fog-of-war rules refuse Red's mines.
      tileCenter(15, 12),
    );
    expect(place(s, blueShielded.id, 0).ok).toBe(true);
    expect(place(s, redShielded.id, 1).ok).toBe(true);
    step(s);
    expect(s.mines).toEqual([
      { owner: 0, tileX: 10, tileY: 12 },
      { owner: 1, tileX: 15, tileY: 12 },
    ]);

    // Separate the two Sentinels outside weapon range before testing mine detonation so rifle fire does not mix with blast damage.
    Object.assign(redShielded, tileCenter(25, 12));
    Object.assign(blueShielded, tileCenter(15, 12));
    step(s);
    expect(blueShielded.shield).toBe(100 - MINE_DAMAGE);
    expect(blueShielded.health).toBe(blueShielded.maxHealth);

    // Move red Shielded Sentinel with partial shield (15) onto blue's mine at (10, 12): overflows into health.
    Object.assign(blueShielded, tileCenter(2, 12));
    redShielded.shield = 15;
    Object.assign(redShielded, tileCenter(10, 12));
    step(s);
    expect(redShielded.shield).toBe(0);
    expect(redShielded.health).toBe(redShielded.maxHealth - (MINE_DAMAGE - 15));
  });

  it("charges once, preserves orders and rejects foreign or incompatible units", () => {
    const s = createGame(),
      credits = s.players[0].credits;
    for (const id of [1, 2, 8, 999]) expect(place(s, id).ok).toBe(false);
    submitCommand(s, {
      type: "move",
      playerId: 0,
      tick: 0,
      entityIds: [3],
      destination: tileCenter(16, 30),
    });
    expect(place(s).ok).toBe(true);
    expect(place(s).ok).toBe(false);
    step(s);
    expect(s.mines).toEqual([{ owner: 0, tileX: 11, tileY: 36 }]);
    expect(s.players[0].credits).toBe(credits - MINE_COST);
    expect(s.entities.find((e) => e.id === 3)!.order.type).toBe("move");
    expect(place(s).ok).toBe(false);
    expect(place(s, 8, 1).ok).toBe(true);
    step(s);
    expect(s.mines.map((m) => m.owner)).toEqual([0, 1]);
  });

  it("reserves credits across both production and mine commands", () => {
    for (const mineFirst of [true, false]) {
      const s = createGame();
      s.players[0].credits = 100;
      const produce = () =>
        submitCommand(s, {
          type: "produce",
          kind: "soldier",
          playerId: 0,
          tick: 0,
          headquartersId: 1,
        });
      expect((mineFirst ? place(s) : produce()).ok).toBe(true);
      expect((mineFirst ? produce() : place(s)).ok).toBe(false);
      step(s);
      expect(s.players[0].credits).toBe(mineFirst ? 50 : 10);
    }
  });

  it("accounts for the team limit and rechecks the tile and surviving Sentinel at execution", () => {
    const s = createGame();
    const fourth = spawnEntity(s, "soldier", 0, tileCenter(10, 10)),
      fifth = spawnEntity(s, "soldier", 0, tileCenter(11, 10));
    for (const id of [3, 4, 5, fourth.id]) expect(place(s, id).ok).toBe(true);
    expect(place(s, fifth.id).ok).toBe(false);
    const credits = s.players[0].credits;
    step(s);
    expect(s.mines.length).toBe(MINE_LIMIT);
    expect(s.players[0].credits).toBe(credits - MINE_LIMIT * MINE_COST);
    expect(place(s, fifth.id).ok).toBe(false);
    const other = createGame();
    expect(place(other, 3, 0, 1).ok).toBe(true);
    expect(place(other, 4, 0, 1).ok).toBe(true);
    expect(place(other, 5, 0, 1).ok).toBe(true);
    // Two queued placements can end up on the same tile; a third unit is lost.
    const second = other.entities.find((e) => e.id === 4)!;
    Object.assign(second, tileCenter(11, 36));
    other.entities.find((e) => e.id === 5)!.health = 0;
    advance(other, 2);
    expect(other.mines).toHaveLength(1);
    expect(other.players[0].credits).toBe(credits - MINE_COST);
  });

  it("lets a friend cross and consumes the mine on a moving enemy once, including after restore", () => {
    const s = createGame();
    place(s);
    step(s);
    // Keep the real movement system, with no nearby Sentinel fire during the crossing.
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    const origin = tileCenter(12, 36),
      destination = tileCenter(11, 36);
    const send = (owner: PlayerId) => {
      const unit = spawnEntity(s, "harvester", owner, origin);
      submitCommand(s, {
        type: "move",
        entityIds: [unit.id],
        destination,
        playerId: owner,
        tick: s.tick,
      });
      return unit;
    };
    const friend = send(0);
    advance(s, 30);
    expect(s.mines).toHaveLength(1);
    expect(friend.health).toBe(friend.maxHealth);
    const enemy = send(1),
      resumed = restore(serialize(s));
    advance(s, 20);
    advance(resumed, 20);
    expect(s.mines).toEqual([]);
    expect(enemy.health).toBe(enemy.maxHealth - MINE_DAMAGE);
    expect(serialize(resumed)).toBe(serialize(s));
    advance(s, 10);
    expect(enemy.health).toBe(enemy.maxHealth - MINE_DAMAGE);
  });

  it("replays placements and accepts snapshots from before mine support", () => {
    const a = createGame(),
      b = createGame();
    for (const s of [a, b]) {
      place(s);
      place(s, 8, 1, 4);
      advance(s, 60);
    }
    expect(serialize(a)).toBe(serialize(b));
    const legacy = JSON.parse(serialize(createGame()));
    delete legacy.mines;
    expect(restore(JSON.stringify(legacy))).toEqual(createGame());
  });

  it("rejects out-of-bounds, duplicate-tile, and over-limit mines during restore", () => {
    const outOfBounds = createGame();
    outOfBounds.mines.push({ owner: 0, tileX: -1, tileY: 5 });
    expect(() => restore(serialize(outOfBounds))).toThrow("Invalid mine list");

    const duplicate = createGame();
    duplicate.mines.push(
      { owner: 0, tileX: 10, tileY: 10 },
      { owner: 0, tileX: 10, tileY: 10 },
    );
    expect(() => restore(serialize(duplicate))).toThrow("Invalid mine list");

    const overLimit = createGame();
    for (let i = 0; i <= MINE_LIMIT; i++)
      overLimit.mines.push({ owner: 0, tileX: 10 + i, tileY: 10 });
    expect(() => restore(serialize(overLimit))).toThrow("Invalid mine list");

    // Opposing players may legally hold mines on the same open tile.
    const opposing = createGame();
    opposing.mines.push(
      { owner: 0, tileX: 11, tileY: 36 },
      { owner: 1, tileX: 11, tileY: 36 },
    );
    expect(restore(serialize(opposing)).mines).toHaveLength(2);
  });
});
