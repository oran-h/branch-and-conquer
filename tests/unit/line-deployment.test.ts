import { describe, expect, it, vi } from "vitest";
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));
vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));

import {
  TERRAIN_LAKE,
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TILE,
} from "../../packages/shared/src";
import {
  canStand,
  computeLineDeploymentSlots,
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  validateCommand,
} from "../../packages/simulation/src";
import { findBridgeSpans } from "../../packages/content/src";
import { view } from "../../apps/web/src/game/session";
import {
  activeLinePreview,
  beginRightDragLineDeploy,
  cancelLineDeploy,
  finishRightDragLineDeploy,
  handleLineDeployClick,
  lineDeployPhase,
  toggleLineDeploy,
  updateLineDeployHover,
} from "../../apps/web/src/input/line-deploy";

function cleanOpenMap(seed = 42) {
  const state = createGame(seed);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  // Clear terrain and elevation in the central test arena (tiles 10..34, 10..28) so tests are deterministic.
  for (let ty = 10; ty <= 28; ty++) {
    for (let tx = 10; tx <= 34; tx++) {
      const idx = ty * state.map.width + tx;
      state.map.terrain[idx] = TERRAIN_OPEN;
      if (state.map.elevation) state.map.elevation[idx] = 0;
    }
  }
  // Only the bridge tiles left outside the cleared arena remain spans (#594).
  state.bridges = findBridgeSpans(state.map);
  return state;
}

