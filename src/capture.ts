import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { extract } from "./extract.ts";

export async function permitted(raw: string) {
  try {
    const url = new URL(raw);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.port
    )
      return false;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const ips = await lookup(host, { all: true });
    return (
      ips.length > 0 &&
      ips.every(({ address }) => ipaddr.process(address).range() === "unicast")
    );
  } catch {
    return false;
  }
}
export async function capture(input: string) {
  const sample = /^demo:(field|orbit|press)$/.exec(input)?.[1];
  if (!sample && !(await permitted(input)))
    throw Error("Use a public https:// URL on a standard port, or demo:field.");
  const env = Object.fromEntries(
    [
      "HOME",
      "PATH",
      "TMPDIR",
      "TEMP",
      "SystemRoot",
      "LOCALAPPDATA",
      "LANG",
    ].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : [])),
  );
  const browser = await chromium
    .launch({ env, channel: "chrome", chromiumSandbox: true })
    .catch(() => chromium.launch({ env, chromiumSandbox: true }))
    .catch(() => {
      throw Error(
        "Chrome unavailable. Run npx playwright install chromium and check sandbox support.",
      );
    });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
      acceptDownloads: false,
      reducedMotion: "reduce",
    });
    await context.routeWebSocket("**/*", (ws) => ws.close());
    await context.route("**/*", async (route) => {
      const req = route.request();
      if (
        sample ||
        req.method() !== "GET" ||
        ["media", "eventsource"].includes(req.resourceType()) ||
        !(await permitted(req.url()))
      )
        return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    if (sample) {
      await page.setContent(
        await readFile(
          new URL("../fixtures/" + sample + ".html", import.meta.url),
          "utf8",
        ),
      );
    } else {
      const res = await page
        .goto(input, { waitUntil: "domcontentloaded", timeout: 25000 })
        .catch(() => {
          throw Error(
            "Unable to load the site. Check the address or use demo:field.",
          );
        });
      if (
        !res?.ok() ||
        !res.headers()["content-type"]?.includes("html") ||
        !(await permitted(page.url()))
      )
        throw Error("Expected a public HTML page. HTTP " + res?.status());
      await page.waitForLoadState("load", { timeout: 4500 }).catch(() => {});
    }
    await page.evaluate(() =>
      Promise.race([
        document.fonts.ready.then(() => true),
        new Promise((r) => setTimeout(r, 2000)),
      ]),
    );
    const candidates = await extract(page);
    if (sample) candidates.url = input;
    else {
      const u = new URL(page.url());
      candidates.url = u.origin + u.pathname;
    }
    if (
      !candidates.copy ||
      /^(just a moment|access denied|checking your browser|verify you are human)/i.test(
        candidates.copy.trim(),
      )
    )
      throw Error("No usable page copy. Try another site.");
    const shot = await page.screenshot({
      type: "jpeg",
      quality: 88,
      animations: "disabled",
    });
    return { candidates, shot };
  } finally {
    await browser.close();
  }
}
