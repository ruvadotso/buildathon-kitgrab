import sharp from "sharp";

/** Coordinates and dimensions are fractions of the displayed image. */
export type Box = { x: number; y: number; width: number; height: number };
export type Measurement = {
  name: string;
  pass: boolean | null;
  evidence: string;
  fix: string;
};

type Color = [number, number, number];
const tolerance = 12;
const offPaletteBudget = 10;
const saturationThreshold = 60;
const saturationBudget = 30;
const minContrast = 4.5;

// Both WCAG luminance and D65 XYZ take linear-light sRGB inputs.
const linear = Array.from({ length: 256 }, (_, byte) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

function rgb(hex: string): Color {
  if (!/^#[0-9a-f]{6}$/i.test(hex))
    throw new TypeError("Expected a #rrggbb color");
  const n = Number.parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function luminance(r: number, g: number, b: number) {
  return 0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b];
}

function ratio(a: number, b: number) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function contrast(a: string, b: string): number {
  return ratio(luminance(...rgb(a)), luminance(...rgb(b)));
}

function labCurve(t: number) {
  return t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29;
}

function lab(red: number, green: number, blue: number): Color {
  const r = linear[red],
    g = linear[green],
    b = linear[blue];
  const x = labCurve((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = labCurve(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = labCurve((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function outsidePalette([l, a, b]: Color, swatches: Color[]) {
  // The nearest CIE76 distance exceeds tolerance iff every swatch is outside it.
  for (const [sl, sa, sb] of swatches) {
    if ((l - sl) ** 2 + (a - sa) ** 2 + (b - sb) ** 2 <= tolerance ** 2)
      return false;
  }
  return true;
}

function textContrast(
  data: Buffer,
  width: number,
  height: number,
  boxes: Box[],
): Measurement {
  const name = "Estimated text contrast";
  let worst = Infinity,
    region = 0,
    count = 0;
  for (const [index, box] of boxes.entries()) {
    const { x, y, width: w, height: h } = box;
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
    // Round both edges consistently so adjacent boxes don't share a pixel.
    const left = Math.max(0, Math.round(x * width));
    const top = Math.max(0, Math.round(y * height));
    const right = Math.min(width, Math.round((x + w) * width));
    const bottom = Math.min(height, Math.round((y + h) * height));
    if (left >= right || top >= bottom) continue;

    // Trim 2% at each end so isolated specks cannot give faint text a pass.
    const values = new Float64Array((right - left) * (bottom - top));
    let n = 0;
    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) {
        const i = (row * width + col) * 3;
        values[n++] = luminance(data[i], data[i + 1], data[i + 2]);
      }
    }
    values.sort();
    const trim = Math.floor(n * 0.02);
    const estimate = ratio(values[trim], values[n - 1 - trim]);
    count++;
    if (estimate < worst) {
      worst = estimate;
      region = index + 1;
    }
  }
  if (!count)
    return {
      name,
      pass: null,
      evidence: "No usable text regions.",
      fix: "Mark a text region including its background to estimate contrast.",
    };
  const pass = worst >= minContrast;
  return {
    name,
    pass,
    evidence: `Lowest estimate ${worst.toFixed(2)}:1 in box ${region} (${count} checked). WCAG target ${minContrast}:1.`,
    fix: pass
      ? ""
      : `Increase the contrast between text and background in box ${region}.`,
  };
}

export async function measure(
  image: Buffer,
  palette: string[],
  boxes: Box[],
): Promise<Measurement[]> {
  const swatches = palette.map((hex) => lab(...rgb(hex)));
  const {
    data,
    info: { width, height },
  } = await sharp(image, { limitInputPixels: 25_000_000 })
    .autoOrient()
    .toColourspace("srgb")
    .flatten({ background: "#ffffff" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels = width * height;
  let outside = 0,
    saturated = 0;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    if (swatches.length && outsidePalette(lab(r, g, b), swatches)) outside++;
    const max = Math.max(r, g, b);
    if (max && (max - Math.min(r, g, b)) * 100 >= saturationThreshold * max)
      saturated++;
  }
  const offPercent = (outside * 100) / pixels;
  const satPercent = (saturated * 100) / pixels;
  return [
    {
      name: "Off-palette area",
      pass: swatches.length ? offPercent <= offPaletteBudget : null,
      evidence: swatches.length
        ? `${offPercent.toFixed(2)}% exceeds ΔE76 ${tolerance} from the nearest swatch. Budget ≤ ${offPaletteBudget}%.`
        : "No palette supplied.",
      fix: !swatches.length
        ? "Supply at least one brand color."
        : offPercent > offPaletteBudget
          ? "Replace large off-palette fills with brand swatches."
          : "",
    },
    {
      name: "Saturated area",
      pass: satPercent <= saturationBudget,
      evidence: `${satPercent.toFixed(2)}% has HSV saturation ≥ ${saturationThreshold}%. Budget ≤ ${saturationBudget}%.`,
      fix:
        satPercent > saturationBudget
          ? "Use neutral fills and reserve saturated colors for accents."
          : "",
    },
    textContrast(data, width, height, boxes),
  ];
}
