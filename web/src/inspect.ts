import type { Box, Measurement } from "../../src/measure.ts";

type Raster = Pick<ImageData, "width" | "height" | "data">;
const linear = Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

// sRGB to CIELAB with D65 reference white.
const curve = (t: number) =>
  t > (6 / 29) ** 3 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29;
function lab(red: number, green: number, blue: number) {
  const r = linear[red],
    g = linear[green],
    b = linear[blue];
  const y = curve(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const x = curve((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const z = curve((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return { l: 116 * y - 16, a: 500 * (x - y), b: 200 * (y - z) };
}

function swatch(hex: string) {
  if (!/^#[a-f0-9]{6}$/i.test(hex))
    throw new TypeError("Expected a #rrggbb color");
  const n = parseInt(hex.slice(1), 16);
  return lab(n >> 16, (n >> 8) & 255, n & 255);
}

function contrast({ data, width, height }: Raster, box?: Box) {
  if (!box) return null;
  const { x, y, width: w, height: h } = box;
  if (![x, y, w, h].every(Number.isFinite)) return null;
  const left = Math.max(0, Math.round(x * width));
  const right = Math.min(width, Math.round((x + w) * width));
  const top = Math.max(0, Math.round(y * height));
  const bottom = Math.min(height, Math.round((y + h) * height));
  if (left >= right || top >= bottom) return null;
  const light = new Float64Array((right - left) * (bottom - top));
  let n = 0;
  for (let row = top; row < bottom; row++) {
    for (let col = left; col < right; col++) {
      const i = 4 * (row * width + col);
      light[n++] =
        0.2126 * linear[data[i]] +
        0.7152 * linear[data[i + 1]] +
        0.0722 * linear[data[i + 2]];
    }
  }
  light.sort();
  const trim = Math.floor(n * 0.02);
  return (light[n - 1 - trim] + 0.05) / (light[trim] + 0.05);
}

/** Opaque sRGB canvas pixels. Box coordinates are fractions of the image. */
export function inspectPixels(
  image: Raster,
  palette: string[],
  box?: Box,
): Measurement[] {
  const colors = palette.map(swatch);
  const { data, width, height } = image;
  let outside = 0,
    saturated = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    const max = Math.max(r, g, b);
    if (max && (max - Math.min(r, g, b)) * 100 >= 60 * max) saturated++;
    if (colors.length) {
      const p = lab(r, g, b);
      if (
        !colors.some(
          (c) =>
            (p.l - c.l) ** 2 + (p.a - c.a) ** 2 + (p.b - c.b) ** 2 <= 12 ** 2,
        )
      )
        outside++;
    }
  }
  const off = (outside * 100) / (width * height),
    sat = (saturated * 100) / (width * height);
  const ratio = contrast(image, box);
  return [
    {
      name: "Off-palette area",
      pass: colors.length ? off <= 10 : null,
      evidence: colors.length
        ? off.toFixed(2) +
          "% exceeds ΔE76 12 from the nearest swatch. Budget ≤ 10%."
        : "No palette supplied.",
      fix: !colors.length
        ? "Supply at least one brand color."
        : off > 10
          ? "Replace large off-palette fills with brand swatches."
          : "",
    },
    {
      name: "Saturated area",
      pass: sat <= 30,
      evidence: sat.toFixed(2) + "% has HSV saturation ≥ 60%. Budget ≤ 30%.",
      fix:
        sat > 30
          ? "Use neutral fills and reserve saturated colors for accents."
          : "",
    },
    {
      name: "Estimated text contrast",
      pass: ratio === null ? null : ratio >= 4.5,
      evidence:
        ratio === null
          ? "No usable text regions."
          : "Lowest estimate " +
            ratio.toFixed(2) +
            ":1 in box 1 (1 checked). WCAG target 4.5:1.",
      fix:
        ratio === null
          ? "Mark a text region including its background to estimate contrast."
          : ratio < 4.5
            ? "Increase the contrast between text and background in box 1."
            : "",
    },
  ];
}

export async function inspect(
  file: File,
  palette: string[],
  box?: Box,
): Promise<Measurement[]> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const matches = (signature: number[], offset = 0) =>
    signature.every((v, i) => bytes[offset + i] === v);
  const png = matches([137, 80, 78, 71, 13, 10, 26, 10]);
  const jpeg = matches([255, 216, 255]);
  const webp = matches([82, 73, 70, 70]) && matches([87, 69, 66, 80], 8);
  if (!png && !jpeg && !webp) throw Error("Choose a PNG, JPEG or WebP file.");
  const image = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    if (image.width * image.height > 25_000_000)
      throw Error("Choose an image up to 25 megapixels.");
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    const width = (canvas.width = Math.max(1, Math.round(image.width * scale)));
    const height = (canvas.height = Math.max(
      1,
      Math.round(image.height * scale),
    ));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Canvas is unavailable.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    return inspectPixels(ctx.getImageData(0, 0, width, height), palette, box);
  } finally {
    image.close();
  }
}
