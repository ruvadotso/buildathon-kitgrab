import { design } from "../../src/design.ts";
import type { Kit } from "../../src/types.ts";
import { inspect } from "./inspect.ts";
import samples from "../samples.json";
const $ = <T extends HTMLElement = HTMLElement>(q: string) =>
  document.querySelector<T>(q)!;
const label = (q: string, v: string) => ($(q).textContent = v);
const make = (tag: string, s = "") => {
  const e = document.createElement(tag);
  e.textContent = s;
  return e;
};
const form = $<HTMLFormElement>("#grab"),
  input = $<HTMLInputElement>("form input"),
  poster = $<HTMLImageElement>("#poster"),
  download = $<HTMLAnchorElement>("#download");
let kit: Kit,
  md = "",
  file: File | undefined,
  version = 0;
type Box = { x: number; y: number; width: number; height: number };
const sampleUrl = (name: string) => location.origin + "/sites/" + name;
function show(k: Kit, mode: string, sample?: string) {
  kit = k;
  md = design(k);
  label("pre", md);
  label("#name", k.name);
  label("#mode", mode);
  label("#notice", "");
  if (download.href) URL.revokeObjectURL(download.href);
  download.href = URL.createObjectURL(
    new Blob([md], { type: "text/markdown" }),
  );
  const img = $<HTMLImageElement>("#shot");
  img.hidden = !sample;
  $("#textSource").hidden = !!sample;
  if (sample) img.src = "/" + sample + ".webp";
  else {
    label("#textSource p", k.headline || k.name);
    label("#textSource small", new URL(k.url).hostname);
  }
  const p = k.palette,
    t = k.typography;
  const proof = $("#proof"),
    title = $("#proof strong"),
    cta = $("#proof span");
  proof.style.backgroundColor = p.surface;
  proof.style.color = p["on-surface"];
  $("#proof i").style.backgroundColor = p.accent;
  title.textContent = (k.headline || k.name).slice(0, 84);
  title.style.fontFamily = t.headline.fontFamily;
  title.style.fontWeight = String(t.headline.fontWeight);
  cta.textContent = k.cta || "Explore";
  Object.assign(cta.style, {
    backgroundColor: p.primary,
    color: p["on-primary"],
    borderRadius: k.radius + "px",
    fontFamily: t.label.fontFamily,
    fontWeight: String(t.label.fontWeight),
  });
  $(".palette").replaceChildren(
    ...Object.entries(p).map(([role, hex]) => {
      const b = make("button"),
        i = make("i");
      i.style.backgroundColor = hex;
      b.append(i, role, make("code", hex.toUpperCase()));
      b.title = "Copy " + hex;
      b.onclick = () => copy(hex, b.lastElementChild!);
      return b;
    }),
  );
  $("#type").replaceChildren(
    ...Object.entries(t).map(([role, f]) => {
      const div = make("div");
      div.className = "bar";
      const name = make("span", f.fontFamily);
      name.style.fontFamily = f.fontFamily;
      div.append(
        name,
        make("code", role + " · " + f.fontSize + " / " + f.fontWeight),
      );
      return div;
    }),
  );
  label("#voice", k.voice);
  label("#guide", k.guidance);
  label("#verify", k.verification);
  label(
    "#spacing",
    k.spacing.join("  /  ") + "  ·  " + k.radius + "px corners",
  );
  $("#result").hidden = true;
  file = undefined;
  version++;
}
async function copy(value: string, el: Element) {
  const old = el.textContent;
  try {
    await navigator.clipboard.writeText(value);
    el.textContent = "Copied";
  } catch {
    el.textContent = "Copy unavailable";
  }
  setTimeout(() => (el.textContent = old), 1300);
}
$("#copy").onclick = () => copy(md, $("#copy"));
function local(name: keyof typeof samples) {
  input.value = sampleUrl(name);
  show(
    { ...samples[name], url: input.value },
    "Example · captured in Chrome",
    name,
  );
}
local("field");
document
  .querySelectorAll<HTMLButtonElement>("[data-site]")
  .forEach(
    (b) => (b.onclick = () => local(b.dataset.site as keyof typeof samples)),
  );
