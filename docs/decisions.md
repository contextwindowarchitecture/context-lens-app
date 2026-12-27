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

## Open issues

### Inline scripts and the Content Security Policy

The planned document policy is `script-src 'self'`. React Router's framework mode writes inline scripts into every HTML file it generates: four in the fallback page and five in each prerendered page. One of them carries the page's loader data, so its content differs per page.

Checked on 2026-12-27 by serving `build/client` with the planned policy (`node scripts/serve-static.mjs build/client 4199 --csp "<policy>"`) and loading three paths in Chromium:

| Path                      | Inline scripts blocked | Result                                       |
| ------------------------- | ---------------------- | -------------------------------------------- |
| `/`                       | 5                      | Static HTML shows; the page does not hydrate |
| `/receipts/placeholder/1` | 5                      | Static HTML shows; the page does not hydrate |
| `/run/anything`           | 4                      | Stays on "Loading…"                          |

Under that policy the client-rendered run view cannot start. Options:

| Option | Change                                                                                                                                                                                                                                                   | Cost                                                                                                                                |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| A      | Keep framework mode. A build step hashes every inline script and writes the hashes into the policy the web server sends.                                                                                                                                 | The policy is generated per build and grows by one hash per prerendered page.                                                       |
| B      | Keep framework mode. Prerendered pages omit React Router's scripts and ship as static HTML with a small external script for the copy buttons. Only the fallback page hydrates; its four inline script hashes are fixed per build and go into the policy. | Prerendered pages do not hydrate, so links between them are full page loads. Receipt HTML does not carry a second copy of its data. |
| C      | Replace framework mode with a plain Vite single-page app and a script that writes one static HTML file per prerendered page.                                                                                                                             | No inline scripts and no generated policy. The prerender script and client-side data loading are written by hand.                   |

No option has been chosen.
