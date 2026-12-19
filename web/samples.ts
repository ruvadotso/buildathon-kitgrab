import { capture } from "../src/capture.ts";
import { writeFile, copyFile } from "node:fs/promises";
import sharp from "sharp";
const data: Record<string, unknown> = {};
for (const sample of ["field", "press", "orbit"]) {
  const { candidates, shot } = await capture("demo:" + sample);
  data[sample] = {
    ...candidates,
    copy: "",
    colors: [],
    voice: "Follow the headline rhythm and keep actions concise.",
    guidance:
      "Use the primary fill for actions. Reserve the accent for details.",
    verification: "Extracted from the bundled page in Chrome.",
  };
  await sharp(shot)
    .webp({ quality: 88 })
    .toFile("web/public/" + sample + ".webp");
}
await writeFile("web/samples.json", JSON.stringify(data, null, 2));
for (const file of ["clean-5", "fault-5"])
  await copyFile("out/posters/" + file + ".png", "web/public/" + file + ".png");
