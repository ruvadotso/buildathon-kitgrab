import type { Candidates } from "../../src/types.ts";

const HTML_LIMIT = 768 * 1024;
const CSS_LIMIT = 192 * 1024;
const invalidUrl =
  "Use a public https:// website on port 443 without credentials.";

// Only DNS names, including IDNs as normalized by URL. Reject all IP literals
// (also decimal/octal IPv4 and mapped IPv6). DNS resolution and network-level
// private address enforcement must remain with the public Workers fetch service.
function target(input: string, base?: URL): URL {
  if (input.length > 4096) throw Error(invalidUrl);
  const raw = input.trim();
  if (
    !raw ||
    /[\\\u0000-\u001f\u007f]/.test(raw) ||
    (!base && !/^https:\/\//i.test(raw)) ||
    /^(?:https?:)?\/\/[/?#]/i.test(raw) ||
    /^(?:https?:)?\/\/[^/?#]*@/i.test(raw)
  )
    throw Error(invalidUrl);
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw Error(invalidUrl);
  }
  const host = url.hostname;
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    host.length > 253 ||
    !host.includes(".") ||
    !host
      .split(".")
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
    !/\.[a-z][a-z0-9-]+$/.test(host) ||
    /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|private|test|invalid|example|onion|arpa|nip\.io|sslip\.io|localtest\.me|lvh\.me)$/.test(
      host,
    )
  )
    throw Error(invalidUrl);
  url.hash = "";
  return url;
}

// Count bytes from the decoded stream independent of Content-Length and
// compression. The prefix of even a large document can contain useful data.
async function prefix(
  body: ReadableStream<Uint8Array>,
  limit: number,
  signal: AbortSignal,
) {
  const reader = body.getReader();
  const stop = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", stop, { once: true });
  const bytes = new Uint8Array(limit);
  let length = 0;
  try {
    signal.throwIfAborted();
    while (length < limit) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      const chunk = value.subarray(0, limit - length);
      bytes.set(chunk, length);
      length += chunk.length;
    }
  } finally {
    signal.removeEventListener("abort", stop);
    await reader.cancel().catch(() => {});
  }
  return new TextDecoder().decode(bytes.subarray(0, length));
}

async function download(start: URL, css = false) {
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), css ? 2500 : 6500);
  let url = start;
  try {
    for (let hop = 0; ; hop++) {
      const response = await fetch(url.href, {
        signal,
        redirect: "manual",
        headers: {
          Accept: css ? "text/css" : "text/html, application/xhtml+xml",
        },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const next = response.headers.get("location");
        if (!next || hop >= 3) throw Error("Too many or invalid redirects.");
        url = target(next, url);
        if (css && url.origin !== start.origin) throw Error(invalidUrl);
        continue;
      }
      const type = response.headers
        .get("content-type")
        ?.split(";")[0]
        .trim()
        .toLowerCase();
      const valid = css
        ? type === "text/css"
        : type === "text/html" || type === "application/xhtml+xml";
      if (!response.ok || !response.body || !valid) {
        await response.body?.cancel();
        throw Error("Expected a readable response.");
      }
      return {
        url,
        text: await prefix(response.body, css ? CSS_LIMIT : HTML_LIMIT, signal),
      };
    }
  } catch (err) {
    if (signal.aborted) throw Error("The website took too long to respond.");
    if (err instanceof Error && err.message === invalidUrl) throw err;
    throw Error("Could not read this website. Try a public HTML page.");
  } finally {
    clearTimeout(timer);
  }
}

