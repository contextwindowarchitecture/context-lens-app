# Context Lens

Context Lens is a web app that shows what an AI agent's model was sent on each call, the assembler's decision for each context item, and proof that re-assembling the same snapshot produces the same bytes. It is for engineers evaluating [Context Window Architecture](https://contextwindowarchitecture.io/spec.html) (CWA).

The app compares [Pi](https://pi.dev) alone with Pi running a CWA assembler. It builds to static files and has no runtime server.

## Status

The project scaffold is in place: routing, static prerendering, design tokens, fonts, a generated Content-Security-Policy, and the lint, test and CI setup. The three routes render placeholders.

## Prerequisites

| Tool    | Version                                              |
| ------- | ---------------------------------------------------- |
| Node.js | 26 (see `.node-version`); 22.22 or later is required |
| pnpm    | 12 (see `packageManager` in `package.json`)          |

The browser tests need Chromium. Install it once:

```bash
pnpm exec playwright install chromium
```

## Commands

| Command           | What it does                                                 |
| ----------------- | ------------------------------------------------------------ |
| `pnpm install`    | Installs dependencies                                        |
| `pnpm dev`        | Starts the development server                                |
| `pnpm build` | Writes the static site to `build/client` and its Content-Security-Policy to `build/csp/document-policy.txt` |
| `pnpm typecheck`  | Generates route types, then runs the TypeScript compiler     |
| `pnpm lint`       | Checks linting and formatting with Biome                     |
| `pnpm format`     | Applies Biome's formatting and safe fixes                    |
| `pnpm test`       | Runs the unit tests with Vitest                              |
| `pnpm test:e2e` | Builds the site, then runs the browser tests with Playwright against the built files, served with the generated policy |
| `pnpm check:runs` | Checks the invariants of every run file in `fixtures/`       |

`pnpm build` prints one line for each prerendered page, for example `Prerender (html): / -> build/client/index.html`.

## Pages and scripts

| Kind of page | Routes | Scripts |
|---|---|---|
| Prerendered | `/`, `/receipts/:scenarioId/:turn` | None. The page is static HTML. Its route exports `handle = { staticPage: true }`. |
| Rendered in the browser | `/run/:scenarioId` and any path that is not a file | The web server returns `build/client/__spa-fallback.html`, which starts the app. |

The policy allows inline scripts only by hash, and only the fallback page has any. `pnpm build` fails when another page contains an inline script or when any page contains an inline style. The reasons are in `docs/decisions.md`.

## Layout

| Path                          | Contents                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------- |
| `app/`                        | Routes, root layout, stylesheets and fonts                                        |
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

The files in `fixtures/` are development data. Their CWA side is real assembler output on hand-written snapshots. Their Pi side is hand-written. A production build must contain only run files recorded from a running system on both sides:

```bash
node tools/check-run-files.mjs --require-recorded fixtures/*.run.json
```

This command exits with a non-zero status on the fixtures.

Text inside run files is untrusted input. One fixture contains a prompt-injection sentence as test content. The app renders run-file text as plain text only.

## License

Apache License 2.0. See `LICENSE`. Third-party material is listed in `NOTICE`.