describe("Line Deployment simulation", () => {
  it("spreads infantry evenly along a line without crossing paths (1D projection)", () => {
    const state = cleanOpenMap();
    // Spawn 4 sentinels in reverse X order from their entity IDs to prove
    // assignment sorts by spatial projection rather than entity ID.
    const uRight = spawnEntity(state, "soldier", 0, {
      x: 24 * TILE + 500,
      y: 22 * TILE + 500,
    });
    const uMidR = spawnEntity(state, "soldier", 0, {
      x: 21 * TILE + 500,
      y: 22 * TILE + 500,
    });
    const uMidL = spawnEntity(state, "soldier", 0, {
      x: 18 * TILE + 500,
      y: 22 * TILE + 500,
    });
    const uLeft = spawnEntity(state, "soldier", 0, {
      x: 15 * TILE + 500,
      y: 22 * TILE + 500,
    });

    const start = { x: 14 * TILE + 500, y: 15 * TILE + 500 };
    const end = { x: 26 * TILE + 500, y: 15 * TILE + 500 };

    const slots = computeLineDeploymentSlots(
      state,
      [uRight, uMidR, uMidL, uLeft],
      start,
      end,
    );
    const byId = new Map(slots.map((s) => [s.unitId, s]));

    expect(byId.get(uLeft.id)!.destination.x).toBeLessThan(
      byId.get(uMidL.id)!.destination.x,
    );
    expect(byId.get(uMidL.id)!.destination.x).toBeLessThan(
      byId.get(uMidR.id)!.destination.x,
    );
    expect(byId.get(uMidR.id)!.destination.x).toBeLessThan(
      byId.get(uRight.id)!.destination.x,
    );
    for (const slot of slots) {
      expect(slot.status).toBe("valid");
      expect(Math.abs(slot.destination.y - start.y)).toBeLessThanOrEqual(TILE);
    }
  });

  it("wraps overflow units into rear ranks behind a short line toward their centroid", () => {
    const state = cleanOpenMap();
    const units = [];
    for (let i = 0; i < 8; i++) {
      units.push(
        spawnEntity(state, "soldier", 0, {
          x: (16 + i) * TILE + 500,
          y: 24 * TILE + 500,
        }),
      );
    }
    // Short 2-tile horizontal line at y = 14 (north of the units at y = 24)
    const start = { x: 18 * TILE + 500, y: 14 * TILE + 500 };
    const end = { x: 20 * TILE + 500, y: 14 * TILE + 500 };
    const slots = computeLineDeploymentSlots(state, units, start, end);

    expect(slots).toHaveLength(8);
    // Every ground unit gets a distinct tile
    const uniqueTiles = new Set(
      slots.map(
        (s) => `${tileOf(s.destination).tileX},${tileOf(s.destination).tileY}`,
      ),
    );
    expect(uniqueTiles.size).toBe(8);
    // Rear ranks wrap south (larger Y, toward centroid at y = 24)
    const ys = slots.map((s) => s.destination.y);
    expect(Math.max(...ys)).toBeGreaterThan(start.y + TILE * 0.5);
  });

  it("separates ground, air, and naval units cleanly by domain", () => {
    const state = cleanOpenMap();
    // Create a horizontal river strip at y = 16..18 using exported TERRAIN_LAKE
    for (let ty = 16; ty <= 18; ty++) {
      for (let tx = 12; tx <= 28; tx++) {
        state.map.terrain[ty * state.map.width + tx] = TERRAIN_LAKE;
      }
    }
    const tank = spawnEntity(state, "tank", 0, {
      x: 15 * TILE + 500,
      y: 22 * TILE + 500,
    });
    const chopper = spawnEntity(state, "aircraft", 0, {
      x: 18 * TILE + 500,
      y: 22 * TILE + 500,
    });
    const boat = spawnEntity(state, "gunboat", 0, {
      x: 14 * TILE + 500,
      y: 17 * TILE + 500,
    });

    // Draw line across the water strip (y = 17)
    const start = { x: 15 * TILE + 500, y: 17 * TILE + 500 };
    const end = { x: 24 * TILE + 500, y: 17 * TILE + 500 };
    const slots = computeLineDeploymentSlots(
      state,
      [tank, chopper, boat],
      start,
      end,
    );
    const byId = new Map(slots.map((s) => [s.unitId, s]));

    // Tank must snap off the water strip onto walkable ground
    const tankSlot = byId.get(tank.id)!;
    const tankTile = tileOf(tankSlot.destination);
    expect(canStand(state, "ground", tankTile.tileX, tankTile.tileY)).toBe(
      true,
    );
    expect(tankTile.tileY < 16 || tankTile.tileY > 18).toBe(true);
    expect(tankSlot.status).toBe("snapped");

    // Gunboat must stay directly on the created river strip (not a distant fallback)
    const boatSlot = byId.get(boat.id)!;
    const boatTile = tileOf(boatSlot.destination);
    expect(boatSlot.status).toBe("valid");
    expect(canStand(state, "water", boatTile.tileX, boatTile.tileY)).toBe(true);
    expect(boatTile.tileY).toBe(17);
    expect(boatTile.tileX).toBeGreaterThanOrEqual(12);
    expect(boatTile.tileX).toBeLessThanOrEqual(28);

    // Helicopter stays directly on the line over water without snapping
    const airSlot = byId.get(chopper.id)!;
    expect(airSlot.status).toBe("valid");
    expect(tileOf(airSlot.destination).tileY).toBe(17);
  });

  it("snaps blocked rock slots to unique legal tiles with no overlaps", () => {
    const state = cleanOpenMap();
    // Place rock obstacles along y = 16, x = 16..22
    for (let tx = 16; tx <= 22; tx++) {
      state.map.terrain[16 * state.map.width + tx] = TERRAIN_ROCK;
    }
    const units = [];
    for (let i = 0; i < 5; i++) {
      units.push(
        spawnEntity(state, "soldier", 0, {
          x: (15 + i * 2) * TILE + 500,
          y: 21 * TILE + 500,
        }),
      );
    }

    const slots = computeLineDeploymentSlots(
      state,
      units,
      { x: 16 * TILE + 500, y: 16 * TILE + 500 },
      { x: 22 * TILE + 500, y: 16 * TILE + 500 },
    );

    const tileKeys = new Set<string>();
    for (const slot of slots) {
      expect(slot.status).toBe("snapped");
      const t = tileOf(slot.destination);
      expect(canStand(state, "ground", t.tileX, t.tileY)).toBe(true);
      expect(t.tileY).not.toBe(16);
      tileKeys.add(`${t.tileX},${t.tileY}`);
    }
    expect(tileKeys.size).toBe(5);
  });

  it("marks excess units blocked instead of duplicating a reserved fallback tile (both owners)", () => {
    for (const owner of [0, 1] as const) {
      const state = cleanOpenMap();
      // Fill the arena around (22, 19) with rock so only one legal tile exists
      // inside the 6-ring neighborhood (16..28, 13..25).
      for (let ty = 10; ty <= 28; ty++) {
        for (let tx = 10; tx <= 34; tx++) {
          state.map.terrain[ty * state.map.width + tx] = TERRAIN_ROCK;
        }
      }
      state.map.terrain[19 * state.map.width + 22] = TERRAIN_OPEN;
      // Starting pads outside the 6-ring neighborhood
      state.map.terrain[10 * state.map.width + 10] = TERRAIN_OPEN;
      state.map.terrain[10 * state.map.width + 11] = TERRAIN_OPEN;

      const u1 = spawnEntity(state, "soldier", owner, {
        x: 10 * TILE + 500,
        y: 10 * TILE + 500,
      });
      const u2 = spawnEntity(state, "soldier", owner, {
        x: 11 * TILE + 500,
        y: 10 * TILE + 500,
      });

      // Give both units an existing Hold Position order before line deployment
      expect(
        submitCommand(state, {
          type: "hold-position",
          playerId: owner,
          tick: state.tick,
          entityIds: [u1.id, u2.id],
        }).ok,
      ).toBe(true);
      step(state);
      expect(u1.order.type).toBe("hold-position");
      expect(u2.order.type).toBe("hold-position");

      // Short line whose two ideal positions both fall in the single open tile (22, 19)
      const start = { x: 22 * TILE + 200, y: 19 * TILE + 500 };
      const end = { x: 22 * TILE + 800, y: 19 * TILE + 500 };
      const slots = computeLineDeploymentSlots(state, [u1, u2], start, end);

      const nonBlocked = slots.filter((s) => s.status !== "blocked");
      const blocked = slots.filter((s) => s.status === "blocked");
      expect(nonBlocked).toHaveLength(1);
      expect(blocked).toHaveLength(1);
      expect(nonBlocked[0]!.status).toBe("valid");
      expect(tileOf(nonBlocked[0]!.destination)).toEqual({
        tileX: 22,
        tileY: 19,
      });

      // Applying the line order moves the assigned unit and preserves the blocked unit's order
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [u1.id, u2.id],
          destination: start,
          lineEnd: end,
        }).ok,
      ).toBe(true);
      step(state);

      const assignedUnit = nonBlocked[0]!.unitId === u1.id ? u1 : u2;
      const blockedUnit = blocked[0]!.unitId === u1.id ? u1 : u2;
      // The assigned unit's Hold Position was replaced by the move order (which
      // then ended as idle because the isolated tile is walled off by rock),
      // while the blocked unit preserved its existing Hold Position order.
      expect(assignedUnit.order.type).toBe("idle");
      expect(blockedUnit.order.type).toBe("hold-position");

      // Same uniqueness guarantee for naval units on an isolated lake tile
      const navalState = cleanOpenMap();
      for (let ty = 10; ty <= 28; ty++) {
        for (let tx = 10; tx <= 34; tx++) {
          navalState.map.terrain[ty * navalState.map.width + tx] = TERRAIN_ROCK;
        }
      }
      navalState.map.terrain[19 * navalState.map.width + 22] = TERRAIN_LAKE;
      navalState.map.terrain[10 * navalState.map.width + 10] = TERRAIN_LAKE;
      navalState.map.terrain[10 * navalState.map.width + 11] = TERRAIN_LAKE;

      const b1 = spawnEntity(navalState, "gunboat", owner, {
        x: 10 * TILE + 500,
        y: 10 * TILE + 500,
      });
      const b2 = spawnEntity(navalState, "gunboat", owner, {
        x: 11 * TILE + 500,
        y: 10 * TILE + 500,
      });
      const navalSlots = computeLineDeploymentSlots(
        navalState,
        [b1, b2],
        start,
        end,
      );
      expect(navalSlots.filter((s) => s.status !== "blocked")).toHaveLength(1);
      expect(navalSlots.filter((s) => s.status === "blocked")).toHaveLength(1);
    }
  });

  it("supports move, attack-move, shift-queued lineEnd commands and rejects out-of-bounds lineEnd", () => {
    const state = cleanOpenMap();
    const u1 = spawnEntity(state, "soldier", 0, {
      x: 15 * TILE + 500,
      y: 22 * TILE + 500,
    });
    const u2 = spawnEntity(state, "soldier", 0, {
      x: 19 * TILE + 500,
      y: 22 * TILE + 500,
    });

    // Out-of-bounds lineEnd must be rejected by validateCommand
    const invalid = validateCommand(state, {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [u1.id, u2.id],
      destination: { x: 16 * TILE, y: 16 * TILE },
      lineEnd: { x: -500, y: 16 * TILE },
    });
    expect(invalid.ok).toBe(false);

    // Valid move line order
    const okMove = submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [u1.id, u2.id],
      destination: { x: 14 * TILE + 500, y: 16 * TILE + 500 },
      lineEnd: { x: 22 * TILE + 500, y: 16 * TILE + 500 },
    });
    expect(okMove.ok).toBe(true);
    step(state);
    expect(u1.order.type).toBe("move");
    expect(u2.order.type).toBe("move");
    if (u1.order.type === "move" && u2.order.type === "move") {
      expect(u1.order.destination.x).toBeLessThan(u2.order.destination.x);
    }

    // Shift-queued attack-move line order
    const okQueued = submitCommand(state, {
      type: "attack-move",
      playerId: 0,
      tick: state.tick,
      entityIds: [u1.id, u2.id],
      destination: { x: 14 * TILE + 500, y: 12 * TILE + 500 },
      lineEnd: { x: 22 * TILE + 500, y: 12 * TILE + 500 },
      queued: true,
    });
    expect(okQueued.ok).toBe(true);
    step(state);
    expect(u1.waypoints).toHaveLength(1);
    expect(u2.waypoints).toHaveLength(1);
    expect(u1.waypoints?.[0]?.type).toBe("attack-move");
    expect(u2.waypoints?.[0]?.type).toBe("attack-move");
  });

  it("is strictly deterministic and preserves state across serialize/restore", () => {
    const run = () => {
      const state = cleanOpenMap(99);
      const ids = [0, 1, 2, 3].map(
        (i) =>
          spawnEntity(state, "soldier", 0, {
            x: (14 + i * 2) * TILE + 500,
            y: 22 * TILE + 500,
          }).id,
      );
      submitCommand(state, {
        type: "attack-move",
        playerId: 0,
        tick: state.tick,
        entityIds: ids,
        destination: { x: 13 * TILE + 500, y: 15 * TILE + 500 },
        lineEnd: { x: 23 * TILE + 500, y: 15 * TILE + 500 },
      });
      for (let t = 0; t < 20; t++) step(state);
      const saved = serialize(state);
      const restored = restore(saved);
      for (let t = 0; t < 20; t++) {
        step(state);
        step(restored);
      }
      expect(hashState(restored)).toBe(hashState(state));
      return hashState(state);
    };

    expect(run()).toBe(run());
  });
});