const entities = new Map(
  Object.entries({
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    rsquo: "’",
    hellip: "…",
  }),
);
function decode(s: string) {
  return s.replace(
    /&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,10});/gi,
    (whole, key: string) => {
      if (!key.startsWith("#")) return entities.get(key.toLowerCase()) ?? whole;
      const n = Number(key.slice(1).replace(/^x/i, "0x"));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    },
  );
}
function clean(s: string, max: number) {
  return s
    .replace(/[\s\p{Cc}\p{Cs}\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/gu, " ")
    .trim()
    .slice(0, max);
}

type Attrs = Record<string, string>;
function attributes(tag: string) {
  const attrs: Attrs = Object.create(null);
  for (const m of tag.matchAll(
    /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
  )) {
    attrs[m[1].toLowerCase()] ??= decode(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

// Scan tags once. Quoted attributes, comments and raw text elements must not
// introduce links, CTAs or CSS into the capture. Never execute page code.
function parse(html: string, url: URL) {
  const meta = new Map<string, string>();
  const sheets = new Set<string>();
  let base: URL | null | undefined;
  let mark: string | undefined, icon: string | undefined;
  const inline = new Uint8Array(CSS_LIMIT);
  let written = 0;
  const paragraphs: string[] = [];
  let title = "",
    headline = "",
    cta = "",
    best = 0;
  let body: Attrs = {},
    heading: Attrs = {},
    button: Attrs = {};
  let current: { tag: string; attrs: Attrs; text: string } | undefined;
  function finish() {
    if (!current) return;
    const { tag, attrs, text } = current;
    current = undefined;
    const label =
      clean(decode(text), 350) || clean(attrs["aria-label"] || "", 80);
    if (!label) return;
    if (tag === "h1") {
      if (!headline) {
        headline = label;
        heading = attrs;
      }
    } else if (tag === "p") {
      if (paragraphs.length < 5 && label.length > 12) paragraphs.push(label);
    } else if (
      label.length <= 80 &&
      !/^(menu|close|skip|accept|reject|cookies?|privacy|sign in|log in)\b/i.test(
        label,
      )
    ) {
      const score =
        (tag === "button" || attrs.role === "button" ? 2 : 0) +
        (/cta|btn|button|primary/i.test(attrs.class ?? "") ? 3 : 0) +
        (/^(get|try|start|join|create|buy|book|shop|learn|explore|sign up|download|contact|request|subscribe|view|discover|order)\b/i.test(
          label,
        )
          ? 4
          : 0);
      if (score > best) {
        best = score;
        cta = label;
        button = attrs;
      }
    }
  }
  const tokens = /<!--|<\/?[a-z][\w:-]*|[^<]+/gi;
  const rest = /(?:[^'"<>]|"[^"]*"|'[^']*')*>/y;
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = tokens.exec(html)) && ++count <= 30000) {
    const token = match[0];
    if (token === "<!--") {
      const end = html.indexOf("-->", tokens.lastIndex);
      if (end < 0) break;
      tokens.lastIndex = end + 3;
      continue;
    }
    if (!token.startsWith("<")) {
      if (current && current.text.length < 1000)
        current.text += token.slice(0, 1000);
      continue;
    }
    rest.lastIndex = tokens.lastIndex;
    const tail = rest.exec(html)?.[0];
    if (!tail) break;
    tokens.lastIndex = rest.lastIndex;
    if (token[1] === "/") {
      if (current?.tag === token.slice(2).toLowerCase()) finish();
      continue;
    }
    const tag = token.slice(1).toLowerCase();
    if (
      /^(script|style|title|template|noscript|svg|textarea|iframe)$/.test(tag)
    ) {
      if (tag === "svg" && tail.endsWith("/>")) continue;
      const close = new RegExp("</" + tag + "\\s*>", "ig");
      close.lastIndex = tokens.lastIndex;
      const end = close.exec(html);
      if (!end) break;
      if (tag === "title" && !title)
        title = clean(decode(html.slice(tokens.lastIndex, end.index)), 350);
      if (tag === "style" && written < CSS_LIMIT) {
        const value = html.slice(tokens.lastIndex, end.index) + "\n";
        written += new TextEncoder().encodeInto(
          value,
          inline.subarray(written),
        ).written;
      }
      tokens.lastIndex = close.lastIndex;
      continue;
    }
    if (tag === "br" && current && current.text.length < 1000)
      current.text += " ";
    if (
      !/^(meta|link|base|body|h1|p|button|a|img)$/.test(tag) ||
      tail.length > 8192
    )
      continue;
    if (tag === "a" && current && /^(h1|p)$/.test(current.tag)) continue;
    const attrs = attributes(tail);
    if (attrs.hidden !== undefined || attrs["aria-hidden"] === "true") continue;
    if (tag === "img" || tag === "link") {
      const isMark =
        tag === "img" &&
        /logo|wordmark/i.test(
          [attrs.alt, attrs.class, attrs.id, attrs.src].join(" "),
        );
      const isIcon =
        tag === "link" &&
        /^(apple-touch-icon|icon|shortcut icon)$/i.test(attrs.rel || "");
      const path = tag === "img" ? attrs.src : attrs.href;
      if ((isMark || isIcon) && path && base !== null)
        try {
          const ref = target(path, base ?? url);
          if (ref.origin === url.origin) {
            ref.search = "";
            if (isMark) mark ??= ref.href;
            else icon ??= ref.href;
          }
        } catch {
          /* optional reference */
        }
      if (tag === "img") continue;
    }
    if (tag === "meta") {
      const key = (attrs.property || attrs.name || "").toLowerCase();
      if (
        /^(og:site_name|application-name|og:title|description|og:description|theme-color)$/.test(
          key,
        ) &&
        attrs.content &&
        !meta.has(key)
      )
        meta.set(key, clean(attrs.content, 400));
    } else if (tag === "base") {
      if (base === undefined && attrs.href) {
        try {
          base = target(attrs.href, url);
        } catch {
          base = null;
        }
      }
    } else if (tag === "link") {
      if (
        base === null ||
        sheets.size >= 2 ||
        !attrs.href ||
        attrs.href.startsWith("#") ||
        !/(?:^|\s)stylesheet(?:\s|$)/i.test(attrs.rel) ||
        attrs.disabled !== undefined ||
        attrs.media === "print"
      )
        continue;
      try {
        const css = target(attrs.href, base ?? url);
        if (css.origin === url.origin && css.href !== url.href)
          sheets.add(css.href);
      } catch {
        /* Ignore invalid optional links. */
      }
    } else if (tag === "body") body = attrs;
    else {
      finish();
      current = { tag, attrs, text: "" };
    }
  }
  finish();
  if (
    !title &&
    !headline &&
    !paragraphs.length &&
    !cta &&
    !meta.size &&
    !written &&
    !sheets.size
  )
    throw Error("No website content found.");
  const name =
    meta.get("og:site_name") ||
    meta.get("application-name") ||
    title.split(/\s+[|:–—-]\s+/)[0] ||
    url.hostname.replace(/^www\./, "");
  const description = meta.get("description") || meta.get("og:description");
  const copy = [...new Set([description, ...paragraphs].filter(Boolean))].join(
    " ",
  );
  return {
    name: clean(name, 90),
    logo: mark ?? icon,
    headline: clean(headline || meta.get("og:title") || title || name, 180),
    copy: clean(copy || headline || meta.get("og:title") || title, 650),
    cta,
    body,
    heading,
    button,
    styles: new TextDecoder().decode(inline.subarray(0, written)),
    sheets,
    theme: meta.get("theme-color"),
  };
}

type Page = ReturnType<typeof parse>;
type Face = Candidates["typography"]["body"];

function color(value = ""): string | undefined {
  const s = value.trim().toLowerCase();
  if (s === "white" || s === "black")
    return s === "white" ? "#ffffff" : "#000000";
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/.exec(s)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? hex.replace(/./g, "$&$&") : hex;
    if (full.length === 6 || full.endsWith("ff")) return "#" + full.slice(0, 6);
  }
  const hsl =
    /^hsla?\(\s*(-?\d{1,5}(?:\.\d+)?)(?:deg)?[,\s]+(\d{1,3}(?:\.\d+)?)%[,\s]+(\d{1,3}(?:\.\d+)?)%\s*(?:[,/]\s*1(?:\.0*)?\s*)?\)/.exec(
      s,
    );
  if (hsl) {
    const h = ((Number(hsl[1]) % 360) + 360) % 360;
    const sat = Math.min(1, Number(hsl[2]) / 100);
    const light = Math.min(1, Number(hsl[3]) / 100);
    const amplitude = sat * Math.min(light, 1 - light);
    const channel = (offset: number) => {
      const k = (offset + h / 30) % 12;
      return Math.round(
        255 * (light - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
      );
    };
    return toHex([channel(0), channel(8), channel(4)]);
  }
  const rgb =
    /^rgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})\s*(?:[,/]\s*1(?:\.0*)?\s*)?\)/.exec(
      s,
    );
  if (rgb && rgb.slice(1).every((v) => Number(v) <= 255))
    return toHex(rgb.slice(1).map(Number));
}
function toHex(rgb: number[]) {
  return "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
}
function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const linear = (byte: number) => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * linear(n >> 16) +
    0.7152 * linear((n >> 8) & 255) +
    0.0722 * linear(n & 255)
  );
}
function readable(fill: string, preferred?: string) {
  const a = luminance(fill) + 0.05;
  if (preferred) {
    const b = luminance(preferred) + 0.05;
    if (Math.max(a, b) >= 4.5 * Math.min(a, b)) return preferred;
  }
  return a / 0.05 > 1.05 / a ? "#000000" : "#ffffff";
}

