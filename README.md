# kitgrab

A design team can give a coding agent a URL, hand off a **DESIGN.md** brand kit, then check a campaign graphic against the same file. The HTML preview puts the original page next to a new type and button specimen so a reviewer can spot a bad match before using the kit.

![Fieldwork page and its extracted brand specimen](examples/field/preview.png)

## [Try the live app](https://kitgrab.getstarted.workers.dev)

Paste a public HTTPS homepage or select one of the original examples. Grab the kit and download DESIGN.md. In **Check a design**, compare the faulty and corrected posters, or choose your own image and drag over text to estimate contrast. Images for these three checks stay in your browser.

The Worker samples HTML and up to two same-origin stylesheets. It estimates styles without running page JavaScript. Complex sites may need the Chrome CLI below. The three bundled examples use real Chrome captures. When Nexus is enabled and available it receives page evidence for writing guidance. A recorded result is marked as such. Otherwise extraction continues with styles alone. The browser builds the file with the CLI writer. Use the CLI linter command below for independent validation.

For development use `npm run dev` or `npm run build` with the Cloudflare CLI. The Worker accepts an optional `NEXUS_PASS` secret, never a client-side key. A SQLite-backed Durable Object reserves each inference before dispatch. The public demo stops requesting inference at 23:59 UTC on December 23, 2026.

## Try it locally

Use a patched Node.js 22.24+, 24.24+ or 26.15.1+ and npm. Chrome with a working browser sandbox is sufficient. If Chrome is absent, run `npx playwright install chromium` after installing packages.

~~~sh
npm ci
npm run rehearse
~~~

Open `out/field/preview.html` and `out/review/report.html` from your local checkout. The rehearsal captures an original botanical workshop page, renders ten test posters, checks their planted faults and reviews a poster with a purple flower and faint headline. It runs offline after setup. See the [sample kit](examples/field/DESIGN.md) and [sample report](examples/field/report.json) on GitHub.

~~~sh
node bin/kitgrab.js https://fireworks.ai -o out/site
npx --no-install design.md lint out/site/DESIGN.md
node bin/kitgrab.js demo:orbit -o out/orbit
node bin/kitgrab.js onbrand-check out/posters/clean-5.png --brand out/field/DESIGN.md --boxes out/posters/regions.json -o out/clean
~~~

Use a separate output directory for each run. Existing files with matching names are overwritten. The two CLI entry points are also available as `kitgrab` and `onbrand-check` after an optional local `npm link`. Run from this checkout so Node can load native TypeScript sources.

## What happens to a URL

