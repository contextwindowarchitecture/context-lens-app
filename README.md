# Context Lens

Context Lens is a web app that shows what an AI agent's model was sent on each call, the assembler's decision for each context item, and proof that re-assembling the same snapshot produces the same bytes. It is for engineers evaluating [Context Window Architecture](https://contextwindowarchitecture.io/spec.html) (CWA).

The app compares [Pi](https://pi.dev) alone with Pi running a CWA assembler. It builds to static files and has no runtime server.

## Status

The scaffold, the data layer and the component library are in place. The scaffold covers routing, static prerendering, design tokens, fonts, a generated Content-Security-Policy, and the lint, test and CI setup. The data layer loads and validates run files and computes every displayed value from them. The component library is in `app/components/`; the gallery at `/dev/components` shows each component in each state. The three product routes still render placeholders.

## Prerequisites

| Tool    | Version                                              |
| ------- | ---------------------------------------------------- |
| Node.js | 26 (see `.node-version`); 22.22 or later is required |
| pnpm    | 12 (see `packageManager` in `package.json`)          |

The browser tests need Chromium. Install it once:

```bash
pnpm exec playwright install chromium firefox webkit
```

## Commands

| Command                | What it does                                                                                                                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`         | Installs dependencies                                                                                                                                                                    |
| `pnpm dev`             | Starts the development server in fixture mode: run files come from `fixtures/` and `/dev/components` exists                                                                              |
| `pnpm build`           | Checks the run files in `public/runs` and requires them to be recorded, then writes the static site to `build/client` and its Content-Security-Policy to `build/csp/document-policy.txt` |
| `pnpm build:fixtures`  | Writes a fixture build to `build-fixtures/`: run files from `fixtures/` at `/runs/`, plus the `/dev/components` route. For development and tests; never deployed.                        |
| `pnpm typecheck`       | Generates route types, then runs the TypeScript compiler                                                                                                                                 |
| `pnpm lint`            | Checks linting and formatting with Biome                                                                                                                                                 |
| `pnpm format`          | Applies Biome's formatting and safe fixes                                                                                                                                                |
| `pnpm test`            | Runs the unit tests with Vitest                                                                                                                                                          |
| `pnpm test:e2e`        | Runs `pnpm build:fixtures`, then the browser tests with Playwright against `build-fixtures/client`, served with the generated policy                                                     |
| `pnpm check:runs`      | Checks every run file in `fixtures/`: schemas, invariants, and that `index.json` matches                                                                                                 |
| `pnpm generate`        | Regenerates the types and validators in `app/lib/runfile/generated/` from `schema/`                                                                                                      |
| `pnpm check:generated` | Exits with status 1 when the generated files differ from what `schema/` produces                                                                                                         |
| `pnpm build:index`     | Rewrites `fixtures/index.json` from the run files                                                                                                                                        |

`pnpm build` prints one line for each prerendered page, for example `Prerender (html): / -> build/client/index.html`.

## Pages and scripts

| Kind of page            | Routes                                             | Scripts                                                                                                                              |
| ----------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Prerendered             | `/`, `/receipts/:scenarioId/:turn`                 | None. The page is static HTML. Its route exports `handle = { staticPage: true }`.                                                    |
| Rendered in the browser | `/run/:scenarioId` and any path that is not a file | The web server returns `build/client/__spa-fallback.html`, which starts the app.                                                     |
| Fixture build only      | `/dev/components`                                  | As rendered in the browser. The route is registered only when `CONTEXT_LENS_RUNS=fixtures`; `pnpm build` output does not contain it. |

The policy allows inline scripts only by hash, and only the fallback page has any. `pnpm build` fails when another page contains an inline script or when any page contains an inline style. The reasons are in `docs/decisions.md`.

## Layout

| Path                          | Contents                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------- |
| `app/`                        | Routes, root layout, stylesheets and fonts                                        |
| `app/lib/runfile/`            | Run-file types, loader, CWA contract lookups and formatting                       |
| `app/components/`             | Components, each with a CSS Module                                                |
| `app/features/dev/`           | The component gallery and its sample data. Fixture builds only.                   |
| `app/features/run/derive.ts`  | Functions that compute displayed values from one turn                             |
| `build-mode.ts`               | Selects a production or fixture build from `CONTEXT_LENS_RUNS`                    |
| `tokens/`                     | Design tokens: `tokens.json` is the source, `tokens.css` is what the app loads    |
| `schema/run-file.schema.json` | JSON Schema for the run-file format                                               |
| `schema/cwa/`                 | CWA schemas and contract data, copied unmodified at the commit in `cwa.lock.json` |
| `fixtures/`                   | Three scenario run files for development and tests                                |
| `tools/check-run-files.mjs`   | Run-file invariant checker                                                        |
| `scripts/`                    | Build and test helpers                                                            |
| `tests/unit/`, `tests/e2e/`   | Unit tests and browser tests                                                      |
| `docs/decisions.md`           | Decisions made during the build, and open issues                                  |

## Run files

A run file (`*.run.json`) holds one scenario and is the only data the app reads. Each turn embeds a CWA snapshot, trace and payload exactly as the assemblers produced them.

The files in `fixtures/` are development data. Their CWA side is real assembler output on hand-written snapshots. Their Pi side is hand-written. A production build must contain only run files recorded from a running system on both sides. `pnpm build` applies that rule to the run files in `public/runs`, which holds none yet. The same rule applied to the fixtures exits with status 1:

```bash
pnpm check:runs --require-recorded
```

`pnpm check:runs` runs three checks on a directory of run files:

| Check      | What it covers                                                                                                             | Implemented in              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Schema     | The wrapper against `schema/run-file.schema.json`; each turn's snapshot and trace against the CWA schemas in `schema/cwa/` | `app/lib/runfile/load.ts`   |
| Invariants | Thirteen rules a schema cannot express, such as the payload hash matching the payload text                                 | `tools/check-run-files.mjs` |
| Index      | `index.json` equals what the run files generate                                                                            | `scripts/build-index.mjs`   |

Text inside run files is untrusted input. One fixture contains a prompt-injection sentence as test content. The app renders run-file text as plain text only.

## Data layer

| Module                        | Contents                                                                                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `app/lib/runfile/generated/`  | TypeScript types and precompiled validators, generated from `schema/`. Do not edit; run `pnpm generate`.                                  |
| `app/lib/runfile/types.ts`    | The run file as the loader returns it. CWA snapshots and traces keep CWA's field names.                                                   |
| `app/lib/runfile/load.ts`     | `loadRunFile(url)` and `parseRunFile(text)`. The only module that parses a run file.                                                      |
| `app/lib/runfile/contract.ts` | Reason text and requirement, slot defaults, authority roles and planes, read from `schema/cwa/contract/`                                  |
| `app/lib/runfile/format.ts`   | Grouped numbers, truncated hashes, slot labels, counts. Locale `en-US`.                                                                   |
| `app/lib/runfile/payload.ts`  | `payloadSections(text, renderer)`: a structured payload as System, Tools and Messages entries, for display only                           |
| `app/lib/paths.ts`            | Paths of run files, run views and receipts, built from a validated scenario id                                                            |
| `app/features/run/derive.ts`  | Slot totals, wrappers, margin, bar segments, groups, reason lines, effective tier and statuses, computed from a turn's snapshot and trace |
| `app/features/run/diff.ts`    | Word-level change ranges for a line diff                                                                                                  |

The loader returns `{ ok: true, run }` with a frozen run, or `{ ok: false, error }`. An error has a `kind`, a JSON Pointer `path` to the field, and a `message` that starts with the field name:

```text
turns[0].cwa.payload.sha256: must match pattern "^[0-9a-f]{64}$"
turns[1].cwa.snapshot.budget.input: is missing (CWA snapshot schema, #/properties/budget/required)
version: "0.1.0" is not supported. This build reads 0.2.x.
```

After a change to a file in `schema/`, run `pnpm generate` and commit the result. After a change to a run file in `fixtures/`, run `pnpm build:index`. CI fails when either output is out of date.

## Components

`app/components/` holds every component of the app. Components are styled with CSS Modules in the same folder.

View them with the development server:

```bash
pnpm dev
```

Then open `http://localhost:5173/dev/components`. The gallery reads the three fixture run files through the loader. Where the fixtures lack a state, such as a hash mismatch or a check in progress, the gallery changes a copy of fixture data and names the sample as changed. The sample data is in `app/features/dev/samples.ts`.

Rules for a component, each checked by a test:

| Rule                                                                                     | Check                                                                                                                                                  |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Every color, size and duration in a stylesheet is a token from `tokens/tokens.css`       | `tests/unit/component-styles.test.ts` scans every stylesheet under `app/` for literal values                                                           |
| No component sets a `style` attribute, so each one works on a page that ships no scripts | The same test scans every `.tsx` file; `tests/unit/components.test.tsx` scans the rendered markup                                                      |
| Text from a run file is rendered as text nodes                                           | Biome reports `dangerouslySetInnerHTML` as an error; `tests/unit/components.test.tsx` checks that fixture text containing `<` is not written as markup |
| A status has an icon and a visible text label                                            | `tests/unit/components.test.tsx`                                                                                                                       |
| The gallery has no axe violations                                                        | `tests/e2e/components.spec.ts`                                                                                                                         |

A value that must change at run time, such as a pane width, is set as a CSS custom property from an effect. The Content-Security-Policy allows that and blocks `style` attributes in served HTML.

## License

Apache License 2.0. See `LICENSE`. Third-party material is listed in `NOTICE`.
