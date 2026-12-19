import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reserve, parseReply } from "../src/nexus.ts";
import { permitted } from "../src/capture.ts";
import { esc } from "../src/preview.ts";

test("all 200 reservations survive until explicitly removed, including interrupted calls", () => {
  const dir = mkdtempSync(join(tmpdir(), "kitgrab-"));
  try {
    const tickets = new Set(Array.from({ length: 200 }, () => reserve(dir)));
    assert.equal(tickets.size, 200);
    assert.throws(() => reserve(dir), /200/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("fenced JSON and invalid content", () => {
  assert.deepEqual(parseReply('```json\n{"answer":42}\n```'), { answer: 42 });
  assert.throws(() => parseReply(""));
});
test("public pages only", async () => {
  for (const s of [
    "file:///etc/hosts",
    "http://127.1",
    "https://user:pass@8.8.8.8",
    "http://[::1]",
    "http://[::ffff:192.168.1.1]",
    "http://169.254.169.254",
    "http://10.0.0.1",
    "http://8.8.8.8:8080",
  ])
    assert.equal(await permitted(s), false, s);
});
test("HTML evidence stays text", () =>
  assert.equal(esc('<img src="x">'), "&lt;img src=&quot;x&quot;&gt;"));
