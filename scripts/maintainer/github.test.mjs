import { test } from "node:test";
import assert from "node:assert/strict";
import { client, personalEnvironment } from "./github.mjs";

test("an inherited work token or host cannot override personal account selection", () => {
  const source = {
    PATH: "/tools",
    GH_TOKEN: "work-token",
    GITHUB_TOKEN: "work-token",
    GH_ENTERPRISE_TOKEN: "work-token",
    GITHUB_ENTERPRISE_TOKEN: "work-token",
    GH_HOST: "work.example",
  };
  assert.deepEqual(personalEnvironment(source), { PATH: "/tools" });
  assert.deepEqual(personalEnvironment(source, "personal-token"), {
    PATH: "/tools",
    GH_TOKEN: "personal-token",
  });
  assert.equal(source.GH_TOKEN, "work-token");
});

test("a lost read connection is retried, without rerunning successful verification", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    if (++calls === 1) throw new TypeError("fetch failed");
    return new Response(JSON.stringify({ head: "current" }));
  });
  assert.deepEqual(await client("test-token", 0)("/test"), { head: "current" });
  assert.equal(calls, 2);
});

test("a lost mutation response is never automatically repeated", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    throw new TypeError("fetch failed");
  });
  await assert.rejects(
    client("test-token", 0)("/test", "POST", { comment: "once" }),
  );
  assert.equal(calls, 1);
});
