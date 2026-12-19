import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { extract } from "../src/extract.ts";
import type { Palette } from "../src/types.ts";

let browser: Browser;
let page: Page;
before(async () => {
  browser = await chromium
    .launch({
      channel: "chrome",
      headless: true,
      chromiumSandbox: true,
    })
    .catch(() => chromium.launch({ chromiumSandbox: true }));
  page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    offline: true,
    serviceWorkers: "block",
  });
  await page.route("**/*", (route) => route.abort());
});
after(async () => {
  await browser?.close();
});

function checkContrast(palette: Palette) {
  function luminance(hex: string) {
    const channels = hex
      .slice(1)
      .match(/../g)!
      .map((x) => parseInt(x, 16) / 255);
    return channels.reduce(
      (sum, x, i) =>
        sum +
        [0.2126, 0.7152, 0.0722][i] *
          (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4),
      0,
    );
  }
  for (const key of ["primary", "surface"] as const) {
    const a = luminance(palette[key]);
    const b = luminance(
      palette[key === "primary" ? "on-primary" : "on-surface"],
    );
    assert.ok(
      (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5,
      JSON.stringify(palette),
    );
  }
}

test("prefers hero and filled CTA over header controls and merges near colors", async () => {
  await page.setContent(`<!doctype html><title>Landing</title><meta property="og:site_name" content="Meadow">
    <style>
      @font-face {font-family:'Test Display'; src:local('Arial')}
      :root {--brand:#2524aa;--accent:#e95514;--space-3:12px}
      body {background:#fbfbfa;color:#202030;font:17px/25px Georgia}
      .hero {background:#f0f4ff;display:grid;gap:24px;padding:32px}
      h1 {font:700 60px/66px 'Test Display', sans-serif}
      .cta {background:#2524ab;color:white;border-radius:13px;padding:16px 32px;font:600 15px/22px Arial}
      aside {color:#2625ab}
    </style>
    <header><button>Sign in</button></header>
    <main class="hero"><h1>Small <em>steps</em> count</h1><p>Make a start today.</p>
      <a role="button" class="cta"><span>Get started</span></a></main>
    <aside>More</aside>`);
  const kit = await extract(page);
  assert.equal(page.url(), "about:blank");
  assert.equal(kit.name, "Meadow");
  assert.equal(kit.headline, "Small steps count");
  assert.equal(kit.cta, "Get started");
  assert.match(kit.copy, /Small steps count/);
  assert.equal(kit.palette.surface, "#f0f4ff");
  assert.equal(kit.palette.primary, "#2524ab");
  assert.equal(kit.palette.accent, "#e95514");
  checkContrast(kit.palette);
  assert.deepEqual(kit.typography.headline, {
    fontFamily: "Test Display",
    fontWeight: 700,
    fontSize: "60px",
    lineHeight: "66px",
  });
  assert.equal(kit.typography.body.fontFamily, "Georgia");
  assert.equal(kit.typography.label.fontWeight, 600);
  assert.equal(kit.radius, 13);
  for (const size of [12, 16, 24, 32]) assert.ok(kit.spacing.includes(size));
  const primary = kit.colors.find((c) => c.hex === kit.palette.primary)!;
  assert.ok(primary.area > 0);
  for (const use of ["button background", "--brand", "cta background"])
    assert.ok(primary.uses.includes(use));
  assert.ok(!kit.colors.some((c) => ["#2524aa", "#2625ab"].includes(c.hex)));
});

test("composites translucent paint and repairs both low-contrast pairs", async () => {
  await page.setContent(`<style>body{background:black;color:#111} button{background:rgb(255 255 255 / 80%);color:#ddd}</style>
    <h1>Night</h1><button>Try it</button>`);
  const kit = await extract(page);
  assert.equal(kit.palette.surface, "#000000");
  assert.equal(kit.palette.primary, "#cccccc");
  checkContrast(kit.palette);
});

test("keeps only a clean absolute HTTP(S) image reference", async () => {
  await page.setContent(`<base href="https://example.invalid/landing/"><header>
    <img alt="Logo" width="120" height="30" src="../logo.svg?size=2#mark"></header>`);
  assert.equal((await extract(page)).logo, "https://example.invalid/logo.svg");
  await page.setContent(
    `<meta property="og:image" content="file:///other.svg"><header><img alt="logo" src="data:,a" width="24" height="24"></header>`,
  );
  assert.equal((await extract(page)).logo, undefined);
});

test("returns a resolvable selector for inline marks, never SVG content", async () => {
  await page.setContent(`<header id="menu"><svg width="14" height="14"></svg>
    <a class="logo"><svg width="90" height="32"><title>Mark</title></svg></a></header>`);
  const { logo } = await extract(page);
  assert.ok(logo?.startsWith("inline SVG: "));
  assert.ok(!logo!.includes("<"));
  assert.equal(
    await page.locator(logo!.slice("inline SVG: ".length)).textContent(),
    "Mark",
  );
});

test("omits hidden copy, caps visible text and uses custom colors without a button", async () => {
  await page.setContent(
    `<style>:root{--primary:color(srgb 0.2 0.4 0.6)}</style>
    <h1 hidden>Secret</h1><div style="opacity:0">Secret</div><p>Visible ` +
      "word ".repeat(500) +
      "</p>",
  );
  const kit = await extract(page);
  assert.equal(kit.copy.length, 2000);
  assert.ok(kit.copy.startsWith("Visible word"));
  assert.equal(kit.headline, "");
  assert.equal(kit.palette.primary, "#336699");
  checkContrast(kit.palette);
});

test("ignores CTA wrappers and uses the primary button inside the group", async () => {
  await page.setContent(
    '<main class="hero"><h1>Take a <span>seat</span><i>!</i></h1>' +
      '<div class="cta-buttons"><a href="#more">Details</a>' +
      '<button class="primary" style="border-radius:8px;background:#002255"><span class="button-text">Book now</span></button></div></main>',
  );
  const kit = await extract(page);
  assert.equal(kit.cta, "Book now");
  assert.equal(kit.radius, 8);
  assert.equal(kit.palette.primary, "#002255");
  assert.ok(kit.copy.includes("seat!"));
  checkContrast(kit.palette);
});

test("sparse pages still have readable text colors and no invented copy or mark", async () => {
  await page.setContent("<title>Plain | Index</title><main></main>");
  const kit = await extract(page);
  assert.equal(kit.name, "Plain");
  assert.equal(kit.logo, undefined);
  assert.equal(kit.copy, "");
  assert.equal(kit.cta, "");
  assert.equal(kit.headline, "");
  assert.ok(kit.spacing.length);
  checkContrast(kit.palette);
});
