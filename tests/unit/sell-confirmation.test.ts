import { describe, expect, it } from "vitest";
import type { SellSummary } from "../../packages/simulation/src";
import {
  SELL_CONFIRM_TICKS,
  SellConfirmation,
  sellNeedsConfirmation,
} from "../../apps/web/src/ui/sell-confirmation";

const sale = (
  ids: number[],
  refund = 45 * ids.length,
  cargoLost = 0,
): SellSummary => ({ ids, refund, cargoLost });

describe("which sales need a confirm (#776)", () => {
  it("keeps a single sale without cargo one click", () => {
    expect(sellNeedsConfirmation(sale([4]))).toBe(false);
  });

  it("asks for more than one entity", () => {
    expect(sellNeedsConfirmation(sale([4, 5]))).toBe(true);
  });

  it("asks when Harvester cargo would be lost, even for one entity", () => {
    expect(sellNeedsConfirmation(sale([2], 110, 30))).toBe(true);
  });

  it("asks nothing when nothing is sellable", () => {
    expect(sellNeedsConfirmation(sale([], 0))).toBe(false);
  });
});

describe("arming and confirming a sale (#776)", () => {
  it("sells a single cheap sale on the first click", () => {
    const confirm = new SellConfirmation();
    expect(confirm.click(sale([4]), 100, [4])).toBe("sell");
    expect(confirm.isArmed).toBe(false);
  });

  it("arms on the first click and sells on the second", () => {
    const confirm = new SellConfirmation();
    expect(confirm.click(sale([4, 5]), 100, [4, 5])).toBe("arm");
    expect(confirm.isArmed).toBe(true);
    expect(confirm.click(sale([4, 5]), 110, [4, 5])).toBe("sell");
    expect(confirm.isArmed).toBe(false);
  });

  it("treats the same entities in another order as the same sale", () => {
    const confirm = new SellConfirmation();
    confirm.click(sale([5, 4]), 100, [5, 4]);
    expect(confirm.click(sale([4, 5]), 101, [4, 5])).toBe("sell");
  });

  it("never confirms with the second click of a double-click", () => {
    const confirm = new SellConfirmation();
    expect(confirm.click(sale([4, 5]), 100, [4, 5])).toBe("arm");
    expect(confirm.click(sale([4, 5]), 100, [4, 5], true)).toBe("ignore");
    expect(confirm.isArmed).toBe(true);
  });

  it("re-arms instead of selling when the selection grew", () => {
    const confirm = new SellConfirmation();
    confirm.click(sale([4, 5]), 100, [4, 5]);
    // A box select added a third Sentinel before the second click.
    expect(confirm.click(sale([4, 5, 6]), 105, [4, 5, 6])).toBe("arm");
    expect(confirm.click(sale([4, 5, 6]), 106, [4, 5, 6])).toBe("sell");
  });

  it("re-arms when a unit died, but sells the same units at a lower refund", () => {
    const died = new SellConfirmation();
    died.click(sale([4, 5]), 100, [4, 5]);
    // One left is a cheap sale, but it is not the sale that was shown.
    expect(died.click(sale([4]), 105, [4, 5])).toBe("arm");
    expect(died.click(sale([4]), 106, [4, 5])).toBe("sell");
    const damaged = new SellConfirmation();
    damaged.click(sale([4, 5], 90), 100, [4, 5]);
    expect(damaged.click(sale([4, 5], 70), 105, [4, 5])).toBe("sell");
  });

  it("re-arms when the lost cargo changed", () => {
    const confirm = new SellConfirmation();
    confirm.click(sale([2], 110, 10), 100, [2]);
    expect(confirm.click(sale([2], 110, 25), 105, [2])).toBe("arm");
  });

  it("asks again once the confirm window has run out", () => {
    const confirm = new SellConfirmation();
    confirm.click(sale([4, 5]), 100, [4, 5]);
    expect(
      confirm.click(sale([4, 5]), 100 + SELL_CONFIRM_TICKS + 1, [4, 5]),
    ).toBe("arm");
  });
});

describe("dropping an arming the player moved away from (#776)", () => {
  const armed = () => {
    const confirm = new SellConfirmation();
    confirm.click(sale([4, 5]), 100, [4, 5]);
    return confirm;
  };

  it("keeps it while the same selection waits in a running match", () => {
    const confirm = armed();
    expect(confirm.expire(100 + SELL_CONFIRM_TICKS, [5, 4], true)).toBe(false);
    expect(confirm.isArmed).toBe(true);
  });

  it("drops it when the selection changes", () => {
    const confirm = armed();
    expect(confirm.expire(101, [6], true)).toBe(true);
    expect(confirm.isArmed).toBe(false);
  });

  it("drops it when the match is paused or over", () => {
    const confirm = armed();
    expect(confirm.expire(101, [4, 5], false)).toBe(true);
    expect(confirm.isArmed).toBe(false);
  });

  it("drops it after the confirm window", () => {
    const confirm = armed();
    expect(confirm.expire(100 + SELL_CONFIRM_TICKS + 1, [4, 5], true)).toBe(
      true,
    );
  });

  it("drops it when a new match restarted the clock", () => {
    const confirm = armed();
    expect(confirm.expire(5, [4, 5], true)).toBe(true);
  });
});

