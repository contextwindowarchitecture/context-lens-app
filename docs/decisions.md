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
| Invariants              | The loader does not run the fourteen invariants in `tools/check-run-files.mjs`. `pnpm check:runs` and `pnpm build` run them before a file can ship.                                                            |

Not built in the loader: fetching a payload stored by `payload.href`, and a reader for `index.json`. No fixture uses `payload.href`, and no route reads either yet.

## 2026-12-27 · Derived values

`app/features/run/derive.ts` computes values from one turn and stores none. Points the rules left open, and how each was settled:

| Point                                           | Decision                                                                                                                                                                                                               |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A repeated item id in a snapshot                | `candidates` keeps the first item with that id                                                                                                                                                                         |
| A slot rendered more than once                  | One group per slot. `itemCount` counts distinct item ids; `tokens` counts every occurrence.                                                                                                                            |
| "all included" in a group's meta                | Shown for a closed group only when no row in it is compressed and no excluded row names its slot. A group closed by hand can hold a compressed item, and the text would then be false.                                 |
| A bar part with zero tokens                     | No segment                                                                                                                                                                                                             |
| A refused turn                                  | The Reserved output segment only, and null totals. The marker position and label are still computed from the budget. Changed on 2026-12-27 from no segments: the bar keeps its scale and the marker keeps its meaning. |
| An unknown reason code, slot or authority value | The lookup returns `undefined` and the caller shows the raw value                                                                                                                                                      |
| Reason lines                                    | Returned as parts (`code`, `text`, `rule`, the authority role) so a component can style each part                                                                                                                      |

`effectiveTier` returns an item's own tier, else the higher of the route's `tier_upgrades` value for the slot and the slot default. The CWA route-policy schema states that an upgrade at or below the default changes nothing.

## 2026-12-27 · Run-file checks and the production gate

