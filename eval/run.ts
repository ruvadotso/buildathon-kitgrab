import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import assert from "node:assert/strict";
const rows = [];
for (const name of ["field", "press", "orbit"]) {
  const dir = "out/" + name;
  execFileSync(
    process.execPath,
    ["bin/kitgrab.js", "demo:" + name, "-o", dir],
    { stdio: "inherit" },
  );
  const { summary, totalMs } = JSON.parse(
    readFileSync(dir + "/run.json", "utf8"),
  );
  assert.equal(summary.errors, 0);
  const tokens = parse(
    readFileSync(dir + "/DESIGN.md", "utf8").split("---")[1],
  );
  rows.push({
    name,
    totalMs,
    ...summary,
    primary: tokens.colors.primary,
    surface: tokens.colors.surface,
  });
}
console.table(rows);
assert.equal(new Set(rows.map((r) => r.primary)).size, 3);
