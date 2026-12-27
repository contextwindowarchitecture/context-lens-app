# Decisions

Decisions made while building Context Lens, newest last. Each entry states what was decided, why, and how it was checked.

## 2026-12-27 · Routing and prerendering

React Router 8.5.5 in framework mode with `ssr: false` and a `prerender` path list.

Checked by running `pnpm build`: it writes `build/client/index.html`, `build/client/receipts/placeholder/1/index.html` for the dynamic route `receipts/:scenarioId/:turn`, and `build/client/__spa-fallback.html` for routes that are not prerendered. No runtime server is involved. Both prerendered pages render with JavaScript disabled (`tests/e2e/static-site.spec.ts`).

## 2026-12-27 · Custom server entry

`app/entry.server.tsx` replaces React Router's default server entry.

The default entry imports `isbot`, and the build adds that package to `package.json` when it is missing. Rendering happens only at build time, so there is no crawler to detect. The custom entry waits for all content before writing each document and needs no extra package.

## 2026-12-27 · Lint and format tool

Biome handles linting and formatting for TypeScript, JSON and CSS. `security/noDangerouslySetInnerHtml` is an error, because run-file text must render as plain text only.

`tokens/tokens.css`, `fixtures/` and `schema/` are excluded so their bytes stay as copied.

## 2026-12-27 · Fonts and fallback metrics

Geist and Geist Mono 1.10.0 are stored in `app/fonts/` as variable WOFF2 files with their license.

Two fallback font faces, `Geist Fallback` and `Geist Mono Fallback`, resize local fonts to the web fonts' metrics so text does not move when the web fonts load. `scripts/font-fallback-metrics.mjs` computes the descriptor values from the font files. Measured values: Geist against Arial gives `size-adjust: 105.49%`; Geist Mono against Menlo gives `size-adjust: 99.66%`.

The font tokens changed to include the fallback families:

| Token            | Before                                    | After                                                          |
| ---------------- | ----------------------------------------- | -------------------------------------------------------------- |
| `--cl-font-sans` | `'Geist', 'Inter', system-ui, sans-serif` | `'Geist', 'Geist Fallback', 'Inter', system-ui, sans-serif`    |
| `--cl-font-mono` | `'Geist Mono', ui-monospace, monospace`   | `'Geist Mono', 'Geist Mono Fallback', ui-monospace, monospace` |

## 2026-12-27 · Token files are kept in step by a test

`tokens/tokens.css` is derived from `tokens/tokens.json`, and no generator script exists. `tests/unit/tokens.test.ts` fails when a color, space, radius, size, motion, focus or font token differs between the two files.

## 2026-12-27 · Schemas, fixtures and the checker were added with the scaffold

`schema/`, `fixtures/` and `tools/check-run-files.mjs` were copied in unmodified so that `pnpm check:runs` checks real files from the first CI run and `NOTICE` describes files that exist.

## 2026-12-27 · Prerendered pages ship without scripts; the policy allows the fallback page's scripts by hash

The document policy is `script-src 'self'` plus hashes. React Router's framework mode writes inline scripts into every HTML file it generates, and a policy of `script-src 'self'` alone blocks them. Measured before this change by serving the build with that policy and loading three paths in Chromium:

| Path                      | Inline scripts blocked | Result                                       |
| ------------------------- | ---------------------- | -------------------------------------------- |
| `/`                       | 5                      | Static HTML shows; the page does not hydrate |
| `/receipts/placeholder/1` | 5                      | Static HTML shows; the page does not hydrate |
| `/run/anything`           | 4                      | Stays on "Loading…"                          |

Options considered:

| Option | Change                                                                           | Outcome                                                     |
| ------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| A      | Hash every inline script in every page                                           | Rejected: the policy grows by one hash per prerendered page |
| B      | Prerendered pages omit the router's scripts; only the fallback page hydrates     | Chosen                                                      |
| C      | Replace framework mode with a plain Vite app and a hand-written prerender script | Rejected: discards the working prerender setup              |

How it works:

1. A prerendered route exports `handle = { staticPage: true }` (`app/route-handle.ts`). The root layout leaves out `<Scripts />` and `<ScrollRestoration />` for such a route.
2. The build also writes `__spa-fallback.html`, which the web server returns for every path that is not a file. It keeps its four inline scripts. `app/fallback-page.ts` carries the flag that tells the layout it is rendering that page.
3. `scripts/build-csp.mjs` runs after the build. It hashes the fallback page's inline scripts and writes the policy to `build/csp/document-policy.txt`. It exits with status 1 when any other page contains an inline script, when any page contains an inline style, or when the fallback page is missing.
4. The browser tests serve `build/client` with that policy as a response header.

Checked with `pnpm test:e2e`: both prerendered pages contain zero script elements, `/run/placeholder` renders in the browser with no console error, and the policy contains no `unsafe` keyword.

Consequences:

| Consequence                                                 | Rule                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prerendered pages run no application code                   | A link to a prerendered page is a full page load. Behavior on such a page, for example a copy button, comes from an external script file.                                                                                                                                  |
| `style-src 'self'` blocks `style` attributes in served HTML | A component rendered on a prerendered page must not use the `style` prop. A value computed from data, such as a bar segment width, is set with an SVG attribute or by a script. In the client-rendered app React sets styles through the DOM API, which the policy allows. |
| The policy changes with each build                          | The web server must send the contents of `build/csp/document-policy.txt`. The deployment configuration has to read that file when the image is built. Not done yet.                                                                                                        |
| The development server keeps the scripts on static pages    | Edits reload during development. Only the built files show production behavior, so the browser tests run against the build.                                                                                                                                                |