| Topic                     | Decision                                                                                                                                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check:runs`         | `scripts/check-runs.mjs fixtures`: the loader on every file, then `tools/check-run-files.mjs`, then a comparison of `index.json` with what the run files generate                                           |
| Production gate           | `pnpm build` starts with `scripts/check-runs.mjs --require-recorded public/runs` and stops on a failure. Checked by placing a fixture in `public/runs`: the build exited with status 1 before prerendering. |
| No run files              | A directory with no run files passes.                                                                                                                                                                       |
| Index                     | `scripts/build-index.mjs` writes `index.json` from the run files, sorted by file name. Its output for `fixtures/` is byte-identical to the file that was copied in.                                         |
| Scripts import the loader | The scripts import `app/lib/runfile/load.ts` directly. Node strips the types; the loader uses erasable syntax only. This needs Node 22.18 or later, which `engines` already requires.                       |

The development server and the browser tests read `fixtures/` through a separate fixture build. See "Fixture build" below.

## 2026-12-27 · Fixture build

`CONTEXT_LENS_RUNS=fixtures` selects a fixture build. `build-mode.ts` reads the variable; `react-router.config.ts`, `app/routes.ts` and `vite.config.ts` import it.

| Topic             | Production build (`pnpm build`)             | Fixture build (`pnpm build:fixtures`, `pnpm dev`)                                                          |
| ----------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Run files         | `public/runs`, each required to be recorded | `fixtures/`, served at `/runs/`: read from disk by the development server, copied into a build             |
| Output directory  | `build/`                                    | `build-fixtures/`, ignored by git                                                                          |
| `/dev/components` | Not registered                              | Registered                                                                                                 |
| Browser tests     | Not run against it                          | `pnpm test:e2e` builds it and serves `build-fixtures/client` with `build-fixtures/csp/document-policy.txt` |

Checked: after `pnpm build`, no file under `build/` contains the gallery's text or the path `dev/components`, and `build/client/runs` does not exist. No deploy step may copy `build-fixtures/`.

Rejected: letting the production build read `fixtures/` behind a flag. One output directory would then hold either kind of build, and a deploy could ship fixtures.

## 2026-12-27 · Component styling rules

| Rule                                  | Reason                                                                                                                                                               | Check                                 |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| CSS Modules, one folder               | Class names are scoped per file. A prerendered page links each module's stylesheet; checked on the built landing page.                                               | `pnpm build`                          |
| No `style` attribute on any component | The policy is `style-src 'self'`, which blocks `style` attributes in served HTML. A component with none works on a prerendered page and in the browser alike.        | `tests/unit/component-styles.test.ts` |
| Tokens only                           | No color, size or duration literal in a stylesheet under `app/`. Percentages, zero, `0s`, unitless numbers and `vh` are allowed: they are ratios, not design values. | `tests/unit/component-styles.test.ts` |
| Run-time geometry                     | A value that changes while the page runs is a CSS custom property set from an effect. The policy allows a script to set a style; it blocks the attribute in markup.  | `tests/e2e/components.spec.ts`        |
| Durations read by scripts             | `tokenMs` and `tokenPx` read the token from the stylesheet, so the 2 second copy feedback and the minimum pane width have one source.                                |                                       |

## 2026-12-27 · The context bar is drawn with SVG

Segment positions and widths are data, and a component may not set a `style` attribute. SVG geometry attributes (`x`, `width`) take percentages, so each segment is a `rect` placed by attribute.

| Part                    | Drawn as                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Slot segment, Wrappers  | `rect`, filled from the slot's token through a class                                                             |
| Margin, Reserved output | `foreignObject` holding a `div` whose background is the token gradient. An SVG shape cannot take a CSS gradient. |
| 2 pixel gaps            | A line in the track color over each shared edge                                                                  |
| Marker                  | A second SVG over the track, 4 pixels taller above and below                                                     |
| Selectable segment      | `foreignObject` holding a real `button`, named "interaction.history: 46 tokens", with `aria-pressed`             |
| Numbers as text         | A visually hidden table: one row per segment with tokens and share of the window                                 |

Reserved output is placed against the right edge. On a refused turn it is the only segment, and it still starts at the input-budget marker.

Not checked: the bar in Safari and Firefox. The browser tests run in Chromium only.

## 2026-12-27 · Points the component specification left open

| Point                                     | Decision                                                                                                                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The design canvas                         | Not redrawn. It is a reference for layout, spacing, type and color; vocabulary and data follow the component specification.                                                                                   |
| Feedback after a copy                     | The button's name and icon read "Copied" for 2 seconds and a polite live region announces it. When the browser refuses the clipboard write, the region announces "Copy failed" and the button keeps its name. |
| Tooltips                                  | Shown on hover after 300 ms and on focus at once; Escape hides one until the pointer or the focus leaves. Showing and hiding is CSS, so a tooltip also works on a page without scripts.                       |
| Hover and pressed states                  | One surface step lighter on hover, one more when pressed. Tokens are listed below.                                                                                                                            |
| Slot colors of one plane                  | Kept as designed. Neighbouring slots are told apart by the fixed order, the 2 pixel gaps, the legend with counts, and a name on every segment.                                                                |
| The bar on a refused turn                 | Reserved output and the input-budget marker stay. No slot, Wrappers or Margin segment.                                                                                                                        |
| The reason line of an annotated item      | The role's published name, its published text in full, then "Wording gives no authority (R-7)."                                                                                                               |
| Mode toggle height                        | Segments are 44 pixels, and 36 in the compact form, as the component specification states. The canvas draws 38.                                                                                               |
| Kill button while unavailable             | `aria-disabled` and still focusable, so its title can be read from the keyboard. The Live segment does the same.                                                                                              |
| State of a language chip                  | The mark is an icon; a visually hidden word (match, mismatch, checking, not checked, refused) states it in text.                                                                                              |
| Bodies over 40 lines                      | The first 40 lines show; the rest sit in a native `<details>` whose summary states the line counts. No script is needed.                                                                                      |
| The Raw view of a payload                 | A checkbox and a CSS `:has()` rule switch the views. No script is needed, so it works on the prerendered receipt.                                                                                             |
| Tokens of an item rendered more than once | The inspector shows the sum over its occurrences, as the slot totals do.                                                                                                                                      |
| The marker on a scenario card             | `scenarioMarker`: the first of crash, refusal and injection that any turn carries. A compaction marker selects no icon.                                                                                       |
| Word-level diff                           | Words are runs of digits, runs of letters, runs of white space, or single other characters. The changed range is what remains after the shared words at the start and the end.                                |
| Scrolling regions                         | A table box, and the inspector details, take keyboard focus (`tabindex="0"`, `role="group"`, a name), because a region that scrolls must be reachable without a pointer.                                      |
| Landmarks                                 | The inspector is a `div` with an `h2`, not an `aside`: a complementary landmark inside `main` is an axe violation.                                                                                            |
| Verify status sentences                   | The six sentences exist only in the gallery's sample data. The verification feature will own them when it is built.                                                                                           |

## 2026-12-27 · Tokens added for the components

Each token is in `tokens/tokens.json` and `tokens/tokens.css`. `tests/unit/tokens.test.ts` now also compares the opacity and font-weight groups.

| Group                    | Tokens                                                                                                                                                                                                                                                                                                                                                                                                                                                | Used for                                                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hover and pressed        | `--cl-state-hover`, `--cl-state-pressed`, `--cl-accent-solid-hover`, `--cl-accent-solid-pressed`, `--cl-inverse-bg-hover`, `--cl-inverse-bg-pressed`                                                                                                                                                                                                                                                                                                  | States the design does not draw. A transparent control gains a 4% white layer on hover and 7% when pressed; a filled control moves one step lighter or darker. |
| Status borders and tints | `--cl-status-included-border-strong`, `--cl-status-included-tint-soft`, `--cl-status-compressed-border-strong`, `--cl-status-refused-border-soft`, `--cl-status-refused-border-strong`, `--cl-status-refused-border-emphasis`, `--cl-status-refused-tint-soft`, `--cl-status-injection-border-strong`                                                                                                                                                 | Alpha steps the design uses that had no token: 0.45, 0.5, 0.55 and 0.6 borders, 0.06 and 0.07 tints                                                            |
| Fills                    | `--cl-bg-progress-track`, `--cl-slot-reserved-swatch-a`, `--cl-slot-reserved-swatch`                                                                                                                                                                                                                                                                                                                                                                  | The progress track and the finer hatch of the Reserved output legend square                                                                                    |
| Font weight              | `--cl-font-weight-medium`, `--cl-font-weight-semibold`                                                                                                                                                                                                                                                                                                                                                                                                | Weight 500 and 600 on text whose size and line height come from a type token                                                                                   |
| Space                    | `--cl-space-px`, `-0_75`, `-1_25`, `-1_75`, `-2_25`, `-4_5`                                                                                                                                                                                                                                                                                                                                                                                           | 1, 3, 5, 7, 9 and 18 pixel paddings the design uses                                                                                                            |
| Radius                   | `--cl-radius-progress`                                                                                                                                                                                                                                                                                                                                                                                                                                | The 3 pixel radius of the progress bar                                                                                                                         |
| Size                     | `--cl-size-border`, `-border-thick`, `-border-ring`, `-icon-xs` to `-icon-xl`, `-dot`, `-swatch`, `-ring`, `-spinner`, `-halo`, `-copy-button`, `-group-heading`, `-excluded-toggle`, `-ghost-button`, `-progress`, `-skeleton`, `-sign-column`, `-grip-width`, `-grip-height`, `-marker-overshoot`, `-marker-legend`, `-row-indent`, `-label-column`, `-pane-min`, `-overlay-card`, `-icon-tile`, `-item-flex-basis`, `-tooltip-gap`, `-tooltip-max` | Dimensions the component specification states as numbers                                                                                                       |
| Opacity                  | `--cl-opacity-dimmed`                                                                                                                                                                                                                                                                                                                                                                                                                                 | 0.3 on bar segments of slots that are not selected                                                                                                             |
| Motion                   | `--cl-motion-tooltip-delay`, `--cl-motion-copied-feedback`                                                                                                                                                                                                                                                                                                                                                                                            | 300 ms before a tooltip shows on hover; 2000 ms of "Copied"                                                                                                    |

The hover and pressed colors are new values. Every other token names a value the design or the component specification already used.

## 2026-12-27 · A second module reads JSON

`app/lib/runfile/payload.ts` parses `payload.text` to show a structured payload as sections. It is inside `lib/runfile`, it returns display entries only, and hashing and the Raw view use the exact text. `tests/unit/boundaries.test.ts` allows JSON parsing in `load.ts` and `payload.ts` and nowhere else.

## 2026-12-27 · The assembler runs in a worker that has its own policy

The TypeScript assembler compiles its snapshot validators with Ajv when the module loads, which needs `'unsafe-eval'`. The document policy does not contain it. The assembler therefore runs in a module worker, and the worker script is served with `default-src 'none'; script-src 'self' 'unsafe-eval'`. A worker created from a network URL takes its policy from its own response, so the looser policy does not reach the page.

| Part          | How                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Worker script | `app/features/verify/verify-worker.ts`, built as `assets/verify-worker-<hash>.js`                                                       |
| Policy file   | `scripts/build-csp.mjs` writes `build/csp/worker-policy.txt` and fails unless exactly one worker script exists                          |
| Test server   | `scripts/serve-static.mjs --worker-csp-file <path>` sends that policy for the worker script and the document policy for everything else |
| Deployment    | The web server must do the same. Not done yet.                                                                                          |

Checked with `pnpm test:e2e` in Chromium, Firefox and WebKit:

| Check                                                                                                                    | Result            |
| ------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| The worker script's response carries the worker policy; the document's policy has no `unsafe-eval`                       | Pass in all three |
| `eval` in the page is blocked                                                                                            | Pass in all three |
| Each of the 13 fixture snapshots re-assembles to the recorded hash, digest, refusal reason and bytes                     | Pass in all three |
| The worker script served with the document policy does not run, and the view reports "Not re-assembled in this browser." | Pass in all three |

Rejected: adding `'unsafe-eval'` to the document policy, and precompiling the assembler's validators at build time. The second needs a patched copy of the package, and the bytes that verify a run would then come from code that differs from the published assembler.

## 2026-12-27 · Node modules the assembler imports are replaced by local shims

The assembler imports `node:crypto` and `node:perf_hooks` and uses the global `Buffer`. `vite.config.ts` resolves the two imports to files in `app/features/verify/shims/` for that package only; `buffer.ts` defines the three `Buffer` functions the assembler calls. No dependency was added.

| Shim                 | Provides                                                                         | Checked by                                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `sha256.ts`          | A synchronous SHA-256, because `createHash` is synchronous and Web Crypto is not | `tests/unit/verify-shims.test.ts` compares it with Node's `crypto` on fixed vectors and on inputs around the block boundaries |
| `node-crypto.ts`     | `createHash("sha256")` and `randomUUID`                                          | The same file. `randomUUID` is never called: the worker passes the recorded trace id.                                         |
| `node-perf-hooks.ts` | `performance`                                                                    | The browser tests                                                                                                             |
| `buffer.ts`          | `Buffer.from(text, "utf8")`, `Buffer.byteLength`, `Buffer.compare`               | `tests/unit/verify-shims.test.ts`                                                                                             |

The page itself hashes the stored payload with Web Crypto. The shim's SHA-256 runs only inside the assembler.

`@contextwindowarchitecture/assembler` is pinned to the exact version `0.0.3`. `app/features/verify/assembler-version.ts` repeats the version for the status line; a unit test fails when it differs from `package.json`, from the installed package, or from the version the fixtures record for the TypeScript assembler.

## 2026-12-27 · Verification outcomes

`verifyTurn` in `app/features/verify/verify.ts` runs the checks. It takes its effects as arguments, so the unit tests run it in Node with the real assembler.

| Situation                                                                                | Outcome                                                                                                                                                          |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every check equal                                                                        | Verified. The status line lists what was recomputed here and which assemblers were only compared by their recorded hash.                                         |
| A check differs                                                                          | Mismatch. Later checks still run so that every chip settles; the status line reports the first failure.                                                          |
| The assembler rejects the stored snapshot, or refuses it                                 | Mismatch: a stored assembled turn must re-assemble.                                                                                                              |
| The worker does not load, throws, or reports a tokenizer or renderer it does not support | Re-assembly is "unavailable". The other checks decide between verified and mismatch, and the status line ends with "Not re-assembled in this browser."           |
| A payload stored by link cannot be read                                                  | Mismatch of the first check, with the sentence "the stored payload could not be read, so it was not hashed". Re-assembly and the recorded comparisons still run. |
| The run file lists no assembler with the local package name                              | Re-assembly still runs. No chip is marked as recomputed, and the status line says the run lists no such assembler.                                               |
| The run file records another version for the local assembler                             | The status line states the version that ran here and the recorded one.                                                                                           |
| A turn replays an earlier turn                                                           | A verified result adds "Same digest and hash as turn N."; a difference is a mismatch.                                                                            |
| The turn changes while checks run                                                        | The run is aborted and its later results are dropped.                                                                                                            |

The hash each recorded hash is compared with is the one re-assembled here; when re-assembly did not run, the one hashed from the stored payload.

Each step stays on screen for at least `--cl-motion-verify-step` (380 ms). The token is zero under `prefers-reduced-motion`.

Sentences the component specification did not list, added in `status.ts`: the unreadable payload, the rejected and refused re-assembly, the differing digest, the version difference, the missing local assembler, and a refusal reason that not every assembler recorded.

## 2026-12-27 · Run view state and the address

`runViewReducer` holds the state. Hooks in `app/features/run/hooks.ts` connect it to the address, the playback timer, the worker and the keyboard.

| Point                                               | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source of truth                                     | The reducer. The address is written from the state; Back and Forward write the state from the address.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| History entries                                     | A turn the user chose adds an entry. Playback, a tab change, a selection and a correction of an address that is not valid replace the entry.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| A second change before the router reports the first | The hook records the address it has asked for and compares the next state with that. Comparing with the router's location alone left a stale address when two changes came within one render.                                                                                                                                                                                                                                                                                                                                                                                             |
| Values in the address that are not valid            | An unknown turn, tab or item falls back to the default, and the address is corrected in place.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| A change of turn                                    | Clears the selection, the verification result, the opened and closed groups and the overlay. The tab, the inspector, the speed and the pane widths stay.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Play on the last turn                               | Starts again from the first turn.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Playback and a kill fault                           | Playback pauses on arriving at the turn a kill fault follows.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Kill overlay                                        | The workspace and the inspector are inert and the focus stays on Restart. The timeline stays usable: choosing a turn closes the overlay. Escape does not close it.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Restart                                             | Selects the fault's `resumeTurn` and starts verification.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| A bar segment                                       | Selects the first item the trace includes in that slot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The selected row                                    | Scrolled into view by changing the pane's scroll position. The page does not scroll.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| The mismatch link                                   | Switches to the Diff tab in place. Its `href` is the same view's address with `tab=diff`, for a click with a modifier key.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| When the shortcut listener is attached              | In a layout effect, in the task that puts the view on screen. As a passive effect it was attached 10 to 18 ms after the view appeared, measured in Chromium, and a key pressed in that gap was lost. One browser test failed once in twenty full runs with a result this gap explains; that run's state was not captured, so the link is inferred. `tests/e2e/run-view.spec.ts` presses a key in the first microtask after the view appears. The shortcut help's Escape listener stays a passive effect: it follows a click, and React runs the effects of a click before the next event. |

## 2026-12-27 · Points the screen specification left open

| Point                        | Decision                                                                                                                                                                                                                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loading                      | A progress bar in the context band and placeholder rows in both panes. The bar shows a percentage only when the response has a `Content-Length` and no `Content-Encoding`; otherwise it shows activity without a fraction.                                                                    |
| A file that fails validation | The error panel names the first failing field. A button loads the file again.                                                                                                                                                                                                                 |
| An unknown scenario          | An id that is not a slug, or a 404 for its run file, shows "No scenario has this id." with a link to `/scenarios`. The test server answers 404 for a missing file under `/runs/` and `/assets/`; a deployment must do the same, or a missing run file is reported as a file that is not JSON. |
| Reading the body             | The loader stops reading at the size limit, so the message states the limit and not the file's size.                                                                                                                                                                                          |
| A payload stored by link     | `payload.href` must be a relative URL that resolves to the run file's origin: no scheme, no leading `//`, no backslash. The fetched file must have exactly `payload.bytes` bytes.                                                                                                             |
| Pane handle                  | Each pane keeps at least 320 pixels. Arrow keys move the handle by 16 pixels; a double click returns to equal widths. The width is not in the address and is not stored.                                                                                                                      |
| Inspector                    | Open at first when the window is at least 1280 pixels wide (`--cl-size-breakpoint-wide`), collapsed otherwise.                                                                                                                                                                                |
| Long lists                   | A group of more than 200 rows, and a request of more than 200 blocks, set `content-visibility: auto` on each row with an estimated height of `--cl-size-row-estimate`. Rows are not removed from the document, so find-in-page and the accessibility tree keep them.                          |
| Timeline                     | Past eight turns the row scrolls sideways.                                                                                                                                                                                                                                                    |
| Bar animation                | The 220 ms width transition only. No storyboard for an item leaving the bar.                                                                                                                                                                                                                  |
| Shortcut help                | A "?" button at the right end of the dock opens a list of the four shortcuts. Escape or a click outside closes it.                                                                                                                                                                            |
| "Offered, not rendered"      | Open at first on a refused turn.                                                                                                                                                                                                                                                              |
| Diff tab, CWA pane           | States the re-assembly result. After a re-assembly it shows the recorded hash and the re-assembled hash in full.                                                                                                                                                                              |
| Headings                     | The scenario title is the `h1`, pane titles and the inspector title are `h2`, group titles and payload section names are `h3`.                                                                                                                                                                |
| Reference screenshots        | The four reference states were compared by eye at 1440 by 900. No baseline images are committed.                                                                                                                                                                                              |

