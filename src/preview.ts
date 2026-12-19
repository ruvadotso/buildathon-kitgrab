import type { Kit, Metric } from "./types.ts";
export function esc(value: unknown) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export const base = `*{box-sizing:border-box}body{margin:auto;padding:0 5vw 50px;max-width:1580px;color:#20211f;background:#faf9f6;font:16px/1.45 'Helvetica Neue',Arial,sans-serif;overflow-wrap:anywhere}header,.row{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}header{padding:20px 0;border-bottom:1px solid #272820}header b{font-size:26px;letter-spacing:-1.6px}header b:before{content:'';display:inline-block;width:22px;height:20px;transform:skew(-18deg);background:repeating-linear-gradient(90deg,#fb5126 0 5px,transparent 5px 8px);margin-right:9px}small,h2,code,a,summary{font:12px/1.5 'SFMono-Regular',Consolas,monospace;letter-spacing:.02em}small,h2{text-transform:uppercase}h2{margin:0 0 14px;color:#56584f}h1{font-size:clamp(40px,5.5vw,82px);line-height:1;letter-spacing:-.06em;margin:26px 0}a{background:#22231f;color:white;text-decoration:none;padding:11px 17px;border-radius:4px}section{border-top:1px solid #c4c5bd;padding:19px 0;margin-top:24px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:24px}.pair>*{min-width:0}img{display:block;width:100%;height:auto;border:1px solid #0002}p{margin:.45em 0}summary{cursor:pointer;padding:8px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere} @media(max-width:760px){.pair{grid-template-columns:1fr}body{padding:0 4vw 28px}header{gap:8px}header small{order:3;width:100%}}`;
export const policy = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;style-src 'unsafe-inline';base-uri 'none';form-action 'none'">`;
export function preview(
  k: Kit,
  shot: Buffer,
  mode: string,
  metrics: Metric[],
  md: string,
) {
  const p = k.palette,
    t = k.typography;
  const font = (s: string) => s.replace(/[^a-zA-Z0-9 _-]/g, "");
  const swatches = Object.entries(p)
    .map(
      ([key, value]) =>
        `<div><div class="paint" style="background:${value}"></div><span>${key}</span><code>${value.toUpperCase()}</code></div>`,
    )
    .join("");
  return `<!doctype html><html lang="en">${policy}<title>${esc(k.name)} · kitgrab</title><style>${base}
.proof{display:grid;align-content:center;justify-items:start;gap:1.35em;padding:7%;min-height:100%;background:${p.surface};color:${p["on-surface"]};font-family:'${font(t.body.fontFamily)}',sans-serif;border:1px solid #0002}
.proof strong{font: ${t.headline.fontWeight} clamp(30px,4.5vw,76px)/.99 '${font(t.headline.fontFamily)}',serif;letter-spacing:-.045em;text-wrap:balance}.cta{font: ${t.label.fontWeight} 15px '${font(t.label.fontFamily)}',sans-serif;background:${p.primary};color:${p["on-primary"]};padding:12px 20px;border-radius:${k.radius}px}.proof i{height:8px;width:44px;background:${p.accent}}
.colors{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.paint{height:clamp(75px,8vw,128px);border:1px solid #0001;margin-bottom:8px}.colors code{display:block;color:#616259}.colors span{text-transform:capitalize;font-weight:500}.scale{display:flex;gap:14px;align-items:end;flex-wrap:wrap}.scale div{background:#292a25;width:29px;margin-bottom:4px}.face{border-bottom:1px solid #ddd;padding:9px 0}.face span{font-size:24px} @media(max-width:760px){.colors{grid-template-columns:repeat(3,1fr)}.proof{min-height:235px}}
</style><header><b>kitgrab</b><small>${esc(mode)} · DESIGN.md lint passed</small><a href="DESIGN.md" download>↓ DESIGN.md</a></header>
<main><div class="row"><h1>${esc(k.name)}</h1><code>${esc(k.url)}</code></div>
<div class="pair"><div><h2>01 / Source · 1440 × 900</h2><img alt="Captured homepage" src="data:image/jpeg;base64,${shot.toString("base64")}"></div><div style="display:grid;grid-template-rows:auto 1fr"><h2>02 / Applied tokens</h2><div class="proof"><i></i><strong>${esc((k.headline || k.name).slice(0, 78))}</strong><span class="cta">${esc(k.cta || "Explore")}</span></div></div></div>
<section><h2>03 / Palette</h2><div class="colors">${swatches}</div></section>
<div class="pair"><section><h2>04 / Type scale</h2>${Object.entries(t)
    .map(
      ([key, f]) =>
        `<div class="row face"><span style="font-family:'${font(f.fontFamily)}';font-weight:${f.fontWeight}">${esc(f.fontFamily)}</span><code>${key} · ${esc(f.fontSize)} / ${f.fontWeight}</code></div>`,
    )
    .join(
      "",
    )}</section><section><h2>05 / Spacing · px</h2><div class="scale">${k.spacing.map((s) => `<code><div style="height:${Math.min(s, 100)}px"></div>${s}</code>`).join("")}</div><p>Button radius · ${k.radius}px</p><details><summary>Logo reference</summary><code>${esc(k.logo || "None detected")}</code></details></section></div>
<div class="pair"><section><h2>06 / Voice & usage</h2><p>${esc(k.voice)}</p><p>${esc(k.guidance)}</p></section><section><h2>07 / Verification</h2><p>${esc(k.verification)}</p>${metrics.map((m) => `<p><code>${esc(m.stage)} · ${esc(m.backend)} · ${m.totalMs} ms · ${m.status}</code></p>`).join("")}</section></div><details><summary>Read DESIGN.md</summary><pre>${esc(md)}</pre></details></main></html>`;
}