function face(
  style: Attrs,
  family: string,
  size: string,
  weight: number,
  height: string,
): Face {
  const shorthand =
    /(?:^|\s)(?:(bold|[1-9]00)\s+)?([\d.]+(?:px|r?em)|(?:clamp|min|max)\([^)]+\))(?:\/([\d.]+(?:px|r?em)?))?\s+(.+)$/i.exec(
      style.font || "",
    );
  const stack = clean(style["font-family"] || shorthand?.[4] || "", 150);
  const px = style["font-size"] || shorthand?.[2] || "";
  const leading = style["line-height"] || shorthand?.[3] || "";
  const bold = style["font-weight"] || shorthand?.[1] || "";
  return {
    fontFamily: /^[\p{L}\p{M}\p{N} ,._'"-]+$/u.test(stack) ? stack : family,
    fontSize: /^(?:\d{1,3}|\d{0,3}\.\d{1,4})(px|r?em)$/.test(px) ? px : size,
    fontWeight:
      bold === "bold" ? 700 : /^[1-9]\d{2}$/.test(bold) ? Number(bold) : weight,
    lineHeight: /^(?:\d{1,3}|\d{0,3}\.\d{1,4})(px|r?em)?$/.test(leading)
      ? leading
      : height,
  };
}

function pixels(value: string) {
  const m = /^(\d{0,4}\.?\d{1,4})(px|rem)$/.exec(value);
  return m ? Math.round(Number(m[1]) * (m[2] === "rem" ? 16 : 1)) : 0;
}

