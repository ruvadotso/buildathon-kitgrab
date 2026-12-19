import assert from "node:assert/strict";
import test from "node:test";
import { inspect, inspectPixels } from "./src/inspect.ts";

const full = { x: 0, y: 0, width: 1, height: 1 };
function raster(color: (i: number) => number) {
  const data = new Uint8ClampedArray(400);
  for (let i = 0; i < 100; i++) {
    const c = color(i);
    data.set([c >> 16, (c >> 8) & 255, c & 255, 255], i * 4);
  }
  return { width: 10, height: 10, data };
}

test("swatches accept six hex digits including numbers and mixed case", () => {
  for (const hex of ["#012345", "#678901", "#aBcDeF", "#D0f920"]) {
    const image = raster(() => parseInt(hex.slice(1), 16));
    assert.equal(inspectPixels(image, [hex])[0].pass, true);
  }
  for (const hex of ["#123", "123456", "#aaaaag", "#12345678"]) {
    assert.throws(
      () =>
        inspectPixels(
          raster(() => 0),
          [hex],
        ),
      /#rrggbb/,
    );
  }
});

test("area budgets include exactly 10% off-palette and 30% saturated", () => {
  for (const extra of [0, 1]) {
    // Grays straddle ΔE76 12 from white. Reds have 60% and 59% saturation.
    const image = raster((i) =>
      i < 10 + extra
        ? 0xdcdcdc
        : i < 20
          ? 0xdddddd
          : i < 50 + extra
            ? 0x642828
            : 0x642929,
    );
    const rows = inspectPixels(image, ["#642929", "#ffffff"]);
    assert.deepEqual(
      rows.map((r) => r.name),
      ["Off-palette area", "Saturated area", "Estimated text contrast"],
    );
    assert.deepEqual(
      rows.map((r) => r.pass),
      [!extra, !extra, null],
    );
    assert.ok(rows[0].evidence.startsWith(10 + extra + ".00%"));
    assert.ok(rows[1].evidence.startsWith(30 + extra + ".00%"));
    assert.equal(Boolean(rows[0].fix && rows[1].fix), Boolean(extra));
  }
});

test("fractional regions trim isolated extremes and respect the 4.5 target", () => {
  const image = raster((i) =>
    i === 0 ? 0 : i % 2 ? 0xffffff : i < 50 ? 0x777777 : 0x767676,
  );
  const top = { ...full, height: 0.5 };
  const [off, , faint] = inspectPixels(image, [], top);
  assert.equal(off.pass, null);
  assert.equal(faint.pass, false);
  assert.match(faint.evidence, /4[.]48:1/);
  const good = inspectPixels(image, [], { ...top, y: 0.5 })[2];
  assert.equal(good.pass, true);
  assert.match(good.evidence, /4[.]54:1/);
  for (const x of [1, NaN, -2])
    assert.equal(inspectPixels(image, [], { ...full, x })[2].pass, null);
});

test("rejects mislabeled files before decoding", async () => {
  const file = new File(["GIF89a"], "poster.png", { type: "image/png" });
  await assert.rejects(inspect(file, []), /PNG, JPEG or WebP/);
});
