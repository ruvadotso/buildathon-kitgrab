import type { Candidates, Face, Palette } from "./types.ts";
import type { Page } from "playwright";

type Swatch = Candidates["colors"][number];

// Everything in this function runs in the loaded document. No stylesheets,
// images or font files need to be fetched to inspect the computed values.
function inspectPage() {
  const root = document.documentElement;
  const body = document.body ?? root;
  const clean = (value: string, limit = 120) =>
    value.replace(/\s+/g, " ").trim().slice(0, limit);
  const meta = (key: string) =>
    document.querySelector<HTMLMetaElement>('meta[property="' + key + '"]')
      ?.content;
  function publicUrl(raw?: string | null) {
    if (!raw) return;
    try {
      const url = new URL(raw, document.baseURI);
      if (
        !["https:", "http:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        return;
      url.search = url.hash = "";
      return url.href;
    } catch {
      return;
    }
  }
  function visible(el: Element) {
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.right > 0 &&
      r.left < innerWidth &&
      r.bottom > 0 &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    );
  }
  function logoReference() {
    const images = [...document.querySelectorAll("img, svg")].filter(visible);
    const marked =
      '[class*="logo" i], [id*="logo" i], [alt*="logo" i], [aria-label*="logo" i], [class~="brand" i]';
    const header = 'header, nav, [role="banner"]';
    const score = (el: Element) =>
      (el.closest(marked) ? 2 : 0) + (el.closest(header) ? 1 : 0);
    for (const el of images.filter(score).sort((a, b) => score(b) - score(a))) {
      if (el instanceof HTMLImageElement) {
        const url = publicUrl(el.currentSrc || el.getAttribute("src"));
        if (url) return url;
      } else {
        // Preserve a unique selector, never serialize site-provided SVG markup.
        const path: string[] = [];
        for (let node: Element | null = el; node; node = node.parentElement) {
          if (
            /^[a-zA-Z][\w-]*$/.test(node.id) &&
            document.querySelectorAll("#" + node.id).length === 1
          ) {
            path.unshift("#" + node.id);
            break;
          }
          const index = node.parentElement
            ? [...node.parentElement.children].indexOf(node) + 1
            : 1;
          path.unshift(node.localName + ":nth-child(" + index + ")");
        }
        return "inline SVG: " + path.join(" > ");
      }
    }
    return (
      publicUrl(
        document.querySelector<HTMLLinkElement>('link[rel~="apple-touch-icon"]')
          ?.href,
      ) ?? publicUrl(meta("og:image"))
    );
  }

  // Chrome resolves modern CSS colors (including oklch and display-p3) to
  // sRGB on a one-pixel canvas. Composite translucent paint over its backdrop.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const paints = new Map<string, string | undefined>();
  function paint(css: string, under = "#ffffff") {
    const key = css + "|" + under;
    if (!paints.has(key)) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const rgba = ctx.getImageData(0, 0, 1, 1).data;
      const alpha = rgba[3] / 255;
      const hex = [0, 1, 2]
        .map((i) => {
          const bg = parseInt(under.slice(1 + 2 * i, 3 + 2 * i), 16);
          return Math.round(alpha * rgba[i] + (1 - alpha) * bg)
            .toString(16)
            .padStart(2, "0");
        })
        .join("");
      paints.set(key, alpha ? "#" + hex : undefined);
    }
    return paints.get(key);
  }
  const fontFaces = new Set(
    [...document.fonts].map((font) => font.family.replace(/["']/g, "")),
  );
  function face(style: CSSStyleDeclaration): Face {
    const families = style.fontFamily
      .split(",")
      .map((s) => s.trim().replace(/^["']|["']$/g, ""));
    const fontFamily =
      families.find((name) => fontFaces.has(name)) ?? families[0];
    return {
      fontFamily,
      fontSize: style.fontSize,
      fontWeight: Number(style.fontWeight) || 400,
      lineHeight: style.lineHeight,
    };
  }
  const samples = new Map<string, Swatch>();
  function record(hex: string | undefined, use: string, area = 0) {
    if (!hex) return;
    const sample: Swatch = samples.get(hex) ?? { hex, uses: [], area: 0 };
    sample.area += area;
    if (
      !sample.uses.includes(use) &&
      (sample.uses.length < 12 || !use.startsWith("--"))
    )
      sample.uses.push(use);
    samples.set(hex, sample);
  }
  const spaces = new Map<number, number>();
  const corners = new Map<number, number>();
  function count(map: Map<number, number>, value: string) {
    if (!value.endsWith("px")) return;
    const n = Math.round(parseFloat(value));
    if (n >= 2 && n <= 128) map.set(n, (map.get(n) ?? 0) + 1);
  }
  const common = (map: Map<number, number>) =>
    [...map.keys()].sort((a, b) => map.get(b)! - map.get(a)! || a - b);
  const bgByNode = new Map<Element, string>();
  const heroSelector = '[class*="hero" i], [id*="hero" i], [data-hero]';
  function visibleCopy() {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let copy = "";
    for (
      let node = walker.nextNode();
      node && copy.length < 2000;
      node = walker.nextNode()
    ) {
      const parent = node.parentElement;
      if (
        !(parent instanceof HTMLElement) ||
        parent.closest(
          "script,style,noscript,textarea,select,[contenteditable]",
        )
      )
        continue;
      const piece = clean(node.textContent ?? "", 2000);
      if (piece && visible(parent)) copy += piece + " ";
    }
    return clean(copy.replace(/\s+([,.;:!?])/g, "$1"), 2000);
  }
  let heading: HTMLElement | undefined,
    action: HTMLElement | undefined,
    paragraph: HTMLElement | undefined;
  let headingScore = 0,
    actionScore = 0,
    paragraphScore = 0;
  const nodes = body.getElementsByTagName("*");
  for (let i = -2; i < Math.min(nodes.length, 5000); i++) {
    const el = i === -2 ? root : i === -1 ? body : nodes[i];
    if (!(el instanceof HTMLElement)) continue;
    const style = getComputedStyle(el);
    const under = bgByNode.get(el.parentElement!) ?? "#ffffff";
    const bg = paint(style.backgroundColor, under);
    const backdrop = bg ?? under;
    bgByNode.set(el, backdrop);
    if (i >= 0 && !visible(el)) continue;
    const rect = el.getBoundingClientRect();
    // Approximate coverage for ranking. Overlapping boxes can both contribute.
    const area = Math.round(
      Math.min(innerWidth, rect.width) * Math.min(innerHeight, rect.height),
    );
    const hero = !!el.closest(heroSelector);
    const main = !!el.closest('main, [role="main"]');
    const title = el.matches('h1,h2,h3,[role="heading"]');
    const link = el.matches('a, [role="link"]');
    const control = el.matches(
      'button, [role="button"], input[type="submit"], input[type="button"]',
    );
    const styled = el.matches(
      '[class*="cta" i], [class*="btn" i], [class*="button" i]',
    );
    const button =
      control ||
      (link && !!bg && parseFloat(style.paddingLeft) > 0) ||
      (styled &&
        !el.querySelector('a, button, [role="button"], input') &&
        !el.parentElement?.closest('button, a, [role="button"]'));
    let role = i < 0 ? "body" : "content";
    if (button) role = "button";
    else if (title) role = "heading";
    else if (link) role = "link";
    else if (el.matches('header, [role="banner"]')) role = "header";
    else if (hero) role = "hero";
    const direct = clean(
      [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent)
        .join(" "),
      2000,
    );
    record(bg, role + " background", area);
    if (direct || title || button || link || i < 0) {
      const ink = paint(style.color, backdrop);
      record(
        ink,
        role + " text",
        direct
          ? Math.round(
              Math.min(
                area,
                direct.length * parseFloat(style.fontSize) ** 2 * 0.3,
              ),
            )
          : 0,
      );
      if (hero) record(ink, "hero text");
    }
    if (parseFloat(style.borderTopWidth))
      record(paint(style.borderTopColor, backdrop), role + " border");
    for (const v of [
      style.paddingTop,
      style.paddingRight,
      style.paddingBottom,
      style.paddingLeft,
      style.marginTop,
      style.marginBottom,
      style.rowGap,
      style.columnGap,
    ])
      count(spaces, v);
    count(corners, style.borderTopLeftRadius);
    const importance =
      (hero ? 40 : 0) + (main ? 15 : 0) + (rect.top < innerHeight ? 10 : 0);
    if (
      (title || (hero && direct && parseFloat(style.fontSize) >= 28)) &&
      el.innerText.trim()
    ) {
      const score =
        importance +
        (el.matches('h1,[aria-level="1"]') ? 80 : 0) +
        parseFloat(style.fontSize);
      if (score > headingScore) {
        headingScore = score;
        heading = el;
      }
    }
    if (
      (button || link) &&
      (el.innerText.trim() ||
        el.getAttribute("aria-label") ||
        el.getAttribute("value"))
    ) {
      const score =
        importance +
        (button ? 70 : 0) +
        (bg && bg !== under ? 35 : 0) +
        (el.matches('[class*="primary" i]') ? 25 : 0);
      if (score > actionScore) {
        actionScore = score;
        action = el;
      }
    }
    if (el.matches("p") && el.innerText.trim()) {
      const score = importance + Math.min(40, el.innerText.length);
      if (score > paragraphScore) {
        paragraphScore = score;
        paragraph = el;
      }
    }
  }
  const hero =
    heading?.closest(heroSelector) ?? heading?.closest("section, main");
  const surface = bgByNode.get(hero ?? heading ?? body) ?? "#ffffff";
  const bodyStyle = getComputedStyle(paragraph ?? body);
  const labelStyle = getComputedStyle(action ?? body);
  const titleStyle = getComputedStyle(heading ?? body);
  const fill =
    action &&
    paint(
      labelStyle.backgroundColor,
      bgByNode.get(action.parentElement!) ?? surface,
    );
  const ink = paint(bodyStyle.color, surface);
  const labelInk = paint(labelStyle.color, fill ?? surface);
  record(surface, "hero background");
  record(ink, "body text");
  if (heading) record(paint(titleStyle.color, surface), "headline");
  if (action) {
    record(fill, "cta background");
    record(labelInk, "cta text");
  }
  const seenProperties = new Map<string, string>();
  for (const el of new Set([root, body, hero, heading, action])) {
    if (!el) continue;
    const style = getComputedStyle(el);
    for (const key of style) {
      if (!/^--[\w-]{1,60}$/.test(key)) continue;
      const value = style.getPropertyValue(key).trim();
      if (seenProperties.get(key) === value) continue;
      seenProperties.set(key, value);
      if (/space|spacing|gap/i.test(key)) count(spaces, value);
      if (/radius/i.test(key)) count(corners, value);
      if (
        value.length < 128 &&
        CSS.supports("color", value) &&
        !/currentcolor|inherit|initial|unset|var\(/i.test(value)
      )
        record(paint(value, surface), key);
    }
  }
  const spacing = common(spaces)
    .slice(0, 8)
    .sort((a, b) => a - b);
  const headline = clean(heading?.innerText ?? "");
  const cta = clean(
    action?.innerText ||
      action?.getAttribute("aria-label") ||
      action?.getAttribute("value") ||
      "",
    64,
  );
  const name = clean(
    meta("og:site_name") ||
      document.title.split(/\s+[|–—-]\s+/)[0] ||
      location.hostname.replace(/^www\./, "") ||
      headline ||
      "Untitled",
    80,
  );
  const radiusCss = labelStyle.borderTopLeftRadius;
  const radius = action
    ? Math.round(
        radiusCss.endsWith("%")
          ? (action.offsetHeight * parseFloat(radiusCss)) / 100
          : parseFloat(radiusCss) || 0,
      )
    : (common(corners)[0] ?? 0);
  return {
    name,
    url: publicUrl(location.href) ?? "about:blank",
    logo: logoReference(),
    headline,
    cta,
    copy: visibleCopy(),
    spacing: spacing.length ? spacing : [4, 8, 16, 24, 32],
    radius,
    typography: {
      headline: face(titleStyle),
      body: face(bodyStyle),
      label: face(labelStyle),
    },
    colors: [...samples.values()],
    surface,
    fill,
    ink,
    labelInk,
  };
}

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function near(a: string, b: string) {
  const right = rgb(b);
  return rgb(a).every((n, i) => Math.abs(n - right[i]) <= 8);
}
function contrast(a: string, b: string) {
  function luminance(color: string) {
    const [r, g, b] = rgb(color).map((n) =>
      n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  }
  const ratio = luminance(a) / luminance(b);
  return Math.max(ratio, 1 / ratio);
}
function readable(background: string, preferred?: string) {
  if (preferred && contrast(background, preferred) >= 4.5) return preferred;
  return contrast(background, "#ffffff") > contrast(background, "#000000")
    ? "#ffffff"
    : "#000000";
}

export async function extract(page: Page): Promise<Candidates> {
  const {
    colors: raw,
    surface,
    fill,
    ink,
    labelInk,
    ...info
  } = await page.evaluate(inspectPage);
  // Keep exact role colors when a large decorative block is almost identical.
  const priority = (c: Swatch) =>
    c.uses.some((s) =>
      [
        "cta background",
        "hero background",
        "body text",
        "cta text",
        "headline",
      ].includes(s),
    )
      ? 3
      : c.uses.some((s) => /brand|primary|accent|secondary/i.test(s))
        ? 2
        : c.area
          ? 1
          : 0;
  raw.sort((a, b) => priority(b) - priority(a) || b.area - a.area);
  const colors: Swatch[] = [];
  for (const sample of raw) {
    const match = colors.find((c) => near(c.hex, sample.hex));
    if (match) {
      match.area += sample.area;
      match.uses = [...new Set([...match.uses, ...sample.uses])].slice(0, 12);
    } else if (colors.length < 24) colors.push(sample);
  }
  const onSurface = readable(surface, ink);
  const options = colors.filter((c) => !near(c.hex, surface));
  const token = (pattern: RegExp) =>
    options.find((c) => c.uses.some((u) => pattern.test(u)))?.hex;
  const colorful = options.filter(
    (c) => Math.max(...rgb(c.hex)) - Math.min(...rgb(c.hex)) > 28,
  );
  const primary =
    (fill && !near(fill, surface) ? fill : undefined) ??
    token(/^--.*(primary|brand)($|[-_]?(color|500|600)$)/i) ??
    token(/^cta text$/) ??
    colorful[0]?.hex ??
    onSurface;
  const accent =
    options.find(
      (c) =>
        !near(c.hex, primary) &&
        c.uses.some((u) => /^--.*(accent|secondary)/i.test(u)),
    )?.hex ??
    colorful.find((c) => !near(c.hex, primary))?.hex ??
    (near(onSurface, primary)
      ? contrast(surface, "#666666") >= 3
        ? "#666666"
        : "#bbbbbb"
      : onSurface);
  const palette: Palette = {
    primary,
    "on-primary": readable(primary, labelInk),
    surface,
    "on-surface": onSurface,
    accent,
  };
  return { ...info, colors: colors.sort((a, b) => b.area - a.area), palette };
}
