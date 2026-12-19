import sharp from "sharp";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { readBrand } from "../src/check.ts";
import { measure } from "../src/measure.ts";
import assert from "node:assert/strict";
const b = readBrand(await readFile("out/field/DESIGN.md", "utf8"));
const palette = Object.values(b.colors);
const dir = "out/posters";
await mkdir(dir, { recursive: true });
const boxes = [{ x: 0.053, y: 0.32, width: 0.51, height: 0.17 }];
await writeFile(dir + "/regions.json", JSON.stringify(boxes));
const labels = ["Wildflower", "Indigo", "Marigold", "Fern", "Dahlia"];
const outcomes = [];
for (let i = 0; i < 10; i++) {
  const variant = i % 5,
    wrong = i >= 5;
  const background = wrong && variant === 0 ? "#a9bdf3" : "#faf5e6";
  const ink = wrong && [1, 4].includes(variant) ? "#d1d2bd" : "#153f30";
  const petal = wrong && [2, 4].includes(variant) ? "#961af7" : "#c84216";
  const radius = wrong && variant === 3 ? 240 : 176;
  const petals = Array.from(
    { length: 10 + variant },
    (_, n) =>
      `<ellipse cy="-${radius * 0.5}" rx="${radius * 0.24}" ry="${radius * 0.51}" transform="rotate(${(n * 360) / (10 + variant)})"/>`,
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600"><rect width="1000" height="600" fill="${background}"/><g fill="#153f30"><text x="54" y="81" font-family="Georgia,serif" font-weight="bold" font-size="44">Fieldwork</text><path d="M55 110H945M55 490H945" stroke="#153f30"/><text font-family="monospace" x="740" y="75" font-size="18">PRINT SERIES / 0${variant + 1}</text><text fill="${ink}" x="54" y="270" font-family="Georgia,serif" font-size="92">${labels[variant]}</text><text x="54" y="362" font-family="Georgia,serif" font-size="90" font-style="italic">on paper.</text><g fill="${petal}" transform="translate(755,300) rotate(${variant * 11})">${petals}<circle r="45" fill="#153f30"/></g><text font-size="25" font-family="sans-serif" x="55" y="553">Saturday studio sessions</text><rect x="739" y="511" width="206" height="61" rx="31"/><text fill="#faf5e6" x="777" y="551" font-size="23" font-family="sans-serif">Plan your visit</text></g></svg>`;
  const image = await sharp(Buffer.from(svg)).png().toBuffer();
  const name = (wrong ? "fault-" : "clean-") + (variant + 1);
  await writeFile(dir + "/" + name + ".png", image);
  const rows = await measure(image, palette, boxes);
  outcomes.push({
    name,
    offPalette: rows[0].pass,
    saturation: rows[1].pass,
    contrast: rows[2].pass,
    expectedFailure: wrong,
    failed: rows.some((r) => r.pass === false),
  });
}
console.table(outcomes);
assert.ok(outcomes.every((r) => r.expectedFailure === r.failed));
