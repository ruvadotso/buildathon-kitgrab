import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile, rm, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import type { Metric } from "../src/types.ts";

test("stream fragments, invalid reply retry, quota stop and metadata-only ledger", async (t) => {
  const tmp = await mkdtemp("out-test-");
  t.after(() => rm(tmp, { recursive: true, force: true }));
  await cp("src/nexus.ts", join(tmp, "src/nexus.ts"));
  const { ask, ledger } = await import(
    pathToFileURL(join(tmp, "src/nexus.ts")).href
  );
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.FIREWORKS_NEXUS_BUILDATHON_KEY = "local-transport-only";
  delete process.env.KITGRAB_CONFIRMED_NEXUS_PASS;
  let n = 0;
  const metrics: Metric[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      assert.equal(body.model, "auto");
      assert.equal(body.max_tokens, 8000);
      n++;
      if (n >= 3)
        return new Response("never display this message", { status: 429 });
      const reply = n === 1 ? "" : JSON.stringify({ value: 1 });
      const data =
        "data: " +
        JSON.stringify({
          model: "test-backend",
          choices: [{ delta: { content: reply } }],
          usage: { prompt_tokens: 21, completion_tokens: 8 },
        }) +
        "\n\ndata: [DONE]\n\n";
      const bytes = new TextEncoder().encode(data);
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(bytes.slice(0, 11));
            controller.enqueue(bytes.slice(11));
            controller.close();
          },
        }),
      );
    },
  );
  const run = () =>
    ask("test", "test-input-private", z.object({ value: z.number() }), metrics);
  await assert.rejects(run, /verified Nexus Pass/);
  assert.equal(n, 0);
  process.env.KITGRAB_CONFIRMED_NEXUS_PASS = "yes";
  assert.deepEqual(await run(), { value: 1 });
  assert.equal(n, 2);
  await assert.rejects(run, /HTTP 429/);
  assert.equal(n, 3);
  assert.equal(metrics[0].status, "invalid output");
  assert.equal(metrics[1].backend, "test-backend");
  assert.equal(metrics[1].input, 21);
  assert.equal(metrics[1].output, 8);
  assert.ok(metrics[1].firstMs !== null);
  assert.equal((await readdir(ledger)).length, 3);
  for (const f of await readdir(ledger))
    assert.doesNotMatch(
      await readFile(join(ledger, f), "utf8"),
      /test-input-private|local-transport-only|never display/,
    );
});
