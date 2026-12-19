import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const source = readFileSync(
  ".cloudflare/output/v1/workers/default/bundle/index.js",
  "utf8",
);
let calls = 0;
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    script: source,
    compatibilityDate: "2026-12-16",
    durableObjects: { TEST: { className: "Allowance", useSQLite: true } },
    bindings: { NEXUS_PASS: "local-only-mock" },
    outboundService: async (req) => {
      calls++;
      return Response.json({
        model: "mock-model",
        choices: [
          {
            message: {
              content: JSON.stringify({
                voice: "Use short verbs",
                guidance: "Keep it simple",
                verification: "Mock response",
              }),
            },
          },
        ],
      });
    },
  }),
);
const post = async () => {
  const r = await mf.dispatchFetch("https://localhost/api/grab", {
    method: "POST",
    headers: {
      origin: "https://localhost",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ url: "https://localhost/sites/field" }),
  });
  return (await r.json()).mode;
};
try {
  const results = await Promise.all([post(), post(), post()]);
  console.log(results, calls);
  assert.equal(calls, 1);
  assert.equal(results.filter((s) => s === "Live Nexus").length, 1);
} finally {
  await mf.dispose();
}