Differences from the design canvas that follow from the documents: the panes are titled "Pi" and "CWA"; the status line uses the full sentences; Transport and Kill are 44 pixels tall.

The dock keeps one height through verification. A verified status sentence takes three lines at 1440 wide, 10 pixels more than the button beside it. The status line has a negative block margin of half that difference, `calc((var(--cl-size-target-min) - 3lh) / 2)`, so the third line uses the strip's 10 pixel padding and 5 pixels remain above and below the text. `3lh` is three lines of the status line's own type and is the one length in a stylesheet that is not a token. `tests/e2e/verify-run-view.spec.ts` compares the dock's height before and after verification in the three engines.

Known: a status of four or more lines still makes the dock taller. Seen at 1100 pixels wide, where the strip wraps to two rows. Expected at 1440 when a verified sentence also states a version difference; no fixture produces that sentence.

Not checked: the run view below 1280 pixels wide against a reference; layout in Firefox and WebKit beyond what the verification tests exercise; the percentage form of the progress bar in a browser (the loader's progress reports are unit-tested).

## 2026-12-27 · Tokens added for the run view

| Token                       | Value  | Used for                                                              |
| --------------------------- | ------ | --------------------------------------------------------------------- |
| `--cl-size-row-estimate`    | 40px   | The estimated height of a row that `content-visibility` skips         |
| `--cl-size-breakpoint-wide` | 1280px | Read by script: the window width from which the inspector starts open |
| `--cl-size-status-min`      | 260px  | The narrowest the verify status line gets before the strip wraps      |

`--cl-motion-verify-step` is now zero under `prefers-reduced-motion`, with the other duration tokens.

## 2026-12-27 · Static pages read the run files at build time

The landing page, the scenario picker, the receipts index and the receipts are prerendered. Their loaders read `index.json` and the run files from the build's run directory through `app/lib/runfile/runs.server.ts`, which validates every run file with the loader.

| Decision                                                                                   | Reason                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The picker is prerendered from `index.json`                                                | It works without scripts. A missing or wrong index fails the build, so the page has no load-error state at run time.                                                                                                                             |
| The build fails when `index.json` lists other files than the run directory holds           | The picker would otherwise show scenarios that differ from the files served                                                                                                                                                                      |
| A build with no run files succeeds and writes empty states                                 | No recorded run exists yet. The picker and the receipts index say so; the landing page omits its hero and proofs. `tests/unit/pages.test.tsx` covers it.                                                                                         |
| The receipt and share routes are registered only when a run file exists                    | React Router rejects a route with a build-time loader and no prerendered path. `pnpm typecheck` generates route types in fixture mode so both routes have types.                                                                                 |
| `runs.server.ts` parses `index.json`                                                       | It is the third module allowed to parse JSON, after the loader and the payload reader. `tests/unit/boundaries.test.ts` lists the three.                                                                                                          |
| The landing page picks its turns by rule                                                   | Recorded runs may use other scenario ids and turn numbers than the fixtures. The rules are in the README. With the fixtures, the hero's governing row is `policy:repo-conventions`, the first row with authority `governing` in placement order. |
| The landing hero is a still                                                                | A loop is a later addition. The page prints no loop length.                                                                                                                                                                                      |
| The hero and the receipt note read "Fixture" for a run that was not recorded on both sides | A page must not call a hand-assembled run recorded. A production build contains recorded runs only.                                                                                                                                              |

## 2026-12-27 · Copy buttons on pages without router scripts

A receipt has two copy buttons and ships no application bundle. One script file, `app/features/pages/copy-buttons.js`, is emitted as an asset and loaded with `defer`. The buttons are rendered with the `hidden` attribute and the script removes it, so a page without JavaScript shows no control that does nothing. The script is a file from this origin, which `script-src 'self'` allows; the policy is unchanged.

"Download JSON" is a link with a `download` attribute to `/runs/<file>`, where `<file>` is the name in the scenario's `index.json` entry.

## 2026-12-27 · Share images are captured from prerendered pages

`scripts/build-share-images.mjs` runs in `pnpm build` and `pnpm build:fixtures` after prerendering. It serves the build directory to Chromium through Playwright request interception, with JavaScript disabled and no network access, and saves each `/share/` page as a PNG.

| Decision                                                                                        | Reason                                                                                                                                |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Both builds need Chromium                                                                       | The picture is the page's own markup and styles, so no second rendering stack exists. CI installs the browsers before the build step. |
| The script fails when a picture is not 1200 by 630 or a share page has no card                  | A wrong picture would otherwise ship unnoticed                                                                                        |
| The `/share/` pages are deleted after capture                                                   | They exist only to be drawn                                                                                                           |
| A refused turn's bar shows the reserved output and the budget marker                            | The same drawing as the run view's bar for a refused turn                                                                             |
| The public origin is read from `CONTEXT_LENS_ORIGIN`, with the production origin as the default | `og:image` must be absolute, and a build for another host needs another origin                                                        |

## 2026-12-27 · Favicon and landing share image

The site has no logo. The wordmark is text. `app/assets/favicon.svg` is a rounded square with a ring. An SVG file cannot read the stylesheet's custom properties, so its three colors are written as literals equal to `--cl-bg-canvas`, `--cl-accent-ring` and `--cl-text-primary`. The landing page's share image uses the receipt share card with the hero's bar and recorded result.

## 2026-12-27 · Component changes for the static pages

| Change                                                                                    | Reason                                                                                         |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `ItemRow` has a `still` form drawn as a `div`                                             | The landing hero has no scripts, so a row there must not be a button                           |
| The receipt's payload disclosure starts open                                              | The screen specification asks for it                                                           |
| The context bar's hidden table sits inside a hiding box                                   | A table ignores a width below its content's, which made a 390 pixel page scroll sideways       |
| The trace table keeps the slot dot beside the slot id, and the id may break after its dot | At the receipt's width `governance.instructions` wrapped under the dot and broke inside a word |
| `HonestyStrip` has a `flush` form                                                         | The landing page sets it at the start of its container                                         |

A refused turn's receipt lists its offered candidates under the trace table, as the run view does: every candidate that no included or excluded row names, in snapshot order, under the heading "Offered, not rendered". The rows are `ItemRow` in its `still` form. Without the list, a refused turn with no excluded rows showed a trace table with no body rows and named no item. The screen specification asks only for the excluded rows in the table; the list is an addition to it.

## 2026-12-27 · Tokens added for the static pages

| Token                                                                | Value               | Used for                                                      |
| -------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------- |
| `--cl-type-share-title`                                              | 600 64px/72px sans  | The title on a share image                                    |
| `--cl-type-share-meta`                                               | 400 22px/30px mono  | The line over the title                                       |
| `--cl-type-share-label`                                              | 400 20px/28px mono  | The label at the top right                                    |
| `--cl-type-share-proof`                                              | 400 24px/32px mono  | The result line under the bar                                 |
| `--cl-size-share-width`, `--cl-size-share-height`                    | 1200px, 630px       | The share card                                                |
| `--cl-size-hero-text`, `--cl-size-hero-visual`                       | 360px, 560px        | The flex bases of the landing hero's two columns              |
| `--cl-size-grid-card`, `--cl-size-grid-claim`, `--cl-size-grid-step` | 320px, 300px, 240px | The minimum column widths of the picker, claim and step grids |

The side padding of a page container is `min(var(--cl-space-8), 5vw)`. `5vw` is the one viewport length in the stylesheets; it narrows the padding on a phone without a media query.

## 2026-12-27 · Addresses that were not built

Before this change a path under `/receipts/` or `/share/` that the build did not write showed the router's default error screen, with the error's text and stack. Any other unknown path showed the bare text "404 Not Found".

`app/root.tsx` exports an error boundary that renders `ErrorPage` (`app/features/pages/ErrorPage.tsx`).

| Point                         | Decision                                                                                                                                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A path no route matches       | "Page not found", or "Receipt not found" when the path starts with `/receipts/`. The wording is chosen by the path, so a build with no run files, where the receipt route is not registered, gives the same answer.                                 |
| A receipt that was not built  | The path matches the receipt route, so the app requests its `.data` file. A 404 for that file shows "Receipt not found". The router turns a status of 400 or more on a data request into an error response; this was read in the installed version. |
| A share page                  | "Page not found". The build deletes share pages after their picture is taken.                                                                                                                                                                       |
| Any other error               | "This page could not be shown". The error's message is shown only by the development server; a built site shows none. It is rendered as text.                                                                                                       |
| Links                         | `/receipts` and `/scenarios`, on every form of the page.                                                                                                                                                                                            |
| Title and indexing            | The page sets the document title and `<meta name="robots" content="noindex">`. The receipt and share routes return no meta entries when they have no data, so the page's title is the only one.                                                     |
| Status code                   | 200. The web server returns the fallback page for a path that is not a file, and a static host cannot tell an unknown path from the run view's. The `noindex` entry is the answer to that.                                                          |
| The first render              | The boundary renders the loading text first, then the page. An unknown path is in error from the first render, and the fallback page's HTML holds the loading text; without this step React reported a hydration mismatch.                          |
| Requirement on the web server | 404 for a missing file whose name ends in `.data`, as for a missing file under `/assets/`, `/runs/` and `/og/`. `scripts/serve-static.mjs` does this. A server that returns the fallback page instead produces "This page could not be shown".      |
| Console                       | The browser logs the 404 of the `.data` request. The app cannot suppress that line.                                                                                                                                                                 |

The run view keeps its own message for an unknown scenario id.

Token use: no new token. `.messageBlock` in `pages.module.css` holds the page's title and text.

## 2026-12-27 · Recorded runs

`recorder/` records the three scenarios on Pi 1.12.0 and writes `public/runs/`. `recorder/README.md` describes how it works.

Decisions:

| Point                                  | Decision                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pi and CWA together                    | No published integration of Pi with a CWA assembler was found, so the recorder contains one: an extension that freezes a snapshot before each model call, stores it, assembles it, and replaces Pi's request. One mapping from Pi's request to CWA items serves both Pi runtimes.                                                                                       |
| Pi runtimes                            | `crash-resume` runs on Pi Durable, which is experimental and has no prompt of its own; the scenario uses the prompt and tools of the coding-agent example that ships with it. `overflow` and `prompt-injection` run on the Pi coding agent. Each run file names its package under `provenance.pi`.                                                                      |
| Model                                  | A local server on `127.0.0.1` returns fixed replies in the Anthropic Messages format and keeps every request body. Both runs get the same reply, except the one call of `prompt-injection` that shows two model outputs. No reply asks for a destructive command.                                                                                                       |
| Token counts                           | The server reports input tokens as UTF-8 bytes divided by 4, rounded up, the `estimate-utf8/v1` tokenizer the snapshots name. Pi's compaction therefore reacts to the same count the assembler budgets with.                                                                                                                                                            |
| What Pi's side shows                   | The request body the server received, unchanged. Blocks, compaction events and the replay comparison are computed from the captured requests.                                                                                                                                                                                                                           |
| Slots filled                           | Instructions, capabilities, history, tool results and the query. Pi keeps no task state and no memory, and the extension invents none.                                                                                                                                                                                                                                  |
| Authority                              | Each system-prompt section and tool definition is `governing`. User messages are `user`. Assistant messages are model output and carry `untrusted`. Tool results are `observation` with `injection_risk` `untrusted_content`.                                                                                                                                           |
| Shorter form of a log                  | The extension computes a variant of a tool result over 256 tokens: its failure, error and summary lines, kept when at most half the size. The assembler decides whether to use it.                                                                                                                                                                                      |
| Budget                                 | `budget.input` is the model's context window less its output limit. `reserved_output` is the output limit. `margin_percent` is 10.                                                                                                                                                                                                                                      |
| Cap on tool results                    | The route policy sets `max_tokens` 2,048 on `evidence.tool_results`. Without a cap the assembler fits the `overflow` scenario by swapping in variants alone and leaves nothing out, and the landing page's proof of an explained exclusion would have no turn to show.                                                                                                  |
| Freshness                              | Each item's freshness is the time the extension first saw it, to the millisecond. With whole seconds, tool results from the same second tied and the newest log was left out before an older file.                                                                                                                                                                      |
| Refusal                                | The last call of `overflow` uses the same scripted model configured with a 2,048-token window, where the instructions and tool definitions alone exceed the input budget of 1,024. The extension stops the call; the server receives nothing. Pi alone compacts and is answered.                                                                                        |
| Pi's compaction                        | Off on the run with the extension. On the run without it in `overflow`, it reserves 1,024 tokens and keeps 1,024, because Pi's defaults of 16,384 and 20,000 exceed the model's 8,192-token window.                                                                                                                                                                     |
| Stopping the process                   | The driver sends SIGKILL to the Pi Durable process when the server has received the fourth request and before any answer is written. With the extension, the snapshot of that call is already stored. The driver starts the process again on the same SQLite storage and Pi Durable resumes.                                                                            |
| Replay                                 | The extension's journal marks a call `pending` until the model answers. A `pending` call found at start-up is assembled again from its stored snapshot. The run file's `faults` and `replaysTurn` are derived from the journal and the driver's record of the stop; the recording stops when the two runs were not stopped at the same turn.                            |
| What Pi Durable sent after the restart | A request identical to the one before the stop. The run file records `replay.identical: true`, and the scenario's summary says so. The scenario therefore shows that the stored snapshot gives the same bytes, and does not show a difference on Pi's side.                                                                                                             |
| Four assemblers                        | Each stored snapshot is assembled by the Python, TypeScript, Rust and Go assemblers in four separate processes, built from clean checkouts whose commits are written to the run file. The recording stops unless the four payloads are byte-identical, the traces agree outside their volatile fields, and the hash equals the one the extension computed while Pi ran. |
| Where Pi runs                          | Under `/tmp/context-lens-recorder` by default, because Pi writes its install path and working directory into its system prompt. The run file is refused when it contains the user name, the home directory, the host name or the value of a secret-like environment variable.                                                                                           |
| Separate package                       | `recorder/` has its own `package.json` and lockfile with exact versions. The app's install does not include Pi.                                                                                                                                                                                                                                                         |
| Formatting                             | Biome does not format `public/runs/`, as it does not format `fixtures/`: the files are written by the recorder.                                                                                                                                                                                                                                                         |

Differences from what the build plan assumed:

| Assumed                                                                      | Found                                                                                                                                                  | What was done                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The payload can be returned from Pi's request hook as it is.                 | The `cwa-messages/v1` payload is a JSON document of `system`, `tools` and `messages` entries, each with an id and text. A provider does not accept it. | The extension builds a provider request from the entries: each system entry's text as a system block, each tools entry's text parsed back into a tool definition, the message's text as one user message.                                                  |
| The run file needs no record of what was sent on the run with the extension. | What the server received on that run is a request built from the payload, a second representation of the same content.                                 | Format 0.2.1 adds the optional `cwa.request`. The checker fails a file where it holds anything but the payload's entries, so the stored request cannot drift from the payload. The run view does not display it; a reader finds it in the downloaded file. |
| Pi's request differs after a crash.                                          | Pi Durable rebuilt an identical request.                                                                                                               | The data is kept and the scenario's summary changed.                                                                                                                                                                                                       |
| Over budget, the assembler leaves the long logs out.                         | It first swaps a compressible item for its variant, and leaves an item out only when a cap or the budget still cannot be met.                          | The recorded trace is shown as it is: two logs compressed, one earlier tool result excluded as `over_budget`.                                                                                                                                              |

The run-file format changed from 0.2.0 to 0.2.1. The loader accepts any 0.2.x file, so the fixtures stay at 0.2.0.

The assembler package is now imported in two places: the verification worker in the app, and `recorder/src/cwa/extension.mjs`, which runs inside Pi while recording and is not part of the built site.

Recorded files are larger than the fixtures (201 KB, 637 KB and 280 KB) because each turn holds Pi's full request, the request sent with the extension, the snapshot and the payload. The largest payload is 14 KB, under the 256 KB at which the schema asks for `payload.href` in place of `payload.text`.

Open points:

| Point                                   | State                                                                                                                                                                      |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recordings are not byte-reproducible    | Times and the durations Python's test runner prints differ between recordings, so hashes of turns holding those logs differ too. Each recording is consistent with itself. |
| Pi Durable's prompt                     | The scenario's two prompt sections come from Pi Durable's example. A different application on Pi Durable would send a different system prompt.                             |
| A difference on Pi's side after a crash | Not observed. Pi Durable stores the conversation before it sends a request, and rebuilt the same request from it.                                                          |

## 2026-12-27 · Tablet widths and the narrow-screen notice

The design covers 1440 by 900 only. Widths below 1280 pixels were built from the breakpoint rules, without a drawing.

| Point                                   | Decision                                                                                                                                                                                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Under 768 pixels                        | The run route renders `RunViewNarrow` in place of `RunView`: the top bar with the scenario's title and the staged chip, then the sentence "The run view needs a wider screen. Open the receipt for this turn instead." The second sentence is the link. |
| Which receipt                           | The turn the address names, read with the same rule as the run view: an absent or unknown turn is the first turn.                                                                                                                                       |
| How the width is read                   | `useNarrowScreen` watches the media query `(width < 768px)`, built from `--cl-size-breakpoint-narrow`. A stylesheet cannot read a custom property in a media query, and hiding the shell with CSS would leave its shortcuts, timer and worker running.  |
| Resizing                                | Crossing the width mounts or unmounts the run view. The address keeps the turn, the tab and the selected item; verification results and the pane widths start again.                                                                                    |
| Loading, invalid file, unknown scenario | Unchanged under 768 pixels. Each is a short message that fits. The notice needs the loaded file to know the turn.                                                                                                                                       |
| 768 to 1279 pixels                      | The breadcrumb keeps the width of its content, so the controls wrap to a second row when both do not fit. Before this change the breadcrumb shrank to nothing at 768 pixels and the controls covered the title.                                         |
| Phone widths                            | The staged chip wraps below the title. The wordmark does not break across lines.                                                                                                                                                                        |
| Static pages                            | No change was needed. Their grids already wrap, and the receipt's trace table scrolls inside its own box.                                                                                                                                               |

Token added: `--cl-size-breakpoint-narrow`, 768px, read by script.

## 2026-12-27 · Browser tests on the recorded runs

`pnpm test:e2e` runs on the fixture build, whose files state the cases the app must handle. A second suite, `pnpm test:recorded`, runs on the production build, whose run files are the ones that ship.

| Point                    | Decision                                                                                                                                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What it reads            | `tests/recorded/runs.ts` reads `public/runs/*.run.json`. Each test takes its turn numbers, refusal reasons, replayed turns and faults from those files, so a new recording needs no test change.                                   |
| What it covers           | Every turn of every scenario opens and verifies in Chromium, Firefox and WebKit. A refused turn has no payload to hash. The kill and resume flow follows the recorded fault. The three tabs of every turn render without an error. |
| Page tests               | `tests/e2e/pages.spec.ts` and `tests/e2e/static-site.spec.ts` run in both suites. Two tests there named fixture values; they now read them from the served run file.                                                               |
| No third-party request   | One test opens every page and every turn and fails on a request to any other origin.                                                                                                                                               |
| Against a running server | With `CONTEXT_LENS_BASE_URL` set, the suite starts no server and `tests/recorded/server.spec.ts` also runs. It checks the headers, cache rules, 404s and compression of the server named.                                          |
| Expected policy          | The server tests compute the expected document policy from the inline scripts of the fallback page the server sends, so they need no build on the machine that runs them.                                                          |

## 2026-12-27 · Container image and web server

The site is served by nginx in a container. The image is built in two stages by `deploy/Containerfile`.

| Point                       | Decision                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build stage                 | `docker.io/library/node:26-bookworm-slim`. Debian, because Playwright installs Chromium's system libraries there and the build draws the share images with Chromium.                                                                                                                                                                                    |
| Other architectures         | The build stage is `FROM --platform=${BUILDPLATFORM}`, so it runs on the build machine's architecture whatever `--platform` names. Its output is static files. The serve stage runs no command, so it needs no emulation. Before this, an `amd64` build on an Arm machine stopped when Chromium crashed under emulation while drawing the share images. |
| Serve stage                 | `docker.io/nginxinc/nginx-unprivileged:1.30.6`. It listens on 8080 and keeps its pid file under `/tmp` without changes.                                                                                                                                                                                                                                 |
| Pinning                     | Both images are named by the digest of their multi-architecture index. A newer base image is taken by changing the digest in the `Containerfile`.                                                                                                                                                                                                       |
| pnpm                        | The Node image has no corepack. The build installs pnpm with npm at the version `packageManager` names.                                                                                                                                                                                                                                                 |
| Production gate             | The image build runs `pnpm build`, which checks `public/runs` first. Checked: an image build with a fixture copied into `public/runs` stops with `"assembled" is not allowed in a production build`.                                                                                                                                                    |
| Public origin               | Build argument `CONTEXT_LENS_ORIGIN`, the variable `build-mode.ts` reads.                                                                                                                                                                                                                                                                               |
| Policies                    | `scripts/build-csp.mjs` writes `build/csp/nginx-policy.conf`, an nginx `map` from the request path to the policy. The image copies it to `/etc/nginx/policy.conf`. The script fails when a policy holds a character that an nginx string cannot carry.                                                                                                  |
| Headers in every location   | nginx drops inherited `add_header` lines in a location that has its own. Each location therefore includes `deploy/headers.conf`.                                                                                                                                                                                                                        |
| Entry point                 | `nginx -g "daemon off;"`. The base image's entry-point script edits files under `/etc/nginx`, which fails on a read-only root file system.                                                                                                                                                                                                              |
| User                        | `USER 1001`, and no file in the image depends on it. Checked with user id 54321, group 0, `--read-only`, `--cap-drop ALL` and a 32 MB tmpfs at `/tmp`.                                                                                                                                                                                                  |
| Redirects                   | `absolute_redirect off`. Behind the router nginx sees port 8080, and an absolute redirect would name it.                                                                                                                                                                                                                                                |
| `.data` files               | A location for paths ending in `.data` answers 404 when the file is missing. Without it the fallback page would be returned and the visitor would see "This page could not be shown".                                                                                                                                                                   |
| Files left out of the image | `.containerignore` excludes everything and then allows the paths the build reads. A file that is not tracked cannot enter the image through the build context.                                                                                                                                                                                          |
| Size                        | 182 MB. A running container used 4 MB of memory.                                                                                                                                                                                                                                                                                                        |

The first draft of these files was changed in five places: the origin variable was named `PUBLIC_ORIGIN`, which the app does not read; the gate ran on `fixtures/`, which can never pass it; the build stage installed no browser; the policy was written out in `nginx.conf` without the build's script hashes; and a missing `.data` file got the fallback page.

Checked against the running container: the 66 browser tests of the recorded suite and the 9 server tests pass, on the `arm64` image and on the `amd64` image. The `amd64` image was built and run on an Arm machine under emulation, where each nginx worker logs `io_setup() failed (38: Function not implemented)` at start and then serves. That message does not appear on the `arm64` image. The `amd64` image has not been run on an `amd64` machine.

## 2026-12-27 · OpenShift manifests

| Point                         | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Namespace                     | `cwa-lens`, the namespace the site was deployed to. The first choice was `context-lens`. The kustomization sets it and does not create it, so applying the manifests needs no cluster-wide permission.                                                                                                                                                                                                                                            |
| Image                         | `quay.io/contextwindowarchitecture/context-lens-app`, by digest. The first choice was a repository on `ghcr.io`; the image was pushed to Quay instead. The kustomization holds the digest of the pushed `amd64` image, `sha256:8bfcda7f…0d64`, read from the registry.                                                                                                                                                                            |
| Pull secret                   | The repository is private. The Deployment's pod names `imagePullSecrets: context-lens-app-pull`. The secret is created by hand in the namespace and is not in the manifests, because it holds a credential. Chosen over linking the secret to the default service account, which is a cluster-side step the manifests would not show.                                                                                                             |
| Release tag                   | A release is pushed under a tag used once, the short commit id. Quay removes an image that no tag points to after the repository's time-machine period, so a digest pushed only as `latest` stops resolving some time after the next push.                                                                                                                                                                                                        |
| Replicas                      | Two, with `maxUnavailable: 0`, a PodDisruptionBudget of one, and a spread across nodes that is preferred and not required.                                                                                                                                                                                                                                                                                                                        |
| Security context              | Non-root, no user id set, `RuntimeDefault` seccomp, no privilege escalation, read-only root file system, all capabilities dropped, no service account token. This is what the `restricted-v2` security context constraint admits.                                                                                                                                                                                                                 |
| Writable path                 | An `emptyDir` of at most 32 MB at `/tmp`.                                                                                                                                                                                                                                                                                                                                                                                                         |
| Resources                     | Requests of 20 millicores and 32 MB, a memory limit of 128 MB and no processor limit.                                                                                                                                                                                                                                                                                                                                                             |
| Route                         | Host `context-lens-app.contextwindowarchitecture.io`, edge termination, `insecureEdgeTerminationPolicy: Redirect`.                                                                                                                                                                                                                                                                                                                                |
| Certificate                   | A cert-manager `Certificate` writes the Secret `context-lens-app-tls`, and the Route names it in `spec.tls.externalCertificate`. The key is ECDSA P-256 and is replaced at each renewal. This replaces the first choice, two issuer annotations read by cert-manager's openshift-routes controller: another site on the same cluster already uses a `Certificate` with this issuer, no extra controller is needed, and the key stays in a Secret. |
| Router's access to the Secret | A Role and RoleBinding give the service account `router` in `openshift-ingress` get, list and watch on that one Secret by name. OpenShift rejected the Route without them: `router serviceaccount does not have permission to get this secret`.                                                                                                                                                                                                   |
| First apply                   | Two runs. OpenShift also rejects the Route while the Secret does not exist, and cert-manager writes it only after the `Certificate` is created. The first run creates everything else and fails on the Route; the second run, after the certificate is ready, creates the Route.                                                                                                                                                                  |
| Not in the manifests          | cert-manager, the `Issuer` named `letsencrypt` in `cwa-lens`, and the pull secret. An issuer holds an account address and belongs to whoever runs the cluster.                                                                                                                                                                                                                                                                                    |
| Transport header              | nginx sends `Strict-Transport-Security` itself. The header is the same on a cluster where the router does not add it.                                                                                                                                                                                                                                                                                                                             |

Checked without a cluster: `kustomize build deploy/base` succeeds; the seven objects pass schema validation with unknown fields forbidden, the Route against the schema OpenShift publishes for it and the `Certificate` against cert-manager's; and the Deployment's pod was started with `podman kube play`, where it ran with a read-only root file system, no capabilities and a memory limit of 128 MB, and its probes reported healthy.

Checked on the cluster: an apply of the first version created the Service, the Deployment and the PodDisruptionBudget in `cwa-lens`, and OpenShift rejected the Route for the two reasons above.

Not checked: an apply of the manifests as they are now, issuance of the certificate, the running pods, and the redirect from HTTP. The README lists the commands.

## 2026-12-27 · Open, deferred and accepted points at release

Owner of every deferred and open point: Melvin Hillsman.

| Point                                      | State    | Detail                                                                                                                                                                                                                  |
| ------------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment to the cluster                  | Open     | The `amd64` image is in the registry, and the Service, Deployment and PodDisruptionBudget exist in `cwa-lens`. The Route does not exist yet, so the site does not answer at its address.                                |
| The pushed image has only the tag `latest` | Open     | The next push of `latest` leaves the deployed digest without a tag, and Quay then removes it after the time-machine period. Push the same image under a second tag, or deploy the next release before that period ends. |
| Certificate for the Route                  | Open     | The `Certificate` and the router's access are in the manifests. Issuance has not been observed: it needs the `Issuer` named `letsencrypt` in `cwa-lens`.                                                                |
| Live mode                                  | Deferred | The top bar shows "Live" as locked. Nothing behind it is built.                                                                                                                                                         |
| The moving landing hero                    | Deferred | The landing page shows one still turn. A loop that plays a scenario was not built.                                                                                                                                      |
| Design drawings                            | Deferred | The drawings were made before the vocabulary was fixed and were not redrawn. The app follows the written specification where the two differ.                                                                            |
| Widths below 1280 pixels                   | Accepted | Built from the breakpoint rules without a drawing. See "Tablet widths and the narrow-screen notice".                                                                                                                    |
| Long lists                                 | Accepted | `content-visibility` applies above 200 rows. The largest recorded turn offers 21 items, so no recorded run reaches it. The rule is covered by a test on generated data only.                                            |
| Bar animation                              | Accepted | Segments change width over the standard duration and do not animate under `prefers-reduced-motion`.                                                                                                                     |
| Slot colors                                | Accepted | Color is a second cue. Every slot is also named in text.                                                                                                                                                                |
| A difference on Pi's side after a crash    | Accepted | Not observed in the recording: Pi Durable rebuilt the same request. The crash scenario shows the CWA side's replay proof and an identical Pi side.                                                                      |
| Recordings are not byte-reproducible       | Accepted | Times in tool output differ between recordings. Each recording is consistent with itself, and the check runs on every build.                                                                                            |
| Scripted model                             | Accepted | Every run uses scripted replies. The landing page and the run view say so.                                                                                                                                              |
| The worker's policy allows `unsafe-eval`   | Accepted | It applies inside the verification worker only. The document's policy does not allow it. See "The assembler runs in a worker that has its own policy".                                                                  |
| Base image updates                         | Open     | The two base images are pinned by digest and nothing updates the digests. A new nginx or Node release reaches the image only when someone changes them.                                                                 |
