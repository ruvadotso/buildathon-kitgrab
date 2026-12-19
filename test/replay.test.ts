import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli.ts";
import { restore } from "../src/compose.ts";

test("saved replay reproduces a kit offline and rejects a modified image", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "kitgrab-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const copy = join(dir, "copy");
  const path = join(dir, "recording.json");
  await main([
    "demo:field",
    "--replay",
    "fixtures/field.simulated.json",
    "-o",
    dir,
  ]);
  await main(["saved", "--replay", path, "-o", copy]);
  const run = JSON.parse(await readFile(join(copy, "run.json"), "utf8"));
  assert.equal(run.mode, "Replay · simulation");
  assert.deepEqual(run.metrics, []);
  assert.deepEqual(
    await readFile(join(dir, "DESIGN.md")),
    await readFile(join(copy, "DESIGN.md")),
  );
  const record = JSON.parse(await readFile(path, "utf8"));
  record.jpeg = "YWJj";
  await writeFile(path, JSON.stringify(record));
  await assert.rejects(restore(path), /mismatched screenshot/);
});
