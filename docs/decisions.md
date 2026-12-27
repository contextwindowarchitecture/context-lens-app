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

## 2026-12-27 · Run files are validated with precompiled Ajv validators

`scripts/generate-runfile-code.mjs` compiles three validators with Ajv's standalone mode and writes them to `app/lib/runfile/generated/validators.js`: the wrapper schema, CWA's snapshot schema and CWA's trace schema. The page runs no code generation, so the validators work under `script-src 'self'`.

Options measured on the three fixtures. Both accepted all 3 wrappers, 13 snapshots and 13 traces, and rejected a broken file with its field path:

| Option                                                       | Bundled and minified        | Gzip         | Outcome                                                                                                                                                                                  |
| ------------------------------------------------------------ | --------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ajv, precompiled                                             | 303 KB                      | 39 KB        | Chosen: `@contextwindowarchitecture/assembler` depends on `ajv` 8.20.0 and `ajv-formats` 3.0.1, so a snapshot is accepted or rejected by the same validator the reference assembler uses |
| `@cfworker/json-schema`, interpreting the schemas at runtime | 72 KB including the schemas | 17 KB        | Rejected: a different engine from the assembler's                                                                                                                                        |
| Hand-written type guards                                     | not measured                | not measured | Rejected: the path CWA's schema reports could not come from CWA's schema                                                                                                                 |

Details:

| Topic                     | Decision                                                                                                                                                                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ajv options               | Dialect 2020-12. `strictSchema: true`, so an unknown keyword fails generation. The other strict checks are off, because the vendored CWA schemas use patterns they reject and must not be edited. `allErrors: false`, so validation stops at the first failing keyword.                     |
| Formats                   | `date-time` and `date` from `ajv-formats`, the two formats the schemas use                                                                                                                                                                                                                  |
| `require()` in the output | Ajv's standalone output loads three helpers with `require()`, also in its ES module mode. The script rewrites each into an import of the same file: `ajv/dist/runtime/ucs2length.js`, `ajv/dist/runtime/equal.js`, `ajv-formats/dist/formats.js`. Generation fails if a `require(` remains. |
| Dependencies              | `ajv` and `ajv-formats` are devDependencies. The three helper modules are bundled into the app.                                                                                                                                                                                             |
| Size                      | The generated file is 405 KB of source and is excluded from Biome. Only a route that imports the loader carries it.                                                                                                                                                                         |

Checked: the loader bundled alone by Vite contains no `eval(` and no `new Function`, and the bundle loads the three fixtures under Node. Not checked: the loader running in a browser under the document policy; no route imports it yet.

## 2026-12-27 · Types are generated from the schemas

`json-schema-to-typescript` writes `run-file.ts`, `snapshot.ts` and `trace.ts` in `app/lib/runfile/generated/`. References between CWA schemas are read from `schema/cwa/` by file name; the generator makes no network request. The files are committed. `pnpm check:generated` regenerates them in memory and exits with status 1 on a difference; CI and a unit test run it.

| Topic            | Decision                                                                                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Readonly         | Every property and array is `readonly`, because the loader freezes the run                                                                                                                                                                                                            |
| Extra properties | An object whose schema does not forbid extra properties gets an index signature of `unknown`                                                                                                                                                                                          |
| Candidate items  | An item in `snapshot.batches[].items[]` is typed as a record of `unknown`. CWA's snapshot schema checks only that an item is an object; the assembler checks its fields at admission and excludes a bad item with a reason code. Code that reads an item field checks its type first. |
| Composition      | `app/lib/runfile/types.ts` joins the wrapper types to the CWA types, since the wrapper schema describes `cwa.snapshot` and `cwa.trace` only as objects                                                                                                                                |

## 2026-12-27 · Loader behavior

| Topic                   | Decision                                                                                                                                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Order of checks         | Size, UTF-8 decoding, JSON, `format`, `version`, wrapper schema, then each turn's snapshot and trace in turn order. The first failure is returned.                                                             |
| Version                 | Checked before the schema, so a file of another major.minor is reported as unsupported instead of as a pattern failure. The loader reads `0.2.x`.                                                              |
| Which issue is reported | Ajv can report several issues for one failure, for example each branch of an `anyOf`. The loader returns the one with the deepest path, and for a missing or unexpected property the path names that property. |
| CWA failures            | The error carries `cwa.instancePath` and `cwa.schemaPath` exactly as the validator reported them. A schema path inside a referenced schema is relative to that schema.                                         |
| Size limit              | 2 MiB (`MAX_RUN_FILE_BYTES`), measured on the fetched bytes. The largest fixture is 231 KB.                                                                                                                    |
| Result                  | The run is deep-frozen.                                                                                                                                                                                        |
| Invariants              | The loader does not run the thirteen invariants in `tools/check-run-files.mjs`. `pnpm check:runs` and `pnpm build` run them before a file can ship.                                                            |

Not built in the loader: fetching a payload stored by `payload.href`, and a reader for `index.json`. No fixture uses `payload.href`, and no route reads either yet.

## 2026-12-27 · Derived values

`app/features/run/derive.ts` computes values from one turn and stores none. Points the rules left open, and how each was settled:

| Point                                           | Decision                                                                                                                                                                               |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A repeated item id in a snapshot                | `candidates` keeps the first item with that id                                                                                                                                         |
| A slot rendered more than once                  | One group per slot. `itemCount` counts distinct item ids; `tokens` counts every occurrence.                                                                                            |
| "all included" in a group's meta                | Shown for a closed group only when no row in it is compressed and no excluded row names its slot. A group closed by hand can hold a compressed item, and the text would then be false. |
| A bar part with zero tokens                     | No segment                                                                                                                                                                             |
| A refused turn                                  | No segments and null totals. The marker position and label are still computed from the budget.                                                                                         |
| An unknown reason code, slot or authority value | The lookup returns `undefined` and the caller shows the raw value                                                                                                                      |
| Reason lines                                    | Returned as parts (`code`, `text`, `rule`, the authority role) so a component can style each part                                                                                      |

Not built: the effective tier of an item (its own, the route's upgrade, or the slot default). It is first needed by the inspector.

## 2026-12-27 · Run-file checks and the production gate

| Topic                     | Decision                                                                                                                                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check:runs`         | `scripts/check-runs.mjs fixtures`: the loader on every file, then `tools/check-run-files.mjs`, then a comparison of `index.json` with what the run files generate                                           |
| Production gate           | `pnpm build` starts with `scripts/check-runs.mjs --require-recorded public/runs` and stops on a failure. Checked by placing a fixture in `public/runs`: the build exited with status 1 before prerendering. |
| No run files              | A directory with no run files passes. `public/runs` holds none until recorded runs exist.                                                                                                                   |
| Index                     | `scripts/build-index.mjs` writes `index.json` from the run files, sorted by file name. Its output for `fixtures/` is byte-identical to the file that was copied in.                                         |
| Scripts import the loader | The scripts import `app/lib/runfile/load.ts` directly. Node strips the types; the loader uses erasable syntax only. This needs Node 22.18 or later, which `engines` already requires.                       |

Open: the development server and the browser tests have to read `fixtures/`, while a production build must refuse them. No route reads a run file yet. Decide how a non-production build selects its run directory when the first such route is built.