// Approximate the three roles from simple selectors and inline declarations.
// Preserve only bounded evidence, never raw CSS or asset URLs.
function infer(page: Page, sheets: string[]) {
  const vars = new Map<string, string>();
  const spaces = new Set<number>();
  const swatches = new Map<string, Set<string>>();
  const roles = [page.body, page.heading, page.button].map((attrs) => ({
    classes: new Set((attrs.class || "").split(/\s+/)),
    id: attrs.id,
    style: Object.create(null) as Attrs,
    rank: new Map<string, number>(),
  }));
  const [body, heading, button] = roles.map((r) => r.style);
  function remember(hex: string | undefined, use: string) {
    if (!hex) return;
    const uses = swatches.get(hex) || new Set<string>();
    if (uses.size < 4) uses.add(use.slice(0, 50));
    if (swatches.size < 128) swatches.set(hex, uses);
  }
  function declarations(block: string, ranks: number[]) {
    for (const declaration of block.split(";", 256)) {
      const i = declaration.indexOf(":");
      if (i < 1 || declaration.length > 600) continue;
      let key = declaration.slice(0, i).trim();
      const value = declaration
        .slice(i + 1)
        .replace(/!important\s*$/i, "")
        .trim();
      if (!value || /url\s*\(/i.test(value)) continue;
      if (/^--[\w-]{1,80}$/.test(key)) {
        if (vars.size < 1024 && !vars.has(key)) vars.set(key, value);
        continue;
      }
      key = key.toLowerCase();
      if (/^(margin|padding|gap)(-|$)/.test(key) && spaces.size < 32) {
        for (const part of value.split(/\s+/, 4)) {
          const n = pixels(part);
          if (n >= 2 && n <= 128) spaces.add(n);
        }
      }
      if (key === "background-color") key = "background";
      if (
        !/^(?:background|color|border-radius|font(?:-family|-size|-weight)?|line-height)$/.test(
          key,
        )
      )
        continue;
      if (key === "background" || key === "color") remember(color(value), key);
      for (let j = 0; j < roles.length; j++) {
        const role = roles[j];
        if (ranks[j] && ranks[j] >= (role.rank.get(key) ?? 0)) {
          role.style[key] = value;
          role.rank.set(key, ranks[j]);
        }
      }
    }
  }
  const css = sheets
    .map((sheet) => sheet.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ""))
    .join("\n");
  let start = 0,
    rules = 0;
  let ranks = [0, 0, 0];
  for (const delimiter of css.matchAll(/[{}]/g)) {
    if (++rules > 12000) break;
    const part = css.slice(start, delimiter.index);
    start = delimiter.index + 1;
    if (delimiter[0] === "}") {
      declarations(part, ranks);
      ranks = [0, 0, 0];
      continue;
    }
    ranks = [0, 0, 0];
    for (const group of part
      .slice(Math.max(part.lastIndexOf(";") + 1, part.length - 600))
      .split(",", 24)) {
      const selector =
        group
          .trim()
          .split(/[\s>+~]+/)
          .pop() || "";
      if (!selector || /:(?!root)|\[/.test(selector)) continue;
      if (/^(body|html|:root|\*)$/i.test(selector))
        ranks[0] = Math.max(ranks[0], selector === "body" ? 2 : 1);
      if (/^h1\b/i.test(selector)) ranks[1] = Math.max(ranks[1], 2);
      if (/^(button\b|\.(btn|cta|button)(?:[-_]?primary)?$)/i.test(selector))
        ranks[2] = Math.max(ranks[2], 2);
      for (const match of selector.matchAll(/([.#])([\w-]+)/g)) {
        roles.forEach((role, j) => {
          if (
            match[1] === "#" ? role.id === match[2] : role.classes.has(match[2])
          )
            ranks[j] = 3;
        });
      }
    }
  }
  declarations(page.body.style || "", [4, 0, 0]);
  declarations(page.heading.style || "", [0, 4, 0]);
  declarations(page.button.style || "", [0, 0, 4]);
  function resolve(value: string) {
    const hsl = /^hsl\(\s*(var\(.+\))\s*\)$/i.exec(value);
    if (hsl) value = hsl[1];
    for (let i = 0; i < 6; i++) {
      const ref = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(value);
      if (!ref) break;
      value = vars.get(ref[1]) ?? ref[2] ?? "";
    }
    return hsl ? "hsl(" + value + ")" : value;
  }
  for (const role of roles)
    for (const key of Object.keys(role.style))
      role.style[key] = resolve(role.style[key]);
  const tokens = new Map<string, string>();
  for (const [key, value] of vars) {
    const hex = color(resolve(value));
    if (hex) {
      tokens.set(key, hex);
      remember(hex, key);
    }
  }
  const token = (pattern: RegExp) => {
    for (const [key, hex] of tokens) if (pattern.test(key)) return hex;
  };
  const surface =
    color(body.background) || token(/-(surface|background|bg)$/i) || "#ffffff";
  const ink = readable(
    surface,
    color(body.color) || token(/-(text|foreground|ink|fg)$/i),
  );
  const theme = color(page.theme);
  const fill = color(button.background);
  const colorful = [...swatches.keys()].filter((hex) => {
    const n = parseInt(hex.slice(1), 16);
    const rgb = [n >> 16, (n >> 8) & 255, n & 255];
    return Math.max(...rgb) - Math.min(...rgb) > 28;
  });
  const primary =
    [
      fill,
      token(/-(primary|brand)(-(color|500|600))?$/i),
      theme,
      ...colorful,
    ].find((hex) => hex && hex !== surface) || ink;
  const accent =
    [
      token(/-(accent|secondary)(-(color|500|600))?$/i),
      theme,
      ...colorful,
    ].find((hex) => hex && hex !== surface && hex !== primary) || ink;
  const palette = {
    primary,
    "on-primary": readable(primary, color(button.color)),
    surface,
    "on-surface": ink,
    accent,
  };
  const colors = [...new Set([...Object.values(palette), ...swatches.keys()])]
    .slice(0, 16)
    .map((hex) => ({
      hex,
      area: 0,
      uses: [
        ...Object.entries(palette)
          .filter(([, value]) => value === hex)
          .map(([role]) => role),
        ...(swatches.get(hex) ?? []),
      ],
    }));
  const base = face(body, "system-ui, sans-serif", "16px", 400, "1.5");
  return {
    colors,
    palette,
    typography: {
      body: base,
      headline: face(heading, base.fontFamily, "48px", 700, "1.1"),
      label: face(button, base.fontFamily, "16px", 600, "1.25"),
    },
    radius: Math.min(999, pixels(button["border-radius"] || "")),
    spacing: [...spaces].sort((a, b) => a - b).slice(0, 10),
  };
}

export async function site(raw: string): Promise<Candidates> {
  const { url, text } = await download(target(raw));
  const page = parse(text, url);
  const external = await Promise.all(
    [...page.sheets].map(async (href) => {
      try {
        return (await download(target(href), true)).text;
      } catch {
        return "";
      }
    }),
  );
  // Redirect query strings can carry identifiers. Don't export them.
  url.search = "";
  return {
    url: url.href,
    name: page.name,
    logo: page.logo,
    headline: page.headline,
    copy: page.copy,
    cta: page.cta,
    ...infer(page, [...external, page.styles]),
  };
}
