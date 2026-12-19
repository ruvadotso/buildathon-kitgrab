import { z } from "zod";
import { capture } from "../src/capture.ts";
import { ask, confirmPass } from "../src/nexus.ts";
import { contrast } from "../src/measure.ts";
import { mkdir, writeFile, appendFile } from "node:fs/promises";
import type { Metric } from "../src/types.ts";

// Each model sees the same capture and a fixed, independently measured reference.
const models = [...new Set(process.argv.slice(2))];
if (
  !models.length ||
  models.length > 4 ||
  models.some((m) => !/^[-a-z0-9.]+$/.test(m))
)
  throw Error("Pass one to four validated Nexus model IDs.");
confirmPass();
const dir = "out/comparison";
await mkdir(dir, { recursive: true });
for (const url of ["https://fireworks.ai", "https://www.mozilla.org/en-US/"]) {
  const { candidates: c, shot } = await capture(url);
  const host = new URL(url).hostname;
  await writeFile(dir + "/" + host + ".jpg", shot);
  await writeFile(dir + "/" + host + ".json", JSON.stringify(c, null, 2));
  const allowed = [
    ...new Set(
      c.colors
        .map((v) => v.hex)
        .concat(Object.values(c.palette), "#ffffff", "#000000"),
    ),
  ];
  const hex = z
    .string()
    .toLowerCase()
    .refine((h) => allowed.includes(h));
  const palette = z.object({
    primary: hex,
    "on-primary": hex,
    surface: hex,
    "on-surface": hex,
    accent: hex,
  });
  const sentence = z.string().trim().min(4).max(500);
  const schema = z.object({
    palette,
    voice: sentence.optional(),
    guidance: sentence.optional(),
    verification: sentence.optional(),
  });
  const { palette: reference, ...evidence } = c;
  const probe = {
    ...reference,
    primary: reference.accent,
    accent: reference.primary,
  };
  for (const stage of ["compose", "verify"])
    for (const model of models) {
      if (model !== "auto" && (host !== "fireworks.ai" || stage !== "compose"))
        continue;
      const metrics: Metric[] = [];
      const vision = stage === "verify";
      const prompt =
        (vision
          ? "Check the screenshot. Correct any swapped brand roles. Proposed values " +
            JSON.stringify(probe) +
            ". Include verification as one sentence explaining the correction."
          : "Infer a palette and specific one-sentence voice and guidance fields from the evidence. Evidence " +
            JSON.stringify(evidence)) +
        ". Primary means action fill and surface means hero background. Return only JSON with palette containing primary, on-primary, surface, on-surface, accent as hex from " +
        JSON.stringify(allowed) +
        " plus the requested text fields at top level.";
      let result,
        score = 0;
      try {
        result = await ask(
          stage,
          prompt,
          schema.refine((x) =>
            vision ? !!x.verification : !!(x.voice && x.guidance),
          ),
          metrics,
          vision
            ? "data:image/jpeg;base64," + shot.toString("base64")
            : undefined,
          model,
          1,
        );
        const p = result.palette;
        score =
          Number(p.primary === reference.primary) +
          Number(p.surface === reference.surface) +
          Number(contrast(p.primary, p["on-primary"]) >= 4.5) +
          Number(contrast(p.surface, p["on-surface"]) >= 4.5) +
          Number(p.accent !== p.primary && p.surface !== p.primary);
      } catch (e) {
        if (!metrics.length) throw e;
      }
      const row = { host, stage, model, score, metric: metrics[0], result };
      await appendFile(dir + "/results.jsonl", JSON.stringify(row) + "\n");
      console.log(host, stage, model, score + "/5");
      if (["HTTP 401", "HTTP 429", "HTTP 402"].includes(metrics[0].status))
        throw Error("Account or plan refused the run. Stopping.");
    }
}
