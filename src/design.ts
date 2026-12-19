import { stringify } from "yaml";
import type { Face, Kit, Palette } from "./types.ts";

// Page text must never start another Markdown block or introduce an @file reference.
function line(value: string): string {
  return typeof value === "string"
    ? value.replace(/[\s\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]+/gu, " ").trim()
    : "";
}

function prose(value: string): string {
  return line(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_[\]{}~!|#]/g, "\\$&");
}

// Keep URLs as literal references. Never embed or fetch a remote asset.
function reference(value?: string, base?: string): string {
  if (!value || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value)) return "";
  const url = URL.parse(value, base);
  if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password)
    return "";
  return "`" + url.href.replaceAll("`", "%60") + "`";
}

function logoReference(value?: string, base?: string): string {
  if (!value?.startsWith("inline SVG:")) return reference(value, base);
  const path = line(value.slice("inline SVG:".length))
    .split(">")
    .map((part) => part.trim());
  if (
    !path.every((part) => /^(?:#[a-zA-Z][\w-]*|[a-zA-Z][\w-]*:nth-child\([1-9]\d*\))$/.test(part))
  )
    return "";
  return "`inline SVG: " + path.join(" > ") + "`";
}

function face(input: Face) {
  const family = line(input.fontFamily);
  const length = /^(?:\d*\.)?\d+(?:px|em|rem)$/;
  const height = line(input.lineHeight);
  const fontSize = line(input.fontSize);
  return {
    fontFamily: /^[\p{L}\p{M}\p{N} ,._'"-]+$/u.test(family) ? family : "system-ui",
    fontSize: length.test(fontSize) ? fontSize : "1rem",
    fontWeight:
      Number.isFinite(input.fontWeight) && input.fontWeight >= 1 && input.fontWeight <= 1000
        ? input.fontWeight
        : 400,
    lineHeight: length.test(height)
      ? height
      : /^(?:\d*\.)?\d+$/.test(height) && Number.isFinite(Number(height))
        ? Number(height)
        : undefined,
  };
}

function pixels(n: number): boolean {
  return Number.isFinite(n) && n >= 0 && !String(n).includes("e");
}

export function design(kit: Kit): string {
  const name = line(kit.name) || "Brand kit";
  const demo = /^demo:(?:field|orbit|press)$/.test(kit.url);
  const source = demo ? "`" + kit.url + "`" : reference(kit.url);
  const logo = logoReference(kit.logo, source && !demo ? kit.url : undefined);
  const colors: Palette = {
    primary: "#000000",
    "on-primary": "#ffffff",
    surface: "#ffffff",
    "on-surface": "#000000",
    accent: "#000000",
  };
  for (const role of Object.keys(colors) as (keyof Palette)[]) {
    const color = line(kit.palette[role]);
    if (/^#[a-f\d]{3}$/i.test(color)) colors[role] = color.replace(/[a-f\d]/gi, "$&$&");
    else if (/^#[a-f\d]{6}$/i.test(color)) colors[role] = color;
  }
  const { headline, body, label } = kit.typography;
  const typography = { headline: face(headline), body: face(body), label: face(label) };
  const steps = [...new Set(kit.spacing.filter(pixels))].sort((a, b) => a - b).map((n) => n + "px");
  const spacing = Object.fromEntries(steps.map((step, i) => ["step-" + (i + 1), step]));
  const rounded = { md: (pixels(kit.radius) ? kit.radius : 0) + "px" };
  const components = {
    "button-primary": {
      backgroundColor: "{colors.primary}",
      textColor: "{colors.on-primary}",
      typography: "{typography.label}",
      rounded: "{rounded.md}",
    },
    "content-panel": {
      backgroundColor: "{colors.surface}",
      textColor: "{colors.on-surface}",
      typography: "{typography.body}",
    },
    "accent-rule": { backgroundColor: "{colors.accent}" },
  };
  const yaml = stringify(
    {
      version: "alpha",
      name,
      colors,
      typography,
      ...(steps.length ? { spacing } : { omitted: ["spacing"] }),
      rounded,
      components,
    },
    { defaultStringType: "QUOTE_DOUBLE", defaultKeyType: "PLAIN", lineWidth: 0 },
  )
    // Preserve YAML values in readers that also render the front matter as Markdown.
    .replace(/[<>`\[]/g, (ch) => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  return (
    [
      "---\n" + yaml + "---",
      "# " + prose(name),
      "## Overview",
      source && "Source page " + source,
      logo
        ? "Logo reference " + logo + ". Preserve its proportions and leave clear space around it."
        : "No logo reference was captured. Use the brand name in text until artwork is available.",
      line(kit.verification) && "**Verification** · " + prose(kit.verification),
      "## Colors",
      `- Pair **on-primary** (${colors["on-primary"]}) with **primary** (${colors.primary}) for the main action.
- Set **on-surface** text (${colors["on-surface"]}) on the **surface** background (${colors.surface}).
- Use **accent** (${colors.accent}) for short rules and small highlights.`,
      "## Typography",
      Object.entries(typography)
        .map(([role, style]) => {
          const leading = style.lineHeight === undefined ? "" : `, line height ${style.lineHeight}`;
          return `- **${role}** · ${prose(style.fontFamily)}, ${style.fontSize}, weight ${style.fontWeight}${leading}`;
        })
        .join("\n"),
      "## Layout",
      steps.length
        ? `Use the spacing scale (${steps.join(", ")}). Keep a label closer to its field than to the next group.`
        : "Keep related controls together and leave more room between sections. No spacing scale was captured.",
      "## Shapes",
      "Use " + rounded.md + " corners for buttons and matching controls.",
      "## Voice & Content Strategy",
      "**Tone** · " +
        (prose(kit.voice) || "Match the wording and capitalization of the source page."),
      line(kit.headline) && "Sample headline · “" + prose(kit.headline) + "”",
      "## Components",
      "Use the label style for the primary button." +
        (line(kit.cta) ? " Sample action · “" + prose(kit.cta) + "”" : "") +
        " Place supporting copy on the content panel in the body style.",
      "## Do's and Don'ts",
      line(kit.guidance) && "**Brand guidance** · " + prose(kit.guidance),
      "Check that regular text reaches 4.5:1 contrast. Avoid relying on color alone to indicate a selection.",
    ]
      .filter(Boolean)
      .join("\n\n") + "\n"
  );
}