1. Playwright opens one page at 1440 × 900 in a fresh browser context. It gathers computed styles, CSS variables, font names, a logo reference, spacing, corners and up to 2,000 characters of visible copy. It captures the first viewport.
2. Local code groups similar colors and uses element roles to propose a palette. A small action button can carry more brand information than a large background. Local mode uses that proposal and a headline sample. Live mode adds a Nexus Auto composition pass and a second pass that checks the palette against the screenshot. Model colors must come from the evidence or the black and white readability options.
3. TypeScript writes YAML and prose. The [Google DESIGN.md linter](https://github.com/google-labs-code/design.md) must report zero errors before kitgrab writes the kit. Inspect warnings and the preview before handing off a design. Files include DESIGN.md, preview.html, source.jpg and run.json. Font names and logo references travel with the kit. Font files and logo assets stay with their owners. Missing local fonts can change the specimen.

## Fireworks Nexus configuration

**Local mode is the default.** A live run requires a Nexus API key (created in Nexus under Settings, API Keys) injected into the process as `FIREWORKS_NEXUS_BUILDATHON_KEY`. A Fireworks platform key can bill a separate account, and the models list alone cannot tell the two apart. Create the key in Nexus, then set `KITGRAB_CONFIRMED_NEXUS_PASS=yes` in that process. This flag is operator confirmation. It cannot discover a plan.

~~~sh
# With both environment variables already injected by your secret manager
node bin/kitgrab.js demo:field --live -o out/live
node bin/kitgrab.js saved --replay out/live/recording.json -o out/replayed
node bin/onbrand-check.js out/posters/fault-5.png --brand out/live/DESIGN.md --live -o out/vision
~~~

- The [Chat Completions endpoint](https://docs.fireworks.ai/nexus/apis-and-sdks) receives `model: auto`, `max_tokens: 8000`, streaming and usage reporting. No extra provider credentials are forwarded. Check account-level provider connections before selecting the competition model category.
- Each stage gets 90 seconds and one retry only for empty or schema-invalid completed output. Network, quota and HTTP failures stop the run. Two stages cost at most four attempts. The onbrand-check explanation runs only when a check fails.
- A per-checkout ledger in `.kitgrab/calls/` reserves each attempt before sending, including retries. It caps this checkout at 100 attempts. The public Worker has a separate 100-attempt limit for a combined maximum of 200. Keep the ledger intact and use one checkout. Each entry records stage, backend returned by Auto, first content or reasoning delta time, total milliseconds, available token counts and status. Interrupted reservations count. No prompts, images or keys enter this ledger.
- Successful live extraction saves model outputs, captured text, tokens and screenshot in `recording.json`. Treat the recording as sensitive. Use `saved --replay` to work entirely offline from that file. Passing a URL or demo name instead recaptures the page and checks the source fingerprint. Both label replay and make zero model calls. `npm run replay` uses an explicitly **simulated** Fieldwork response for testing. It is unsuitable as evidence of Nexus usage.

## Measured Nexus results

December 20, 2026, Nexus Pass key, `model: auto`, streaming. The `backend` column is the model Auto reported for each call.

| Step | Backend | First content | Total |
| --- | --- | ---: | ---: |
| Fieldwork palette and guidance | glm-5p3-flash | 727 ms | 1,815 ms |
| Fieldwork screenshot check | deepseek-v4p1-flash-1214-ultrafast | 869 ms | 1,600 ms |
| Pressroom palette and guidance | deepseek-v4p1-flash-1214-ultrafast | 651 ms | 1,000 ms |
| Pressroom screenshot check | deepseek-v4p1-flash-1214-ultrafast | 808 ms | 3,399 ms |
| Orbit palette and guidance | deepseek-v4p1-flash-1214-ultrafast | 585 ms | 1,063 ms |
| Orbit screenshot check | deepseek-v4p1-flash-1214-ultrafast | 784 ms | 1,727 ms |
| Poster vision review | deepseek-v4p1-flash-1214-ultrafast | 719 ms | 5,736 ms |

Auto picks the backend, so timings vary between runs. Naming a model directly (DeepSeek V4.1 Flash 1214, Kimi K3.1 Pro or GLM 5.3) returned HTTP 403 on this plan, so every step uses Auto. The comparison harness is `eval/compare.ts`. On two sites with the same capture, Auto scored 5/5, 5/5, 3/5 and 5/5 on a role-assignment check (primary and surface match the measured page, both text pairs reach 4.5:1). That is four runs and not a benchmark.

## Check a design

Supply a PNG, JPEG or WebP up to 25 megapixels and a kit with six-digit hex colors. The checker scales the long edge to at most 1,600 pixels, composites transparency over white, and writes report.html plus report.json. Read the rows in JSON for automation. A completed review can contain failures and still exit successfully.

| Check | Method |
| --- | --- |
| Off-palette area | Nearest CIE76 distance above 12 for more than 10% of pixels flags a mismatch. |
| Saturated area | More than 30% of pixels at HSV saturation of 60% or higher triggers review. |
| Text contrast | Estimate WCAG contrast using regional luminance extremes after trimming 2% at each end. The lowest box must reach 4.5 to 1. Provide normalized text rectangles with `--boxes` or let live vision locate them. |
| Font, CTA width, empty cards, logo, broken images | Nexus Auto inspects the design. Confidence is self-reported and uncalibrated. Font confidence is capped at 50%. Unavailable checks stay unscored. |

A box file contains an array of `{x, y, width, height}` values from 0 to 1, measured from the top left. See [an example](fixtures/field.boxes.json). Treat these checks as review prompts. Gradients, photos and multicolor illustrations can exceed a five-color budget even when they belong to the brand. The illustrated Fieldwork homepage itself did so. Text boxes can contain other elements. Check accessibility separately.

## Reproduce the checks

~~~sh
npm run check
npm test
npm run eval
npm run posters
~~~

Local Chrome on macOS, December 19, 2026. One run per sample, capture through lint, excluding disk writes. These are local timings only.

| Sample | Time | Lint errors / warnings | Primary |
| --- | ---: | ---: | --- |
| Fieldwork | 926 ms | 0 / 0 | #153f30 |
| Pressroom | 1,395 ms | 0 / 0 | #d62019 |
| Orbit | 973 ms | 0 / 0 | #d1ff57 |

All five clean flat posters passed the three measured checks. All five altered posters triggered at least one expected warning. This controlled fixture test covers known color, saturation and contrast faults. It does not measure vision accuracy or performance on customer work.

## Safety and dependencies

Use trusted public URLs you may inspect. The CLI rejects non-web schemes, URL credentials, nonstandard ports and known private addresses. Browser redirects and DNS changes still require network isolation on sensitive machines. Avoid hosting this CLI as an arbitrary URL endpoint. Local capture visits the site and its resources. Live extraction sends page evidence and a screenshot to Fireworks. Live review sends the image and brand tokens. Keep sensitive pages, signed URLs and private creative work out of live runs. Review generated prose before giving it to an agent. Outputs stay under ignored out/ by default.

Playwright drives the browser, ipaddr.js classifies addresses, Zod validates responses, YAML encodes tokens, @google/design.md checks the format, and Sharp processes images. Node fetch handles streaming. Exact versions are pinned in package-lock.json.

## Buildathon and AI assistance disclosure

Started December 19, 2026 for the Fireworks Ultra-fast Buildathon, Startup track. The extractor, writer, preview, Nexus integration, checker, original samples and tests were created during the event. The project uses the existing open DESIGN.md specification and the dependencies above. No prior product code was imported. OpenAI Codex and coding helpers wrote most of the code, examples, tests and documentation. Nexus Auto ran the extraction and poster review steps in the table above. One coding pass went through Pi: Pi was pointed at a local relay that forwarded a single code-review prompt to Nexus Auto (glm-5p3). It suggested a contrast check on verified palettes, which was added and tested in `src/compose.ts`. The coding agent for the rest of the build was Codex. The bundled `fixtures/field.simulated.json` is a test input and not Nexus output.

[MIT license](LICENSE) · Better Learning Private Limited