describe("an altered armed sale never inherits the first click (#796 review)", () => {
  it.each([
    ["two units to one", sale([4, 5]), [4, 5], sale([4]), [4, 5]],
    ["two units to one, pruned", sale([4, 5]), [4, 5], sale([4]), [4]],
    ["cargo to no cargo", sale([2], 110, 30), [2], sale([2], 110, 0), [2]],
  ])("asks again: %s", (_name, before, selBefore, after, selAfter) => {
    for (const repeat of [false, true]) {
      const confirm = new SellConfirmation();
      expect(confirm.click(before, 100, selBefore)).toBe("arm");
      // The panel refreshes between the two clicks, as in the game.
      confirm.expire(101, selAfter, true);
      expect(confirm.click(after, 102, selAfter, repeat)).toBe(
        repeat ? "ignore" : "arm",
      );
      if (repeat) expect(confirm.click(after, 103, selAfter)).toBe("arm");
      expect(confirm.confirms(after, 104, selAfter)).toBe(true);
      expect(confirm.click(after, 104, selAfter)).toBe("sell");
    }
  });

  it("does not present a changed sale as ready to confirm", () => {
    const confirm = new SellConfirmation();
    confirm.click(sale([4, 5]), 100, [4, 5]);
    expect(confirm.confirms(sale([4, 5]), 101, [4, 5])).toBe(true);
    expect(confirm.confirms(sale([4]), 101, [4])).toBe(false);
  });

  it("never sells on a repeated click, even after the arming was dropped", () => {
    const confirm = new SellConfirmation();
    confirm.click(sale([4, 5]), 100, [4, 5]);
    confirm.disarm();
    expect(confirm.click(sale([4]), 101, [4], true)).toBe("ignore");
  });

  it("keeps the unarmed single sale one click", () => {
    expect(new SellConfirmation().click(sale([4]), 100, [4])).toBe("sell");
  });

  it("drops the arming for a selection that is not part of it", () => {
    const confirm = new SellConfirmation();
    confirm.click(sale([4, 5]), 100, [4, 5]);
    expect(confirm.expire(101, [4, 6], true)).toBe(true);
    confirm.click(sale([4, 5]), 100, [4, 5]);
    expect(confirm.expire(101, [], true)).toBe(true);
  });
});

describe("the same sale under fire (#796 review by noaSalton)", () => {
  const armed = (refund = 135, cargoLost = 0) => {
    const confirm = new SellConfirmation();
    expect(
      confirm.click(sale([3, 4, 5], refund, cargoLost), 100, [3, 4, 5]),
    ).toBe("arm");
    return confirm;
  };

  it("stays ready through steady damage and sells", () => {
    const confirm = armed();
    for (let i = 1; i <= 10; i++) {
      expect(confirm.expire(100 + i, [3, 4, 5], true)).toBe(false);
      expect(
        confirm.confirms(sale([3, 4, 5], 135 - i), 100 + i, [3, 4, 5]),
      ).toBe(true);
    }
    expect(confirm.click(sale([3, 4, 5], 124), 111, [3, 4, 5])).toBe("sell");
  });

  it("stays ready when healing stays at or below the refund first shown", () => {
    const confirm = armed();
    expect(confirm.confirms(sale([3, 4, 5], 120), 101, [3, 4, 5])).toBe(true);
    expect(confirm.confirms(sale([3, 4, 5], 135), 102, [3, 4, 5])).toBe(true);
  });

  it("asks again when the refund rose above the one first shown", () => {
    expect(armed().click(sale([3, 4, 5], 136), 101, [3, 4, 5])).toBe("arm");
  });

  it("still asks again for other units, selection or cargo at a lower refund", () => {
    expect(armed().click(sale([3, 4], 90), 101, [3, 4, 5])).toBe("arm");
    expect(armed().click(sale([3, 4, 6], 90), 101, [3, 4, 5])).toBe("arm");
    expect(armed().click(sale([3, 4, 5], 90), 101, [3, 4, 5, 6])).toBe("arm");
    expect(armed(135, 30).click(sale([3, 4, 5], 90, 20), 101, [3, 4, 5])).toBe(
      "arm",
    );
    expect(armed(135, 30).click(sale([3, 4, 5], 90, 40), 101, [3, 4, 5])).toBe(
      "arm",
    );
  });

  it("asks again when another selected unit became sellable, even for less", () => {
    const confirm = new SellConfirmation();
    confirm.click(sale([3, 4], 90), 100, [3, 4, 5]);
    expect(confirm.click(sale([3, 4, 5], 80), 101, [3, 4, 5])).toBe("arm");
  });

  it("still never sells on a repeated click or after the window", () => {
    expect(armed().click(sale([3, 4, 5], 90), 101, [3, 4, 5], true)).toBe(
      "ignore",
    );
    expect(
      armed().click(sale([3, 4, 5], 90), 101 + SELL_CONFIRM_TICKS, [3, 4, 5]),
    ).toBe("arm");
  });
});
