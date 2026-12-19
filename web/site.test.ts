import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { site } from "./src/site.ts";

const home = "https://shop.example.com/";
const html = (s: string) =>
  new Response(s, { headers: { "Content-Type": "text/html; charset=utf-8" } });
const css = (s: string) =>
  new Response(s, { headers: { "Content-Type": "text/css" } });
const redirect = (location: string) =>
  new Response(null, { status: 302, headers: { location } });
function intercept(
  t: TestContext,
  reply: (url: string, signal: AbortSignal) => Response | Promise<Response>,
) {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.redirect, "manual");
    assert.ok(init.signal);
    assert.deepEqual(Object.keys(init.headers!), ["Accept"]);
    return reply(url, init.signal);
  });
  return calls;
}

test("rejects unsafe and ambiguous URLs before issuing a request", async (t) => {
  const calls = intercept(t, () => html("unexpected"));
  for (const url of [
    "file:///tmp/foo",
    "http://example.com",
    "https:example.com",
    "//example.com",
    "https:///example.com",
    "https://@example.com",
    "https://a:b@example.com",
    "https://example.com:8443",
    "https://example.com\\@example.org",
    "https://localhost",
    "https://foo.localhost",
    "https://a.local",
    "https://metadata.google.internal",
    "https://example.com.",
    "https://127.1",
    "https://0x7f000001",
    "https://2130706433",
    "https://0177.0.0.1",
    "https://%31%32%37.0.0.1",
    "https://169.254.169.254",
    "https://10.1.1.2",
    "https://[::ffff:192.168.0.1]",
    "https://[::1]",
    "https://[fc00::1]",
    "https://127.0.0.1.nip.io",
  ]) {
    await assert.rejects(site(url), /public https/, url);
  }
  assert.deepEqual(calls, []);
});

test("validates every redirect, including scheme-relative and intermediate hops", async (t) => {
  let location = "";
  const calls = intercept(t, (url) =>
    redirect(url === home ? "next" : location),
  );
  for (location of [
    "//127.0.0.1/path",
    "http://example.com",
    "https://user@example.com/",
    "https://example.com:8080/",
  ]) {
    await assert.rejects(site(home), /public https/);
    assert.deepEqual(calls.splice(0), [home, home + "next"]);
  }
  location = home;
  await assert.rejects(site(home));
  assert.equal(calls.length, 4);
});

test("follows a public redirect, caps distinct same-origin styles, and extracts roles and copy", async (t) => {
  const page = "https://www.example.com/path/";
  const calls = intercept(t, (url) => {
    if (url === home) return redirect(page + "?ref=header#top");
    if (url === page + "?ref=header")
      return html(
        [
          '<title>Old title</title><meta content="Ink &amp; Co" property="og:site_name">',
          '<meta name=description content="Small &gt; large.">',
          '<script>"<link rel=stylesheet href=/evil><h1>no</h1>"</script>',
          '<!-- <link rel=stylesheet href=/comment> --><link href="/img" rel=icon>',
          '<link rel=stylesheet href="//assets.example.com/x.css"><link rel=stylesheet href="https://127.1/">',
          '<link href="a.css?x=1&amp;y=2" rel="stylesheet"><link rel=stylesheet href="a.css?x=1&amp;y=2#skip">',
          '<link rel=stylesheet href="/b.css"><link rel=stylesheet href="/c.css">',
          "<style>:root {--ink:#123;--accent:#f84;--action: var(--ink)} h1{font:700 3rem/1.2 Georgia, serif}</style>",
          '<body><button>Menu</button><a href="/">Home</a><h1>Paper<br>for <em>you</em>&#33;</h1>',
          '<p>Choose your paper &amp; ink.</p><a class="hero-action" href="/checkout">Shop <span>now</span></a>',
          '<img src="/photo.jpg"><iframe src="/frame"></iframe>',
        ].join(""),
      );
    if (url === page + "a.css?x=1&y=2")
      return css(
        "@import '/extra.css';body{background:#fed;color:var(--ink);font-family:'Mono', monospace} .hero-action{background:var(--action);color:rgb(255 255 255);border-radius:.75rem;padding:8px 24px}",
      );
    return redirect("https://other.example.com/external.css");
  });
  const info = await site(home);
  assert.deepEqual(calls, [
    home,
    page + "?ref=header",
    page + "a.css?x=1&y=2",
    "https://www.example.com/b.css",
  ]);
  assert.equal(info.url, page);
  assert.equal(info.name, "Ink & Co");
  assert.equal(info.headline, "Paper for you!");
  assert.equal(info.copy, "Small > large. Choose your paper & ink.");
  assert.equal(info.cta, "Shop now");
  assert.deepEqual(info.palette, {
    primary: "#112233",
    "on-primary": "#ffffff",
    surface: "#ffeedd",
    "on-surface": "#112233",
    accent: "#ff8844",
  });
  assert.equal(info.typography.body.fontFamily, "'Mono', monospace");
  assert.deepEqual(info.typography.headline, {
    fontSize: "3rem",
    fontFamily: "Georgia, serif",
    fontWeight: 700,
    lineHeight: "1.2",
  });
  assert.equal(info.radius, 12);
  assert.deepEqual(info.spacing, [8, 24]);
});

