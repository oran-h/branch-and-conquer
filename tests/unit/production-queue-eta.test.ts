import { describe, expect, it } from "vitest";
import type { Production } from "../../packages/shared/src/index";
import { TICKS_PER_SECOND } from "../../packages/shared/src/index";
import { DEFINITIONS } from "../../packages/content/src/index";
import { productionQueueStatuses } from "../../apps/web/src/ui/production-queue-eta";

const queue = (...times: number[]): Production[] =>
  times.map((remaining, id) => ({
    id: id + 1,
    kind: id === 1 ? "tank" : "soldier",
    remaining,
    total: id === 1 ? 20 * TICKS_PER_SECOND : 10 * TICKS_PER_SECOND,
    price: DEFINITIONS[id === 1 ? "tank" : "soldier"].cost,
  }));

describe("production queue estimates", () => {
  it("uses retained remaining work for a started item reordered behind another", () => {
    const items = queue(80, 400);
    items[1]!.started = true;
    items[1]!.remaining = 100;
    expect(productionQueueStatuses(items)).toEqual(["4s", "9s"]);
  });
  it("shows cumulative estimates for different unit durations", () => {
    expect(
      productionQueueStatuses(
        queue(
          8 * TICKS_PER_SECOND,
          20 * TICKS_PER_SECOND,
          10 * TICKS_PER_SECOND,
        ),
      ),
    ).toEqual(["8s", "28s", "38s"]);
  });

  it("rounds up incomplete seconds without underestimating", () => {
    const items = queue(1, TICKS_PER_SECOND + 1);
    items[1]!.total = TICKS_PER_SECOND + 1;
    expect(productionQueueStatuses(items)).toEqual(["1s", "2s"]);
  });

  it("recomputes after progress, pause, cancellation, reordering and restart", () => {
    const items = queue(80, 400, 200);
    const before = productionQueueStatuses(items);
    // A pause leaves the snapshot unchanged.
    expect(productionQueueStatuses(items)).toEqual(before);
    expect(
      productionQueueStatuses([
        { ...items[0]!, remaining: 60 },
        ...items.slice(1),
      ]),
    ).toEqual([
      `${Math.ceil(60 / TICKS_PER_SECOND)}s`,
      `${Math.ceil(460 / TICKS_PER_SECOND)}s`,
      `${Math.ceil(660 / TICKS_PER_SECOND)}s`,
    ]);
    expect(productionQueueStatuses([items[0]!, items[2]!])).toEqual([
      `${Math.ceil(80 / TICKS_PER_SECOND)}s`,
      `${Math.ceil(280 / TICKS_PER_SECOND)}s`,
    ]);
    expect(productionQueueStatuses([items[1]!, items[0]!])).toEqual([
      `${Math.ceil(400 / TICKS_PER_SECOND)}s`,
      `${Math.ceil(600 / TICKS_PER_SECOND)}s`,
    ]);
    expect(productionQueueStatuses([])).toEqual([]);
    expect(productionQueueStatuses(queue(100))).toEqual([
      `${Math.ceil(100 / TICKS_PER_SECOND)}s`,
    ]);
  });

  it("uses full training time for waiting units", () => {
    const items = queue(80, 40, 100);
    expect(productionQueueStatuses(items)).toEqual([
      `${Math.ceil(80 / TICKS_PER_SECOND)}s`,
      `${Math.ceil((80 + 20 * TICKS_PER_SECOND) / TICKS_PER_SECOND)}s`,
      `${Math.ceil((80 + 30 * TICKS_PER_SECOND) / TICKS_PER_SECOND)}s`,
    ]);
  });

  it("does not promise completion with a blocked exit", () => {
    expect(productionQueueStatuses(queue(0, 400, 200))).toEqual([
      "Exit blocked",
      "Waiting for exit",
      "Waiting for exit",
    ]);
    expect(productionQueueStatuses(queue(1, 400))).toEqual([
      "1s",
      `${Math.ceil((1 + 20 * TICKS_PER_SECOND) / TICKS_PER_SECOND)}s`,
    ]);
  });

  it("counts the full build time of every ship waiting at a Port", () => {
    const ship = (id: number, remaining: number): Production => ({
      id,
      kind: "gunboat",
      remaining,
      total: DEFINITIONS.gunboat.buildTicks,
      price: DEFINITIONS.gunboat.cost,
    });
    const full = DEFINITIONS.gunboat.buildTicks;
    expect(
      productionQueueStatuses([ship(1, full), ship(2, full), ship(3, full)]),
    ).toEqual(
      [1, 2, 3].map((n) => `${Math.ceil((n * full) / TICKS_PER_SECOND)}s`),
    );
    // A ship that is finished but has no free water tile holds the others.
    expect(productionQueueStatuses([ship(1, 0), ship(2, full)])).toEqual([
      "Exit blocked",
      "Waiting for exit",
    ]);
  });
});
