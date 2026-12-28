# Pages

## Pages and scripts

| Kind of page            | Routes                                                                        | Scripts                                                                                                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prerendered             | `/`, `/scenarios`, `/receipts`, `/receipts/:scenarioId/:turn`                 | No router scripts. The page is static HTML. Its route exports `handle = { staticPage: true }`. A receipt loads one script file, `assets/copy-buttons-<hash>.js`, for its copy buttons.      |
| Rendered in the browser | `/run/:scenarioId` and any path that is not a file                            | The web server returns `build/client/__spa-fallback.html`, which starts the app.                                                                                                            |
| Not found               | Any other path that is not a file, and a `/receipts/` path that was not built | Rendered in the browser from the fallback page. Shows "Receipt not found" or "Page not found" with links to `/receipts` and `/scenarios`, and asks search engines not to index the address. |
| Fixture build only      | `/dev/components`                                                             | As rendered in the browser. The route is registered only when `CONTEXT_LENS_RUNS=fixtures`; `pnpm build` output does not contain it.                                                        |

The verification worker script, `assets/verify-worker-<hash>.js`, is served with the policy in `build/csp/worker-policy.txt`; every other response gets `build/csp/document-policy.txt`. [Verification](run-view.md#verification) gives the reason.

The policy allows inline scripts only by hash, and only the fallback page has any. `pnpm build` fails when another page contains an inline script or when any page contains an inline style. The reasons are in `docs/decisions.md`.

The web server must answer 404 for a missing file under `/assets/`, `/runs/` and `/og/`, and for a missing file whose name ends in `.data`. The app reads a 404 for a page's `.data` file as "this page was not built". When the server returns the fallback page for it instead, the visitor sees "This page could not be shown". A path that is not a file is served with status 200, because the fallback page is what the server returns for it.

## Static pages

The landing page, the scenario picker, the receipts index and one receipt per turn are written as HTML when the site is built. Their loaders read the run directory through `app/lib/runfile/runs.server.ts`: `index.json` for the list of scenarios, then each run file through the loader. A run file that fails validation, or an `index.json` that lists other files than the directory holds, fails the build.

| Page                          | Source of its content                                                                                                                                                                                                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/scenarios`                  | One card per entry of `index.json`, in its order. Adding a run file and running `pnpm build:index` adds a card.                                                                                                                                                                        |
| `/receipts`                   | Every turn of every run file, linked to its receipt                                                                                                                                                                                                                                    |
| `/receipts/:scenarioId/:turn` | One turn: the context bar, the trace table, the payload, each assembler's recorded hash, and provenance. A refused turn shows the refusal in place of the payload and the hashes. Under its trace table it lists the candidates the trace names in no row, as "Offered, not rendered". |
| `/`                           | Fixed text, plus a hero and three proofs read from the run files                                                                                                                                                                                                                       |

The landing page names no scenario. It picks its turns by rule, scanning the run files in `index.json` order:

| Part                  | Rule                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| Hero                  | The first assembled turn that has an injection annotation naming a Pi block and a CWA item           |
| Deterministic proof   | The hero's turn while every assembler recorded its hash; otherwise the first turn where they all did |
| Explainable proof     | The first row excluded at the `assembler` stage                                                      |
| Safe by default proof | The first refused turn                                                                               |

A part with no matching turn is left out. With no run files, the picker and the receipts index say that no recorded runs are published, and the landing page shows its text without the hero and the proofs.

The hero has one moving part. Its annotated CWA row lifts out over 150 ms and drops back in over 250 ms, once every 20 seconds, starting 2 seconds after the page loads. The row is in place when the page is first drawn. The loop is a CSS animation: the page gains no script. The "Pause motion" checkbox on the card stops it, and it does not run under `prefers-reduced-motion` or in print. The recorded results on the card do not move. The page prints no loop length.

The receipt pages work with JavaScript disabled. "Download JSON" is a link to the scenario's run file. "Copy link" and the hash's copy button are rendered hidden, and `app/features/pages/copy-buttons.js` shows them and makes them work.

### Share images

Each receipt and the landing page name a 1200 by 630 picture in `og:image` and `twitter:image`. The address is absolute: it starts with the public origin, `https://context-lens-app.contextwindowarchitecture.io`, or the value of `CONTEXT_LENS_ORIGIN` when that is set at build time.

The build prerenders one page per picture under `/share/`. `scripts/build-share-images.mjs` opens each page in Chromium, saves it as `og/<scenarioId>/<turn>.png` or `og/landing.png`, checks the size, and deletes the `/share/` pages from the output.