describe("Line Deployment input state machine", () => {
  it("supports two-click Deploy Line (L) and right-drag with live preview", () => {
    const state = cleanOpenMap();
    const u1 = spawnEntity(state, "soldier", 0, {
      x: 15 * TILE + 500,
      y: 20 * TILE + 500,
    });
    const u2 = spawnEntity(state, "soldier", 0, {
      x: 18 * TILE + 500,
      y: 20 * TILE + 500,
    });
    view.state = state;
    view.started = true;
    view.paused = false;
    view.selected = [u1.id, u2.id];
    view.attackMode = false;
    cancelLineDeploy();

    // Two-click UI/L flow
    toggleLineDeploy();
    expect(lineDeployPhase()).toBe("armed");
    expect(activeLinePreview()).toBeNull();

    handleLineDeployClick(
      0,
      false,
      { x: 14 * TILE + 500, y: 14 * TILE + 500 },
      false,
    );
    expect(lineDeployPhase()).toBe("picking-end");
    updateLineDeployHover({ x: 20 * TILE + 500, y: 14 * TILE + 500 });
    const preview = activeLinePreview();
    expect(preview).not.toBeNull();
    expect(preview?.units).toHaveLength(2);

    handleLineDeployClick(
      0,
      false,
      { x: 20 * TILE + 500, y: 14 * TILE + 500 },
      false,
    );
    expect(lineDeployPhase()).toBe("idle");
    step(state);
    expect(u1.order.type).toBe("move");
    expect(u2.order.type).toBe("move");

    // Right-drag flow with attack-move
    beginRightDragLineDeploy(
      { x: 15 * TILE + 500, y: 12 * TILE + 500 },
      { x: 21 * TILE + 500, y: 12 * TILE + 500 },
      true,
      false,
    );
    expect(lineDeployPhase()).toBe("dragging");
    expect(activeLinePreview()?.attackMove).toBe(true);

    finishRightDragLineDeploy(
      { x: 21 * TILE + 500, y: 12 * TILE + 500 },
      false,
    );
    expect(lineDeployPhase()).toBe("idle");
    step(state);
    expect(u1.order.type).toBe("attack-move");
    expect(u2.order.type).toBe("attack-move");
  });
});