test("inline declarations win, unsuitable foregrounds are replaced, and labels stay bounded", async (t) => {
  intercept(t, () =>
    html(
      '<title>Studio | About</title><style>button{background: #abc}body{color:#eee}</style><body style="background: white; font-family: url(x)"><h1>' +
        "A".repeat(400) +
        '</h1><button style="background: rgb(119,119,119); color:#888" aria-label="Book now"></button>',
    ),
  );
  const info = await site(home);
  assert.equal(info.name, "Studio");
  assert.equal(info.headline.length, 180);
  assert.equal(info.cta, "Book now");
  assert.equal(info.palette.surface, "#ffffff");
  assert.equal(info.palette.primary, "#777777");
  assert.equal(info.palette["on-primary"], "#000000");
  assert.equal(info.palette["on-surface"], "#000000");
  assert.doesNotMatch(info.typography.body.fontFamily, /url/);
});

test("CSS failures and cycles do not prevent metadata fallback", async (t) => {
  const calls = intercept(t, (url) => {
    if (url === home)
      return html(
        '<meta name=theme-color content=#354><meta property="og:title" content="Open daily"><link rel=stylesheet href=/a><link rel=stylesheet href=/b><style>:root{--a:var(--b);--b:var(--a)}button{background:var(--a)}</style>',
      );
    if (url.endsWith("/a")) return html("body {background:#def}");
    throw Error("unavailable");
  });
  const info = await site(home);
  assert.equal(calls.length, 3);
  assert.equal(info.name, "shop.example.com");
  assert.equal(info.headline, "Open daily");
  assert.equal(info.palette.primary, "#335544");
  assert.equal(info.palette.surface, "#ffffff");
});

test("limits actual bytes and cancels oversized HTML and CSS streams", async (t) => {
  let cancelled = 0;
  const calls = intercept(t, (url) => {
    const doc = url === home;
    const start = doc
      ? '<title>First</title><link rel=stylesheet href="/style.css">'
      : "body{color:#111}";
    const end = doc
      ? '<h1>Past the cap</h1><link rel=stylesheet href="/late.css">'
      : "body{background:#ffaabb}";
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(start));
          controller.enqueue(
            new TextEncoder().encode("é".repeat((doc ? 384 : 96) * 1024) + end),
          );
        },
        cancel() {
          cancelled++;
        },
      }),
      {
        headers: {
          "Content-Type": doc ? "text/html" : "text/css",
          "Content-Length": "4",
        },
      },
    );
  });
  const info = await site(home);
  assert.equal(info.headline, "First");
  assert.equal(info.palette.surface, "#ffffff");
  assert.equal(info.palette["on-surface"], "#111111");
  assert.equal(cancelled, 2);
  assert.deepEqual(calls, [home, home + "style.css"]);
});

test("rejects non-HTML documents and failed responses", async (t) => {
  const replies = [
    new Response("oops", {
      status: 403,
      headers: { "Content-Type": "text/html" },
    }),
    css("body {}"),
    new Response(null, { status: 204 }),
  ];
  intercept(t, () => replies.shift()!);
  while (replies.length) await assert.rejects(site(home), /public HTML/);
});

test("aborts a stalled request without a real delay", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  intercept(
    t,
    (_, signal) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      ),
  );
  const result = site(home);
  t.mock.timers.tick(7000);
  await assert.rejects(result, /too long/);
});

test("the deadline still applies after the server sends headers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let markReading!: () => void;
  const reading = new Promise<void>((resolve) => {
    markReading = resolve;
  });
  let cancelled = false;
  intercept(
    t,
    () =>
      new Response(
        new ReadableStream(
          {
            pull() {
              markReading();
            },
            cancel() {
              cancelled = true;
            },
          },
          { highWaterMark: 0 },
        ),
        { headers: { "Content-Type": "text/html" } },
      ),
  );
  const result = site(home);
  await reading;
  t.mock.timers.tick(7000);
  await assert.rejects(result, /too long/);
  assert.equal(cancelled, true);
});

test("resolves a base URL before enforcing the final page origin", async (t) => {
  const calls = intercept(t, (url) =>
    url === home
      ? html(
          '<base href="https://cdn.example.com/assets/"><link rel=stylesheet href="remote.css"><link rel=stylesheet href="https://shop.example.com/own.css"><h1><a href="/">Hello</a> world</h1>',
        )
      : css("body{background-color:#fdfdfd}"),
  );
  const info = await site(home);
  assert.deepEqual(calls, [home, home + "own.css"]);
  assert.equal(info.palette.surface, "#fdfdfd");
  assert.equal(info.headline, "Hello world");
});

test("limits combined inline CSS by byte count without losing later page text", async (t) => {
  intercept(t, () =>
    html(
      "<style>body{background:#abc}/*" +
        "ü".repeat(100000) +
        "*/</style><style>body{background:#fff}</style><h1>Late headline</h1>",
    ),
  );
  const info = await site(home);
  assert.equal(info.palette.surface, "#aabbcc");
  assert.equal(info.headline, "Late headline");
});

test("understands HSL tokens and ignores transparent fills", async (t) => {
  intercept(t, () =>
    html(
      "<style>:root{--brand: 210 100% 40%; --accent: hsl(30,100%,50%)}body{background: #2220}button{background: hsl(var(--brand));color:white}</style><button>Start today</button>",
    ),
  );
  const { palette } = await site(home);
  assert.equal(palette.surface, "#ffffff");
  assert.equal(palette.primary, "#0066cc");
  assert.equal(palette["on-primary"], "#ffffff");
  assert.equal(palette.accent, "#ff8000");
});

test("prefers a logo reference over a favicon and removes URL parameters", async (t) => {
  const calls = intercept(t, () =>
    html(
      '<title>Garden</title><link rel="icon" href="/fav.ico"><img alt="Logo" src="/mark.svg?v=1#id">',
    ),
  );
  assert.equal((await site(home)).logo, home + "mark.svg");
  assert.equal(calls.length, 1);
});
