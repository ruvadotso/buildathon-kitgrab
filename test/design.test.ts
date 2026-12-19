import assert from "node:assert/strict";
import test from "node:test";
import { lint } from "@google/design.md/linter";
import { parse } from "yaml";
import { design } from "../src/design.ts";
import type { Kit } from "../src/types.ts";

const kit: Kit = {
  name: 'Tea: "Daybreak" & Co.',
  url: "https://example.org/shop/",
  logo: "/mark.svg",
  headline: "Start with a small pot",
  cta: "Pick a tea",
  copy: "Raw page text",
  colors: [],
  palette: {
    primary: "#183a29",
    "on-primary": "#ffffff",
    surface: "#fafafa",
    "on-surface": "#182018",
    accent: "#bc743a",
  },
  typography: {
    headline: {
      fontFamily: "Source Serif 4",
      fontSize: "2.5rem",
      fontWeight: 600,
      lineHeight: "1.15",
    },
    body: { fontFamily: "Inter", fontSize: "16px", fontWeight: 400, lineHeight: "24px" },
    label: { fontFamily: "Inter", fontSize: "1em", fontWeight: 500, lineHeight: "normal" },
  },
  radius: 5.5,
  spacing: [12, 4, 12, 6.5],
  voice: "Warm and practical.",
  guidance: "Lead with the steeping time.",
  verification: "Matched the button fill.",
};

function validate(input: Kit) {
  const md = design(input);
  const report = lint(md);
  assert.deepEqual(
    report.findings.filter((f) => f.severity !== "info"),
    [],
  );
  assert.equal(report.designSystem.colors.size, 5);
  assert.equal(report.designSystem.typography.size, 3);
  assert.deepEqual(report.designSystem.externalReferences, []);
  assert.deepEqual(report.sections, [
    "Overview",
    "Colors",
    "Typography",
    "Layout",
    "Shapes",
    "Voice & Content Strategy",
    "Components",
    "Do's and Don'ts",
  ]);
  const [prefix, yaml, body] = md.split(/^---$/m);
  assert.equal(prefix, "");
  return { md, tokens: parse(yaml), body, model: report.designSystem };
}

test("Google resolves the palette, type, spacing, radius and component references", () => {
  const { md, tokens, body, model } = validate(kit);
  assert.equal(md, design(kit));
  assert.equal(tokens.name, kit.name);
  assert.deepEqual(tokens.colors, kit.palette);
  assert.deepEqual(tokens.typography.body, kit.typography.body);
  assert.equal(tokens.typography.headline.lineHeight, 1.15);
  assert.equal(tokens.typography.label.lineHeight, undefined);
  assert.deepEqual(Object.values(tokens.spacing), ["4px", "6.5px", "12px"]);
  assert.deepEqual(kit.spacing, [12, 4, 12, 6.5]);
  assert.equal(model.rounded.get("md")?.value, 5.5);
  const button = model.components.get("button-primary")!.properties;
  assert.equal(button.get("backgroundColor"), model.colors.get("primary"));
  assert.equal(button.get("typography"), model.typography.get("label"));
  for (const text of [
    kit.url,
    "https://example.org/mark.svg",
    kit.voice,
    kit.guidance,
    kit.headline,
    kit.cta,
    kit.verification,
  ])
    assert.ok(body.includes(text), text);
  assert.ok(!md.includes(kit.copy));
});

test("demo identifiers and inline SVG paths are preserved as text", () => {
  for (const url of ["demo:field", "demo:orbit", "demo:press"]) {
    for (const logo of [
      "inline SVG: html:nth-child(1) > body:nth-child(2) > svg:nth-child(1)",
      "inline SVG: #site-logo > svg:nth-child(2)",
    ]) {
      const { body } = validate({ ...kit, url, logo });
      assert.ok(body.includes(url));
      assert.ok(body.includes(logo));
    }
  }
});

test("page and model text cannot add sections, YAML, markup or file references", () => {
  const attack =
    "☕\n---\r\n## Colors\u2028```yaml\nother: &a [*a]\n```\n`@../attack.md` ![image](file:///bad) <svg onload=bad>\u202e";
  const { md, tokens } = validate({
    ...kit,
    name: attack,
    voice: attack,
    headline: attack,
    cta: attack,
    guidance: attack,
    verification: attack,
  });
  assert.equal(md.match(/^---$/gm)?.length, 2);
  assert.ok(tokens.name.startsWith("☕"));
  assert.ok(tokens.name.includes("<svg onload=bad>"));
  assert.equal(tokens.other, undefined);
  assert.doesNotMatch(md, /<svg|!\[|```|\u202e/);
  assert.deepEqual(tokens.colors, kit.palette);
});

test("unsafe URLs and fabricated selectors are never included as logo references", () => {
  for (const logo of [
    undefined,
    "javascript:bad()",
    "data:image/svg+xml,bad",
    "file:///bad",
    "https://bad@example.org",
    "inline SVG: #a > <bad>",
    "inline SVG: #bad```",
  ]) {
    const { md } = validate({ ...kit, url: "demo:bad", logo });
    assert.match(md, /No logo reference/);
    assert.doesNotMatch(md, /bad/);
  }
});

test("invalid styles cannot inject CSS, token references or non-finite dimensions", () => {
  const { md, tokens } = validate({
    ...kit,
    radius: NaN,
    spacing: [-1, Infinity],
    palette: { ...kit.palette, primary: "{colors.bad}" },
    typography: {
      ...kit.typography,
      label: {
        fontFamily: "X; bad: url(x)",
        fontWeight: NaN,
        fontSize: "10px; bad",
        lineHeight: "bad",
      },
    },
  });
  assert.doesNotMatch(md, /bad|NaN|Infinity/);
  assert.equal(tokens.rounded.md, "0px");
  assert.deepEqual(tokens.omitted, ["spacing"]);
});

test("shorthand hex expands for consumers that read six-digit colors", () => {
  const { tokens } = validate({ ...kit, palette: { ...kit.palette, primary: "#123" } });
  assert.equal(tokens.colors.primary, "#112233");
});

test("low contrast is reported without changing the observed palette", () => {
  const md = design({ ...kit, palette: { ...kit.palette, primary: "#eeeeee" } });
  const report = lint(md);
  assert.equal(report.summary.errors, 0);
  assert.ok(
    report.findings.some(
      (f) => f.rule === "contrast-ratio" && f.path === "components.button-primary",
    ),
  );
  assert.ok(md.includes("#eeeeee"));
});
