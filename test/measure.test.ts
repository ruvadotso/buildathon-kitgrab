import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { contrast, measure, type Box } from "../src/measure.ts";

const full: Box = { x: 0, y: 0, width: 1, height: 1 };

// A 10 × 10 raster makes each pixel one percentage point of the area.
function png(color: (i: number) => string) {
  const pixels = Array.from({ length: 100 }, (_, i) => color(i));
  return sharp(Buffer.from(pixels.join(""), "hex"), {
    raw: { width: 10, height: 10, channels: 3 },
  })
    .png()
    .toBuffer();
}

test("WCAG contrast uses linear sRGB and is symmetric", () => {
  assert.equal(contrast("#000000", "#FFFFFF"), 21);
  assert.equal(contrast("#123456", "#123456"), 1);
  assert.ok(Math.abs(contrast("#ff0000", "#000000") - 5.252) < 1e-10);
  assert.equal(contrast("#ff0000", "#000000"), contrast("#000000", "#FF0000"));
  assert.throws(() => contrast("invalid", "#ffffff"), /#rrggbb/);
});

test("nearest swatch, ΔE76 tolerance and inclusive 10% budget", async () => {
  // Distances to white straddle 12 for these two grays.
  for (const outside of [10, 11]) {
    const image = await png((i) => (i < outside ? "dcdcdc" : "dddddd"));
    const results = await measure(image, ["#000000", "#ffffff"], []);
    assert.deepEqual(
      results.map((m) => m.name),
      ["Off-palette area", "Saturated area", "Estimated text contrast"],
    );
    assert.deepEqual(
      results.map((m) => m.pass),
      [outside === 10, true, null],
    );
    assert.ok(results[0].evidence.startsWith(outside.toFixed(2) + "%"));
    if (outside > 10) assert.ok(results[0].fix);
  }
});

test("60% HSV saturation counts toward the inclusive 30% budget even for brand colors", async () => {
  for (const area of [30, 31]) {
    // RGB (100,40,40) has S=60%, while (100,41,41) has S=59%.
    const image = await png((i) => (i < area ? "642828" : "642929"));
    const [off, sat] = await measure(image, ["#642828", "#642929"], []);
    assert.equal(off.pass, true);
    assert.equal(sat.pass, area === 30);
    assert.ok(sat.evidence.startsWith(area.toFixed(2) + "%"));
    if (area > 30) assert.ok(sat.fix);
  }
});

test("lowest regional contrast decides the result on either side of 4.5", async () => {
  const image = await png((i) =>
    i % 2 ? "ffffff" : i < 50 ? "767676" : "777777",
  );
  const top = { ...full, height: 0.5 };
  const bottom = { ...top, y: 0.5 };
  const palette = ["#ffffff", "#767676", "#777777"];
  const [, , good] = await measure(image, palette, [top]);
  assert.equal(good.pass, true);
  assert.match(good.evidence, /4[.]54:1/);
  const [, , bad] = await measure(image, palette, [top, bottom]);
  assert.equal(bad.pass, false);
  assert.match(bad.evidence, /4[.]48:1/);
  assert.match(bad.fix, /box 2/);
});

test("fractional box edges exclude adjacent high-contrast pixels", async () => {
  const image = await png((i) => (i % 10 === 3 ? "000000" : "ffffff"));
  const box = { ...full, x: 0.1, width: 0.2 };
  const [, , text] = await measure(image, ["#ffffff"], [box]);
  assert.equal(text.pass, false);
  assert.match(text.evidence, /1[.]00:1/);
});

test("isolated extreme pixels cannot rescue low-contrast text", async () => {
  const image = await png((i) =>
    i === 0 ? "000000" : i % 2 ? "cccccc" : "ffffff",
  );
  const [off, , text] = await measure(image, [], [full]);
  assert.equal(off.pass, null);
  assert.equal(text.pass, false);
});

test("transparent red composites over white and unusable regions are skipped", async () => {
  const image = await sharp({
    create: { width: 10, height: 10, channels: 4, background: "#ff000000" },
  })
    .png()
    .toBuffer();
  const results = await measure(
    image,
    ["#ffffff"],
    [
      { ...full, width: 0 },
      { ...full, x: 1 },
    ],
  );
  assert.deepEqual(
    results.map((m) => m.pass),
    [true, true, null],
  );
});
