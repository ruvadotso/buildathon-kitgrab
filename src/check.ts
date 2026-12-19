import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import sharp from "sharp";
import { measure, type Measurement } from "./measure.ts";
import { routes } from "./routes.ts";
import { ask } from "./nexus.ts";
import { policy, base, esc } from "./preview.ts";
import { save } from "./storage.ts";
import type { Metric } from "./types.ts";

const names = [
  "Font match",
  "CTA width",
  "Complete cards",
  "Logo visible",
  "Images intact",
];
const fraction = z.number().min(0).max(1);
const region = z
  .object({ x: fraction, y: fraction, width: fraction, height: fraction })
  .refine(
    (b) =>
      b.width > 0 &&
      b.height > 0 &&
      b.x + b.width <= 1.001 &&
      b.y + b.height <= 1.001,
  );
const judgment = z.object({
  pass: z.boolean().nullable(),
  confidence: fraction,
  evidence: z.string().min(1).max(360),
  fix: z.string().max(360),
});
const inspection = z.object({
  boxes: z.array(region).max(12),
  checks: z.array(judgment).length(5),
});
const brand = z.object({
  name: z.string().default("Brand"),
  colors: z.record(z.string(), z.string().regex(/^#[a-f0-9]{6}$/i)),
  typography: z
    .record(z.string(), z.object({ fontFamily: z.string().optional() }))
    .optional(),
});
export function readBrand(md: string) {
  const header = md.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  if (!header || header.length > 64000)
    throw Error("Use a kitgrab DESIGN.md with YAML front matter.");
  const value = brand.parse(parse(header, { maxAliasCount: 0 }));
  if (
    !Object.keys(value.colors).length ||
    Object.keys(value.colors).length > 64
  )
    throw Error("Provide 1 to 64 hex colors.");
  return value;
}
type Row = Measurement & { confidence?: number };
export async function check(
  file: string,
  brandPath: string,
  dir: string,
  live: boolean,
  boxFile?: string,
) {
  const b = readBrand(await readFile(brandPath, "utf8"));
  const src = sharp(await readFile(file), { limitInputPixels: 25000000 });
  if (!["png", "jpeg", "webp"].includes((await src.metadata()).format || ""))
    throw Error("Choose a PNG, JPEG or WebP file.");
  const image = await src
    .autoOrient()
    .resize({
      width: 1600,
      height: 1600,
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "white" })
    .png()
    .toBuffer();
  const data = "data:image/png;base64," + image.toString("base64");
  const supplied = boxFile
    ? z
        .array(region)
        .max(12)
        .parse(JSON.parse(await readFile(boxFile, "utf8")))
    : undefined;
  const metrics: Metric[] = [];
  const result = live
    ? await ask(
        "inspect",
        "Inspect the image against " +
          JSON.stringify(b) +
          '. Return JSON {"boxes":[{"x":0.1,"y":0.2,"width":0.4,"height":0.1}],"checks":[{"pass":true,"confidence":0.6,"evidence":"...","fix":"..."}]}. Give up to 12 tight text boxes normalized 0..1 from top left, including their background. Give exactly five checks in this order: ' +
          names.join(", ") +
          ". Fail for likely font mismatch, excessive button width, placeholder cards, absent or tiny logo, or broken images respectively. Use null if not applicable. Always include a fix string. Keep evidence and fix under 200 characters.",
        inspection,
        metrics,
        data,
        routes.inspect,
      )
    : undefined;
  const boxes = supplied ?? result?.boxes ?? [];
  const measured = await measure(image, Object.values(b.colors), boxes);
  const rows: Row[] = [
    ...measured,
    ...names.map((name, i) => {
      const r = result?.checks[i];
      return r
        ? {
            name,
            ...r,
            confidence: i === 0 ? Math.min(0.5, r.confidence) : r.confidence,
          }
        : { name, pass: null, evidence: "Vision review is off.", fix: "" };
    }),
  ];
  const failures = rows.filter((r) => r.pass === false);
  if (live && failures.length) {
    const fixes = await ask(
      "explain",
      'Return {"fixes":["one short action per failure, in order"]}. Keep each under 180 characters. Use these colors ' +
        JSON.stringify(b.colors) +
        " to fix " +
        JSON.stringify(failures),
      z.object({
        fixes: z.array(z.string().min(1).max(300)).length(failures.length),
      }),
      metrics,
      undefined,
      routes.explain,
    );
    failures.forEach((r, i) => (r.fix = fixes.fixes[i]));
  }
  const mode = live ? "Live Nexus + measurements" : "Local measurements";
  const summary =
    failures.length +
    " failed · " +
    rows.filter((r) => r.pass === true).length +
    " passed · " +
    rows.filter((r) => r.pass === null).length +
    " unscored";
  const status = (r: Row) =>
    r.pass === null ? "Unscored" : r.pass ? "Pass" : "Fail";
  const html = `<!doctype html><html lang="en">${policy}<title>Brand review · ${esc(b.name)}</title><style>${base}article{padding:12px 0;border-top:1px solid #0002}article b{font-size:18px}article p{font-size:14px}.Fail{color:#ae280d}.Pass{color:#006447}figure{margin:0;position:relative}figure i{position:absolute;outline:2px solid #ff5126;color:black;font:12px monospace}figure span{background:#fff}</style><header><b>kitgrab</b><small>onbrand-check · ${mode}</small><a href="report.json" download>↓ report.json</a></header><h1>${esc(b.name)}</h1><section class="pair"><div><h2>${summary}</h2><figure><img src="${data}" alt="Design under review">${boxes.map((r, i) => `<i style="left:${100 * r.x}%;top:${100 * r.y}%;width:${100 * r.width}%;height:${100 * r.height}%"><span>${i + 1}</span></i>`).join("")}</figure><p>${[
    ...new Set(Object.values(b.colors)),
  ]
    .map(
      (c) =>
        `<code style="border-left:16px solid ${c};padding:0 12px 0 4px">${c}</code>`,
    )
    .join(
      " ",
    )}</p><p>Contrast is an estimate. Vision confidence is uncalibrated.</p>${metrics.map((m) => `<p><code>${esc(m.stage)} · ${esc(m.backend)} · ${m.totalMs} ms</code></p>`).join("")}</div><div>${rows.map((r) => `<article><div class="row"><b>${esc(r.name)}</b><small class="${status(r)}">${status(r)} ${r.confidence === undefined || r.pass === null ? "" : " · " + Math.round(r.confidence * 100) + "%"}</small></div><p>${esc(r.evidence)}</p>${r.fix && r.pass !== true ? "<p><strong>Suggested fix</strong><br>" + esc(r.fix) + "</p>" : ""}</article>`).join("")}</div></section></html>`;
  await save(dir, {
    "report.json": JSON.stringify(
      { mode, summary, rows, boxes, metrics },
      null,
      2,
    ),
    "report.html": html,
  });
  console.table(
    rows.map((r) => ({
      check: r.name,
      result: status(r),
      evidence: r.evidence.replace(/[\x00-\x1f]/g, " ").slice(0, 90),
    })),
  );
  console.log(summary, "·", join(dir, "report.html"));
}
