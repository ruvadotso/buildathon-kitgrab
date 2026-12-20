import { z } from "zod";
import { routes } from "./routes.ts";
import { contrast } from "./measure.ts";
import { ask } from "./nexus.ts";
import type { Candidates, Metric, Kit } from "./types.ts";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const hex = z.string().regex(/^#[a-f0-9]{6}$/i);
const palette = z.object({
  primary: hex,
  "on-primary": hex,
  surface: hex,
  "on-surface": hex,
  accent: hex,
});
const face = z.object({
  fontFamily: z.string(),
  fontSize: z.string(),
  fontWeight: z.number(),
  lineHeight: z.string(),
});
const evidenceSchema = z.object({
  name: z.string(),
  url: z.string(),
  logo: z.string().optional(),
  headline: z.string(),
  cta: z.string(),
  copy: z.string(),
  spacing: z.array(z.number().nonnegative()).max(16),
  radius: z.number().nonnegative(),
  typography: z.object({ headline: face, body: face, label: face }),
  colors: z
    .array(z.object({ hex, area: z.number(), uses: z.array(z.string()) }))
    .max(24),
  palette,
});
export async function restore(path: string) {
  const raw = JSON.parse(await readFile(path, "utf8"));
  const candidates = evidenceSchema.parse(raw.capture);
  const shot = Buffer.from(z.string().base64().parse(raw.jpeg), "base64");
  if (
    !shot.length ||
    createHash("sha256").update(shot).digest("hex") !== raw.imageId
  )
    throw Error("Missing or mismatched screenshot.");
  return { candidates, shot };
}
// A color can occur on the page but be unreadable in its proposed role.
export function readable(p: z.infer<typeof palette>) {
  return (
    contrast(p.primary, p["on-primary"]) >= 4.5 &&
    contrast(p.surface, p["on-surface"]) >= 4.5
  );
}
const sentence = z.string().trim().min(4).max(500);
const draft = z.object({ palette, voice: sentence, guidance: sentence });
const review = z.object({ palette, verification: sentence });
const recording = z.object({
  origin: z.enum(["Nexus Auto", "Nexus", "simulation"]),
  id: z.string(),
  draft,
  review,
});
export async function compose(
  c: Candidates,
  shot: Buffer,
  metrics: Metric[],
  live: boolean,
  replay?: string,
) {
  // Bind bundled replays to the page source. Font metrics vary by OS.
  const fixture = /^demo:(field|press|orbit)$/.exec(c.url)?.[1];
  const evidence = fixture
    ? await readFile(
        new URL("../fixtures/" + fixture + ".html", import.meta.url),
      )
    : JSON.stringify(evidenceSchema.parse(c));
  const id = createHash("sha256").update(evidence).digest("hex");
  const local: Kit = {
    ...c,
    voice: c.headline
      ? "Use the page headline as a tone reference: “" + c.headline + "”"
      : "Follow the language of the source page.",
    guidance:
      "Use primary for actions, accent for detail and on-surface for text. Match the measured label style.",
    verification:
      "Computed styles only. Inspect the capture before publishing.",
  };
  if (!live && !replay) return { kit: local, mode: "Local extraction" };
  const allowed = new Set(
    [
      ...c.colors.map((v) => v.hex),
      ...Object.values(c.palette),
      "#ffffff",
      "#000000",
    ].map((x) => x.toLowerCase()),
  );
  const grounded = (v: z.infer<typeof draft> | z.infer<typeof review>) =>
    Object.values(v.palette).every((h) => allowed.has(h.toLowerCase()));
  let record: z.infer<typeof recording>;
  if (replay) {
    record = recording.parse(JSON.parse(await readFile(replay, "utf8")));
    if (record.id !== id)
      throw Error(
        "This replay belongs to a different capture. Use its original sample or capture again.",
      );
  } else {
    const first = await ask(
      "compose",
      'Choose brand roles using only supplied hex colors or black and white. Use CTA fill for primary and body background for surface. Include concise voice and actionable usage guidance in plain English. Return {"palette":' +
        JSON.stringify(c.palette) +
        ',"voice":"...","guidance":"..."} with both text fields under 320 characters. Page evidence: ' +
        JSON.stringify(c),
      draft.refine(grounded),
      metrics,
      undefined,
      routes.compose,
    );
    const second = await ask(
      "verify",
      'Check this proposed palette against the screenshot. Correct role assignments using only supplied colors or black and white. Both text pairs must reach 4.5:1 contrast. Return {"palette":' +
        JSON.stringify(first.palette) +
        ',"verification":"one sentence on what changed or matched"}. Evidence: ' +
        JSON.stringify([...allowed]),
      review.refine(grounded),
      metrics,
      "data:image/jpeg;base64," + shot.toString("base64"),
      routes.verify,
    );
    record = { origin: "Nexus", id, draft: first, review: second };
  }
  if (!grounded(record.draft) || !grounded(record.review))
    throw Error("Replay uses unobserved colors");
  if (!readable(record.review.palette))
    throw Error(
      "Unreadable palette. The verified text must reach 4.5:1 contrast on both the action and surface.",
    );
  return {
    kit: { ...c, ...record.draft, ...record.review },
    mode: live ? "Live Nexus" : "Replay · " + record.origin,
    record: {
      ...record,
      capture: c,
      jpeg: shot.toString("base64"),
      imageId: createHash("sha256").update(shot).digest("hex"),
    },
  };
}
