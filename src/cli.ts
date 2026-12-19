import { parseArgs } from "node:util";
import { save } from "./storage.ts";
import { join } from "node:path";
import { lint } from "@google/design.md/linter";
import { capture } from "./capture.ts";
import { compose, restore } from "./compose.ts";
import { design } from "./design.ts";
import { preview } from "./preview.ts";
import { confirmPass } from "./nexus.ts";
import type { Metric } from "./types.ts";

export async function main(args: string[]) {
  const { values: v, positionals: p } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      out: { type: "string", short: "o" },
      live: { type: "boolean" },
      replay: { type: "string" },
      help: { type: "boolean", short: "h" },
      brand: { type: "string" },
      boxes: { type: "string" },
    },
  });
  const checking = p[0] === "onbrand-check";
  if (checking) p.shift();
  if (v.help || p.length !== 1) {
    console.log(
      "kitgrab <public-url | saved | demo:field | demo:orbit | demo:press> [-o out/kit] [--live | --replay recording.json]\nkitgrab onbrand-check <image> --brand DESIGN.md [--boxes regions.json] [-o out/check] [--live]",
    );
    if (!v.help) process.exitCode = 1;
    return;
  }
  if (v.live && v.replay) throw Error("Choose either live or replay mode.");
  if (v.live) confirmPass();
  if (checking) {
    if (!v.brand || v.replay)
      throw Error(
        "Provide --brand DESIGN.md. Replay applies to extraction only.",
      );
    const { check } = await import("./check.ts");
    return check(p[0], v.brand, v.out || "out/check", !!v.live, v.boxes);
  }
  if (v.boxes) throw Error("--boxes applies to onbrand-check only.");
  if (v.brand) throw Error("--brand applies to onbrand-check only.");
  const start = performance.now();
  const metrics: Metric[] = [];
  const saved = p[0] === "saved";
  if (saved && !v.replay)
    throw Error("Use saved with --replay recording.json.");
  console.log(
    saved
      ? "01   Loading saved capture …"
      : "01   Capturing one page at 1440 × 900 …",
  );
  const { candidates, shot } = saved
    ? await restore(v.replay!)
    : await capture(p[0]);
  console.log(
    "02  ",
    candidates.colors.length,
    "colors ·",
    v.live ? "Nexus Auto" : v.replay ? "replaying saved output" : "local only",
  );
  const { kit, mode, record } = await compose(
    candidates,
    shot,
    metrics,
    !!v.live,
    v.replay,
  );
  const md = design(kit);
  const { summary } = lint(md);
  if (summary.errors)
    throw Error(
      "DESIGN.md failed validation with " + summary.errors + " error(s).",
    );
  const dir = v.out || "out/kit";
  const totalMs = Math.round(performance.now() - start);
  await save(dir, {
    "DESIGN.md": md,
    "preview.html": preview(kit, shot, mode, metrics, md),
    "source.jpg": shot,
    "run.json": JSON.stringify({ mode, totalMs, metrics, summary }, null, 2),
    ...(record ? { "recording.json": JSON.stringify(record, null, 2) } : {}),
  });
  console.log(
    "03  ",
    mode,
    "· lint passed ·",
    summary.warnings,
    "warnings ·",
    totalMs,
    "ms",
  );
  console.log("    ", join(dir, "DESIGN.md"), " · ", join(dir, "preview.html"));
}
