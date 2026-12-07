import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyVercelOutput } from "./vercel-output.mjs";

const vercelJson = {
  headers: [
    {
      source: "/assets/(.*)",
      headers: [
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
      ],
    },
  ],
};

const validRoutes = {
  version: 3,
  routes: [
    {
      src: "^/assets/(.*)$",
      headers: { "cache-control": "public, max-age=31536000, immutable" },
      continue: true,
    },
    { handle: "filesystem" },
  ],
};

const validFiles = ["index.html", "build-info.json", "assets/index-abc123.js"];

const verify = (overrides = {}) =>
  verifyVercelOutput({
    config: validRoutes,
    vercelJson,
    files: validFiles,
    ...overrides,
  });

test("a complete v3 output with the asset cache rule passes", () => {
  assert.deepEqual(verify(), []);
});

test("accepts the route shape Vercel build actually writes", () => {
  const config = {
    version: 3,
    routes: [
      {
        src: "^/assets(?:/(.*))$",
        headers: { "Cache-Control": "public, max-age=31536000, immutable" },
        continue: true,
      },
      { handle: "error" },
      { status: 404, src: "^(?!/api).*$", dest: "/404.html" },
    ],
  };
  assert.deepEqual(verify({ config }), []);
});

test("rejects a catch-all route that would attach the header to every page", () => {
  const config = {
    version: 3,
    routes: [
      {
        src: "^/(.*)$",
        headers: { "cache-control": "public, max-age=31536000, immutable" },
      },
    ],
  };
  assert.equal(verify({ config }).length, 1);
});

test("accepts header entries written as key/value arrays", () => {
  const config = {
    version: 3,
    headers: [
      {
        source: "/assets/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ],
  };
  assert.deepEqual(verify({ config }), []);
});

test("rejects a config that is not Build Output API v3", () => {
  const problems = verify({ config: { ...validRoutes, version: 2 } });
  assert.ok(problems.some((problem) => problem.includes('version": 3')));
});

test("rejects output that drops the immutable asset cache rule", () => {
  const config = { version: 3, routes: [{ handle: "filesystem" }] };
  const problems = verify({ config });
  assert.equal(problems.length, 1);
  assert.match(
    problems[0],
    /lacks Cache-Control: public, max-age=31536000, immutable/,
  );
});

test("rejects a cache rule that has the wrong value", () => {
  const config = {
    version: 3,
    routes: [
      { src: "^/assets/(.*)$", headers: { "cache-control": "no-cache" } },
    ],
  };
  assert.equal(verify({ config }).length, 1);
});

test("rejects a cache rule attached to a different path", () => {
  const config = {
    version: 3,
    routes: [
      {
        src: "^/images/(.*)$",
        headers: { "cache-control": "public, max-age=31536000, immutable" },
      },
    ],
  };
  assert.equal(verify({ config }).length, 1);
});

test("rejects a missing index.html", () => {
  const problems = verify({ files: ["assets/index-abc123.js"] });
  assert.deepEqual(problems, ["static output is missing index.html"]);
});

test("rejects output without a hashed assets directory", () => {
  const problems = verify({ files: ["index.html"] });
  assert.deepEqual(problems, ["static output has no assets/ directory"]);
});

test("rejects an underscore file that Vercel would serve as plain text", () => {
  const problems = verify({ files: [...validFiles, "_secrets.txt"] });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /publishes _secrets\.txt/);
});

test("accepts global catch-all security headers alongside prefix-scoped asset cache", () => {
  const withSecurity = {
    headers: [
      ...vercelJson.headers,
      {
        source: "/(.*)",
        headers: [{ key: "X-Content-Type-Options", value: "nosniff" }],
      },
    ],
  };
  const config = {
    version: 3,
    routes: [
      {
        src: "^/assets(?:/(.*))$",
        headers: { "Cache-Control": "public, max-age=31536000, immutable" },
        continue: true,
      },
      {
        src: "^(?:/(.*))$",
        headers: { "X-Content-Type-Options": "nosniff" },
        continue: true,
      },
    ],
  };
  assert.deepEqual(verify({ config, vercelJson: withSecurity }), []);
  assert.equal(
    verify({ config: validRoutes, vercelJson: withSecurity }).length,
    1,
  );
});
