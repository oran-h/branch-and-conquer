import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  DRONE_HEALTH,
  RECON_HEALTH,
  tileCenter,
} from "@bac/content";
import type { EntityKind, PlayerId } from "@bac/shared";
import { createGame, spawnEntity, step } from "@bac/simulation";

const DOG = DEFINITIONS["attack-dog"];

/** A visible enemy flight passing 200 world units from a ready defender. */
function encounter(
  owner: PlayerId,
  type: "strike" | "recon",
  kind: EntityKind,
) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored[owner].fill(1);
  const defender = spawnEntity(state, kind, owner, tileCenter(36, 24));
  defender.construction = 0;
  const enemy = (1 - owner) as PlayerId;
  const headquarters = state.entities.find((e) => e.owner === enemy)!;
  const common = {
    id: state.nextId++,
    owner: enemy,
    headquartersId: headquarters.id,
    x: defender.x + 200,
    y: defender.y,
    launchTick: state.tick,
  };
  const health = type === "strike" ? DRONE_HEALTH : RECON_HEALTH;
  if (type === "strike")
    state.drones.push({ ...common, tileX: 44, tileY: 24, health });
  else
    state.recons.push({
      ...common,
      route: [{ tileX: 44, tileY: 24 }],
      leg: 0,
      endTick: state.tick + 300,
      health,
    });
  const flight = () => (type === "strike" ? state.drones[0] : state.recons[0]);
  return { state, defender, enemy, flight, health };
}

for (const owner of [0, 1] as const) {
  describe.each(["strike", "recon"] as const)(
    `owner ${owner}, %s drone (#696)`,
    (type) => {
      it("leaves the dog's bite ready for infantry after the drone passes", () => {
        const {
          state,
          defender: dog,
          enemy,
          flight,
          health,
        } = encounter(owner, type, "attack-dog");
        step(state);
        expect(flight()?.health).toBe(health);
        expect(dog.weapon!.nextAttack).toBe(0);
        expect(state.events.some((e) => e.type === "intercept")).toBe(false);

        const target = spawnEntity(state, "soldier", enemy, {
          x: dog.x + 200,
          y: dog.y,
        });
        // The infantry can be bitten immediately, not after a wasted reload.
        const tick = state.tick;
        step(state);
        expect(target.health).toBe(target.maxHealth - DOG.weapon!.damage);
        expect(target.pinnedUntil).toBe(tick + DOG.pin!.ticks);
        expect(dog.weapon!.nextAttack).toBe(tick + DOG.weapon!.cooldown);
      });

      it.each(["soldier", "medic", "iron-dome"] as const)(
        "preserves interception by %s",
        (kind) => {
          const { state, defender, flight, health } = encounter(
            owner,
            type,
            kind,
          );
          step(state);
          expect(flight()?.health ?? 0).toBeLessThan(health);
          expect(defender.weapon!.nextAttack).toBeGreaterThan(0);
          expect(
            state.events.some(
              (e) => e.type === "intercept" && e.entityId === defender.id,
            ),
          ).toBe(true);
        },
      );

      it("does not enable ordinary cannon interception", () => {
        const { state, defender, flight, health } = encounter(
          owner,
          type,
          "tank",
        );
        step(state);
        expect(flight()?.health).toBe(health);
        expect(defender.weapon!.nextAttack).toBe(0);
      });
    },
  );
}

it.each(["strike", "recon"] as const)(
  "keeps the Attack Jeep ready while a %s drone passes",
  (type) => {
    const { state, defender, enemy, flight, health } = encounter(
      0,
      type,
      "attack-jeep",
    );
    step(state);
    expect(flight()?.health).toBe(health);
    expect(defender.weapon).toEqual({ nextAttack: 0 });
    expect(state.events.some((event) => event.type === "intercept")).toBe(
      false,
    );

    const infantry = spawnEntity(state, "soldier", enemy, {
      x: defender.x + 200,
      y: defender.y,
    });
    step(state);
    expect(infantry.health).toBeLessThan(infantry.maxHealth);
    expect(defender.weapon?.burstShotsFired).toBe(1);
  },
);