form.onsubmit = async (e) => {
  e.preventDefault();
  let url = input.value.trim();
  if (!url.includes("://")) url = "https://" + url;
  const submit = $<HTMLButtonElement>("form button");
  submit.disabled = true;
  const id = ++version;
  label("#notice", "Reading the page and assembling the kit…");
  try {
    const r = await fetch("/api/grab", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        local: !$<HTMLInputElement>("#live").checked,
      }),
      signal: AbortSignal.timeout(41000),
    });
    const d = await r.json();
    if (id !== version) return;
    if (!r.ok) {
      label(
        "#notice",
        d.error || "Could not read the page. Try a different website.",
      );
      return;
    }
    show(
      d.kit,
      d.mode +
        (d.backend
          ? " · " + d.backend + " · " + (d.totalMs / 1000).toFixed(2) + " s"
          : ""),
      d.sample,
    );
  } catch {
    if (id === version)
      label(
        "#notice",
        "Could not finish this request. Try one of the example pages.",
      );
  } finally {
    submit.disabled = false;
  }
};
function draw(box?: Box) {
  const el = $("#box");
  el.hidden = !box;
  if (box)
    Object.assign(el.style, {
      left: box.x * 100 + "%",
      top: box.y * 100 + "%",
      width: box.width * 100 + "%",
      height: box.height * 100 + "%",
    });
}
let reviewId = 0;
async function review(box?: Box) {
  if (!file) return;
  const id = ++reviewId,
    v = version;
  draw(box);
  $("#result").hidden = false;
  label("#rows", "Checking image…");
  try {
    const rows = await inspect(file, Object.values(kit.palette), box);
    if (id !== reviewId || v !== version) return;
    $("#rows").replaceChildren(
      ...rows.map((r) => {
        const el = make("article"),
          bar = make("div"),
          badge = make(
            "small",
            r.pass === null ? "Unscored" : r.pass ? "Pass" : "Fail",
          );
        badge.style.color =
          r.pass === false ? "#ae280d" : r.pass ? "#006447" : "#555";
        bar.className = "bar";
        bar.append(make("strong", r.name), badge);
        el.append(bar, make("p", r.evidence));
        if (r.fix) el.append(make("p", r.fix));
        return el;
      }),
    );
  } catch {
    if (v === version)
      label("#rows", "Use a valid PNG, JPEG or WebP up to 25 megapixels.");
  }
}
function load(f: File, box?: Box) {
  file = f;
  if (poster.src) URL.revokeObjectURL(poster.src);
  poster.src = URL.createObjectURL(f);
  void review(box);
}
const picker = $<HTMLInputElement>("#image");
picker.onchange = () => {
  if (picker.files?.[0]) load(picker.files[0]);
  picker.value = "";
};
$("label[for=image]").onkeydown = (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    picker.click();
  }
};
document.querySelectorAll<HTMLButtonElement>("[data-poster]").forEach(
  (b) =>
    (b.onclick = async () => {
      const f = await fetch("/" + b.dataset.poster + "-5.png");
      const blob = await f.blob();
      local("field");
      load(new File([blob], "poster.png", { type: "image/png" }), {
        x: 0.053,
        y: 0.32,
        width: 0.51,
        height: 0.17,
      });
      $("#review").scrollIntoView();
    }),
);
const figure = $("figure");
let start: number[] | undefined;
function point(e: PointerEvent) {
  const rect = poster.getBoundingClientRect();
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  return [
    clamp((e.clientX - rect.left) / rect.width),
    clamp((e.clientY - rect.top) / rect.height),
  ];
}
function selection(e: PointerEvent) {
  const [x, y] = point(e),
    [u, v] = start!;
  return {
    x: Math.min(x, u),
    y: Math.min(y, v),
    width: Math.abs(x - u),
    height: Math.abs(y - v),
  };
}
figure.onpointerdown = (e) => {
  start = point(e);
  figure.setPointerCapture(e.pointerId);
};
figure.onpointermove = (e) => {
  if (start) draw(selection(e));
};
figure.onpointerup = (e) => {
  if (start) {
    const b = selection(e);
    start = undefined;
    void review(b.width > 0.01 && b.height > 0.01 ? b : undefined);
  }
};
figure.onpointercancel = () => {
  start = undefined;
  void review();
};
