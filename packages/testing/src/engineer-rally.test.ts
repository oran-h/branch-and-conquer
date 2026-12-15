import { describe, expect, it } from "vitest";
import { step } from "@bac/simulation";
import {
  clearRally,
  destinationOf,
  match,
  near,
  produce,
  setRally,
} from "./category-rally-helpers";
import { OWNERS } from "./engineer-helpers";

// A newly trained Engineer goes to its side's Infantry rally point (#142),
// like the foot soldiers, through the real production queue.

describe("where a newly trained Engineer goes (#142)", () => {
  it.each(OWNERS)(
    "walks to the Infantry rally point, and to the default once it is cleared (owner %i)",
    (owner) => {
      const { state, hq, infantry, vehicles } = match(owner);
      setRally(state, owner, infantry, "infantry");
      setRally(state, owner, vehicles, "vehicles");
      step(state);
      const first = produce(state, owner, "engineer");
      expect(first.order.type).toBe("move");
      expect(near(destinationOf(first), infantry)).toBe(true);
      for (let i = 0; i < 400 && first.order.type !== "idle"; i++) step(state);
      expect(near(first, infantry)).toBe(true);
      clearRally(state, owner, "infantry");
      step(state);
      const second = produce(state, owner, "engineer");
      expect(near(destinationOf(second), hq.rally)).toBe(true);
    },
  );
});
