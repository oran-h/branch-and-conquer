import { expect, test, vi } from "vitest";
import {
  CHECK_INTERVAL_MS,
  FIRST_CHECK_DELAY_MS,
  VersionWatch,
  fetchLiveRevision,
  parseRevision,
} from "../../apps/web/src/version/version-watch";

const CURRENT = "364e5dce38d067078f2f51c0b9745776de123657";
const NEWER = "a3c27af9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const NEWEST = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function fixture(live: () => Promise<string | null>, current = CURRENT) {
  let now = 1_000_000;
  const fetchRevision = vi.fn(live);
  /** What `pending` became at each change. */
  const announced: (string | null)[] = [];
  const watch: VersionWatch = new VersionWatch({
    current,
    fetchRevision,
    onChange: () => announced.push(watch.pending),
    now: () => now,
  });
  return {
    watch,
    fetchRevision,
    announced,
    elapse: (ms: number) => {
      now += ms;
    },
  };
}

test("live revisions are read only from a well-formed build-info payload", () => {
  expect(parseRevision({ version: "0.1.0", revision: CURRENT })).toBe(CURRENT);
  expect(parseRevision({ revision: CURRENT.toUpperCase() })).toBe(CURRENT);
  for (const bad of [
    null,
    "<!doctype html>",
    {},
    { revision: 42 },
    { revision: "local" },
    { revision: "abc" },
    { revision: "<script>" },
    { revision: "a".repeat(65) },
  ])
    expect(parseRevision(bad)).toBeNull();
});

test("checks wait a minute after load, then at most once per interval, and only while visible", async () => {
  const f = fixture(async () => CURRENT);
  await f.watch.poll(true);
  f.elapse(FIRST_CHECK_DELAY_MS - 1);
  await f.watch.poll(true);
  expect(f.fetchRevision).not.toHaveBeenCalled();

  f.elapse(1);
  await f.watch.poll(false); // A hidden tab never checks.
  expect(f.fetchRevision).not.toHaveBeenCalled();
  await f.watch.poll(true);
  expect(f.fetchRevision).toHaveBeenCalledTimes(1);

  f.elapse(CHECK_INTERVAL_MS - 1);
  await f.watch.poll(true);
  expect(f.fetchRevision).toHaveBeenCalledTimes(1);
  f.elapse(1);
  await f.watch.poll(true);
  expect(f.fetchRevision).toHaveBeenCalledTimes(2);
  expect(f.announced).toEqual([]); // Same revision: nothing to say.
});

test("a different live revision is announced once; dismissing hides it until a newer one", async () => {
  let live = NEWER;
  const f = fixture(async () => live);
  await f.watch.check();
  await f.watch.check();
  expect(f.announced).toEqual([NEWER]);
  expect(f.watch.pending).toBe(NEWER);

  f.watch.dismiss();
  expect(f.watch.pending).toBeNull();
  await f.watch.check();
  expect(f.announced).toEqual([NEWER]);

  live = NEWEST;
  await f.watch.check();
  expect(f.announced).toEqual([NEWER, NEWEST]);
  expect(f.watch.pending).toBe(NEWEST);
});

test("failed, invalid or overlapping checks stay silent", async () => {
  const failing = fixture(async () => {
    throw new Error("offline");
  });
  await failing.watch.check();
  expect(failing.announced).toEqual([]);

  const unknown = fixture(async () => null);
  await unknown.watch.check();
  expect(unknown.announced).toEqual([]);

  let resolve!: (revision: string) => void;
  const slow = fixture(() => new Promise((done) => (resolve = done)));
  const first = slow.watch.check();
  await slow.watch.check(); // Still waiting for the first answer.
  expect(slow.fetchRevision).toHaveBeenCalledTimes(1);
  resolve(NEWER);
  await first;
  expect(slow.announced).toEqual([NEWER]);
});

test("development builds without a real revision never check", async () => {
  const f = fixture(async () => NEWER, "local");
  expect(f.watch.enabled).toBe(false);
  f.elapse(FIRST_CHECK_DELAY_MS + CHECK_INTERVAL_MS);
  await f.watch.poll(true);
  await f.watch.check();
  expect(f.fetchRevision).not.toHaveBeenCalled();
});

test("fetchLiveRevision asks past the cache and turns every failure into null", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  try {
    fetch.mockResolvedValueOnce(Response.json({ revision: NEWER }));
    expect(await fetchLiveRevision("/build-info.json")).toBe(NEWER);
    expect(fetch).toHaveBeenLastCalledWith("/build-info.json", {
      cache: "no-store",
    });

    fetch.mockResolvedValueOnce(
      new Response("<!doctype html>", { status: 200 }),
    );
    expect(await fetchLiveRevision("/build-info.json")).toBeNull();
    fetch.mockResolvedValueOnce(new Response("", { status: 404 }));
    expect(await fetchLiveRevision("/build-info.json")).toBeNull();
    fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await fetchLiveRevision("/build-info.json")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("a dismissed revision stays dismissed even after another one was announced", async () => {
  let live = NEWER;
  const f = fixture(async () => live);
  await f.watch.check();
  f.watch.dismiss();
  live = NEWEST;
  await f.watch.check();
  expect(f.watch.pending).toBe(NEWEST);
  // The dismissed build comes back (for example the newest one was pulled).
  live = NEWER;
  await f.watch.check();
  expect(f.announced).toEqual([NEWER, NEWEST]);
  expect(f.watch.pending).toBe(NEWEST);
});

test("a rollback to this tab's own build withdraws the notice", async () => {
  let live = NEWER;
  const f = fixture(async () => live);
  await f.watch.check();
  expect(f.watch.pending).toBe(NEWER);

  live = CURRENT; // The site went back to the build this tab runs.
  await f.watch.check();
  expect(f.watch.pending).toBeNull();
  expect(f.announced).toEqual([NEWER, null]);
  await f.watch.check(); // No repeated change while nothing is pending.
  expect(f.announced).toEqual([NEWER, null]);

  live = NEWER; // The same newer build is deployed again.
  await f.watch.check();
  expect(f.watch.pending).toBe(NEWER);
});
