# Development

Prerequisites, commands, the layout of the repository, the data layer and the components.

## Prerequisites

| Tool    | Version                                              |
| ------- | ---------------------------------------------------- |
| Node.js | 26 (see `.node-version`); 22.22 or later is required |
| pnpm    | 12 (see `packageManager` in `package.json`)          |

Recording the run files again needs more tools; `recorder/README.md` lists them. Building the container image needs podman, and applying the manifests needs `oc`; [Deployment](deployment.md) gives the commands.

`pnpm build` and `pnpm build:fixtures` draw the share images with Chromium. The browser tests need Chromium, Firefox and WebKit. Install them once:

```bash
pnpm exec playwright install chromium firefox webkit
```

## Commands

| Command                                        | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`                                 | Installs dependencies                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `pnpm dev`                                     | Starts the development server in fixture mode: run files come from `fixtures/` and `/dev/components` exists                                                                                                                                                                                                                                                                                                                                           |
| `pnpm build`                                   | Checks the run files in `public/runs` and requires them to be recorded, then writes the static site to `build/client`, one share image per receipt to `build/client/og/`, and three Content-Security-Policy files to `build/csp/`: `document-policy.txt` for pages, `worker-policy.txt` for the verification worker script, and `nginx-policy.conf`, which holds both as an nginx `map` for the container image                                       |
| `pnpm build:fixtures`                          | Writes a fixture build to `build-fixtures/`: run files from `fixtures/` at `/runs/`, the pages and share images built from them, plus the `/dev/components` route. For development and tests; never deployed.                                                                                                                                                                                                                                         |
| `pnpm typecheck`                               | Generates route types in fixture mode, where every route is registered, then runs the TypeScript compiler                                                                                                                                                                                                                                                                                                                                             |
| `pnpm lint`                                    | Checks linting and formatting with Biome                                                                                                                                                                                                                                                                                                                                                                                                              |
| `pnpm format`                                  | Applies Biome's formatting and safe fixes                                                                                                                                                                                                                                                                                                                                                                                                             |
| `pnpm test`                                    | Runs the unit tests with Vitest                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `pnpm test:e2e`                                | Runs `pnpm build:fixtures`, then the browser tests with Playwright against `build-fixtures/client`, served with the generated policies. Verification tests run in Chromium, Firefox and WebKit; the others run in Chromium.                                                                                                                                                                                                                           |
| `pnpm test:recorded`                           | Runs `pnpm build`, then the browser tests in `tests/recorded/` and the page tests against `build/client`, which holds the recorded run files. With `CONTEXT_LENS_BASE_URL` set, `pnpm exec playwright test -c playwright.recorded.config.ts` runs the same tests against that server and adds the web-server tests. A failed test leaves a trace with its network requests in `test-results/`; open it with `pnpm exec playwright show-trace <file>`. |
| `pnpm check:runs`                              | Checks every run file in `fixtures/`: schemas, invariants, and that `index.json` matches                                                                                                                                                                                                                                                                                                                                                              |
| `pnpm generate`                                | Regenerates the types and validators in `app/lib/runfile/generated/` from `schema/`                                                                                                                                                                                                                                                                                                                                                                   |
| `pnpm check:generated`                         | Exits with status 1 when the generated files differ from what `schema/` produces                                                                                                                                                                                                                                                                                                                                                                      |
| `pnpm build:index`                             | Rewrites `fixtures/index.json` from the run files                                                                                                                                                                                                                                                                                                                                                                                                     |
| `pnpm record`                                  | Records the three scenarios on Pi and writes `public/runs/`. Needs `CWA_SRC` and the tools in `recorder/README.md`.                                                                                                                                                                                                                                                                                                                                   |
| `pnpm record:trial <scenario id> [option ...]` | Runs one scenario with a model that is not scripted and writes a report outside the repository. Writes no run file. Needs the `CONTEXT_LENS_MODEL_*` variables and the sandbox's image in `recorder/README.md`, and podman with its machine running. The options are in `recorder/README.md`.                                                                                                                                                         |
| `pnpm release v1.2.3`                          | Starts a release: sets the image tag in `deploy/base/kustomization.yaml`, commits it, creates a signed tag and pushes `main` and the tag together. `--dry-run` only checks. See `docs/deployment.md`.                                                                                                                                                                                                                                                 |

`pnpm build` prints one line for each prerendered page, for example `Prerender (html): / -> build/client/index.html`.

## Dependency updates

`.github/dependabot.yml` has Dependabot open pull requests once a month, and CI tests each one.

| What                                  | Pull requests                                            | Held back                                                      |
| ------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------- |
| Base images in `deploy/Containerfile` | One for both                                             | A new Node major; nginx above 1.30                             |
| Actions in `.github/workflows/`       | One for all                                              | Nothing                                                        |
| Packages in `package.json`            | One for minor and patch releases; one for each new major | `@contextwindowarchitecture/assembler`; `@types/node` above 26 |

The packages in `recorder/package.json` are updated by hand, together with a new recording (`pnpm record`; see `recorder/README.md`).

## Layout

| Path                          | Contents                                                                                                                                                                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`                        | Routes, root layout, stylesheets and fonts                                                                                                                                                                                               |
| `app/lib/runfile/`            | Run-file types, loader, CWA contract lookups and formatting                                                                                                                                                                              |
| `app/components/`             | Components, each with a CSS Module                                                                                                                                                                                                       |
| `app/features/dev/`           | The component gallery and its sample data. Fixture builds only.                                                                                                                                                                          |
| `app/features/pages/`         | The static pages: their stylesheet, the landing hero, the share card, the rules that pick the landing page's turns, and the copy-button script                                                                                           |
| `app/features/run/`           | The run view: `derive.ts` computes displayed values from one turn, `reducer.ts` holds the view state, `url-state.ts` reads and writes the address, `hooks.ts` connects the state to the browser, `RunView.tsx` and `panes.tsx` render it |
| `app/features/verify/`        | Verification: the check sequence, its status sentences, the worker that runs the assembler, and the shims the assembler needs in a browser                                                                                               |
| `build-mode.ts`               | Selects a production or fixture build from `CONTEXT_LENS_RUNS`, names the run directory and the public origin, and lists the turns to prerender                                                                                          |
| `tokens/`                     | Design tokens: `tokens.json` is the source, `tokens.css` is what the app loads                                                                                                                                                           |
| `schema/run-file.schema.json` | JSON Schema for the run-file format                                                                                                                                                                                                      |
| `schema/cwa/`                 | CWA schemas and contract data, copied unmodified at the commit in `cwa.lock.json`                                                                                                                                                        |
| `fixtures/`                   | Three scenario run files for development and tests                                                                                                                                                                                       |
| `public/runs/`                | The three recorded run files and their index. Written by the recorder; a production build reads only these.                                                                                                                              |
| `recorder/`                   | Records the scenarios on Pi and writes `public/runs/`. A separate package with its own lockfile; see `recorder/README.md`.                                                                                                               |
| `tools/check-run-files.mjs`   | Run-file invariant checker                                                                                                                                                                                                               |
| `scripts/`                    | Build and test helpers                                                                                                                                                                                                                   |
| `tests/unit/`, `tests/e2e/`   | Unit tests, and browser tests that run on the fixture build                                                                                                                                                                              |
| `tests/recorded/`             | Browser tests that run on the production build and its recorded run files, and web-server tests that run against a server named by `CONTEXT_LENS_BASE_URL`                                                                               |
| `deploy/`                     | `Containerfile`, `nginx.conf`, `headers.conf`, and the OpenShift manifests in `deploy/base/`                                                                                                                                             |
| `docs/`                       | This documentation. `decisions.md` holds the decisions made during the build and the open issues; `images/` holds the picture the README shows.                                                                                          |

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
