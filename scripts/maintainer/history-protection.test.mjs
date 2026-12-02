import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ensureHistoryProtection,
  historyRules,
} from "./history-protection.mjs";
test("history writer restriction does not give even the publisher a deletion or force-push bypass", () => {
  const [writer, immutable] = historyRules();
  assert.deepEqual(
    writer.bypass_actors.map((x) => [x.actor_id, x.actor_type, x.bypass_mode]),
    [[229341262, "User", "always"]],
  );
  assert.deepEqual(immutable.bypass_actors, []);
  assert.deepEqual(
    immutable.rules.map((x) => x.type),
    ["deletion", "non_fast_forward"],
  );
  assert.deepEqual(writer.conditions.ref_name.include, [
    "refs/heads/game-history",
  ]);
});
test("missing protections fail closed; authorized reconciliation is idempotent and handles server key order", async () => {
  const rules = [],
    mutations = [];
  async function api(path, method = "GET", body) {
    if (path.includes("rulesets?"))
      return rules.map((x) => ({ id: x.id, name: x.name }));
    if (method === "POST") {
      mutations.push(body.name);
      const rule = { ...body, id: rules.length + 1 };
      rule.conditions = {
        ref_name: { exclude: [], include: ["refs/heads/game-history"] },
      };
      rules.push(rule);
      return rule;
    }
    return rules.find((x) => path.endsWith("/" + x.id));
  }
  await assert.rejects(
    ensureHistoryProtection(api, "/repository"),
    /needs reconciliation/,
  );
  await ensureHistoryProtection(api, "/repository", true);
  await ensureHistoryProtection(api, "/repository", true);
  assert.equal(mutations.length, 2);
  rules[0].enforcement = "disabled";
  await assert.rejects(
    ensureHistoryProtection(api, "/repository"),
    /needs reconciliation/,
  );
});
