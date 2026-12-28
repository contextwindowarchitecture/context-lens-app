# Context Lens

Context Lens is a web app that shows what an AI agent's model was sent on each call, the assembler's decision for each context item, and proof that re-assembling the same snapshot produces the same bytes. It is for engineers evaluating [Context Window Architecture](https://contextwindowarchitecture.io/spec.html) (CWA).

The app compares [Pi](https://pi.dev) alone with Pi running a CWA assembler. It builds to static files and has no runtime server.

## Status

The scaffold, the data layer, the component library, the run view and the static pages are in place. The scaffold covers routing, static prerendering, design tokens, fonts, a generated Content-Security-Policy, and the lint, test and CI setup. The data layer loads and validates run files and computes every displayed value from them. The component library is in `app/components/`; the gallery at `/dev/components` shows each component in each state. The run view at `/run/:scenarioId` shows one scenario turn by turn and verifies each turn in the browser. The landing page, the scenario picker, one receipt per turn and the receipts index are prerendered from the run files. Three recorded run files are in `public/runs/`, and `pnpm build` writes those pages from them; `pnpm build:fixtures` writes them from the fixtures. `recorder/` holds the program that recorded them. `deploy/` holds the container image definition, the nginx configuration and the OpenShift manifests; the image runs on OpenShift at `https://context-lens-app.contextwindowarchitecture.io`.

## Prerequisites

| Tool    | Version                                              |
| ------- | ---------------------------------------------------- |
| Node.js | 26 (see `.node-version`); 22.22 or later is required |
| pnpm    | 12 (see `packageManager` in `package.json`)          |

Recording the run files again needs more tools; `recorder/README.md` lists them. Building the container image needs podman, and applying the manifests needs `oc`; the Deployment section gives the commands.

`pnpm build` and `pnpm build:fixtures` draw the share images with Chromium. The browser tests need Chromium, Firefox and WebKit. Install them once:

```bash
pnpm exec playwright install chromium firefox webkit
```

## Commands

| Command                | What it does                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`         | Installs dependencies                                                                                                                                                                                                                                                                                                                                                                                           |
| `pnpm dev`             | Starts the development server in fixture mode: run files come from `fixtures/` and `/dev/components` exists                                                                                                                                                                                                                                                                                                     |
| `pnpm build`           | Checks the run files in `public/runs` and requires them to be recorded, then writes the static site to `build/client`, one share image per receipt to `build/client/og/`, and three Content-Security-Policy files to `build/csp/`: `document-policy.txt` for pages, `worker-policy.txt` for the verification worker script, and `nginx-policy.conf`, which holds both as an nginx `map` for the container image |
| `pnpm build:fixtures`  | Writes a fixture build to `build-fixtures/`: run files from `fixtures/` at `/runs/`, the pages and share images built from them, plus the `/dev/components` route. For development and tests; never deployed.                                                                                                                                                                                                   |
| `pnpm typecheck`       | Generates route types in fixture mode, where every route is registered, then runs the TypeScript compiler                                                                                                                                                                                                                                                                                                       |
| `pnpm lint`            | Checks linting and formatting with Biome                                                                                                                                                                                                                                                                                                                                                                        |
| `pnpm format`          | Applies Biome's formatting and safe fixes                                                                                                                                                                                                                                                                                                                                                                       |
| `pnpm test`            | Runs the unit tests with Vitest                                                                                                                                                                                                                                                                                                                                                                                 |
| `pnpm test:e2e`        | Runs `pnpm build:fixtures`, then the browser tests with Playwright against `build-fixtures/client`, served with the generated policies. Verification tests run in Chromium, Firefox and WebKit; the others run in Chromium.                                                                                                                                                                                     |
| `pnpm test:recorded`   | Runs `pnpm build`, then the browser tests in `tests/recorded/` and the page tests against `build/client`, which holds the recorded run files. With `CONTEXT_LENS_BASE_URL` set, `pnpm exec playwright test -c playwright.recorded.config.ts` runs the same tests against that server and adds the web-server tests.                                                                                             |
| `pnpm check:runs`      | Checks every run file in `fixtures/`: schemas, invariants, and that `index.json` matches                                                                                                                                                                                                                                                                                                                        |
| `pnpm generate`        | Regenerates the types and validators in `app/lib/runfile/generated/` from `schema/`                                                                                                                                                                                                                                                                                                                             |
| `pnpm check:generated` | Exits with status 1 when the generated files differ from what `schema/` produces                                                                                                                                                                                                                                                                                                                                |
| `pnpm build:index`     | Rewrites `fixtures/index.json` from the run files                                                                                                                                                                                                                                                                                                                                                               |
| `pnpm record`          | Records the three scenarios on Pi and writes `public/runs/`. Needs `CWA_SRC` and the tools in `recorder/README.md`.                                                                                                                                                                                                                                                                                             |

`pnpm build` prints one line for each prerendered page, for example `Prerender (html): / -> build/client/index.html`.

## Pages and scripts

| Kind of page            | Routes                                                                        | Scripts                                                                                                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prerendered             | `/`, `/scenarios`, `/receipts`, `/receipts/:scenarioId/:turn`                 | No router scripts. The page is static HTML. Its route exports `handle = { staticPage: true }`. A receipt loads one script file, `assets/copy-buttons-<hash>.js`, for its copy buttons.      |
| Rendered in the browser | `/run/:scenarioId` and any path that is not a file                            | The web server returns `build/client/__spa-fallback.html`, which starts the app.                                                                                                            |
| Not found               | Any other path that is not a file, and a `/receipts/` path that was not built | Rendered in the browser from the fallback page. Shows "Receipt not found" or "Page not found" with links to `/receipts` and `/scenarios`, and asks search engines not to index the address. |
| Fixture build only      | `/dev/components`                                                             | As rendered in the browser. The route is registered only when `CONTEXT_LENS_RUNS=fixtures`; `pnpm build` output does not contain it.                                                        |

The verification worker script, `assets/verify-worker-<hash>.js`, is served with the policy in `build/csp/worker-policy.txt`; every other response gets `build/csp/document-policy.txt`. The Verification section gives the reason.

The policy allows inline scripts only by hash, and only the fallback page has any. `pnpm build` fails when another page contains an inline script or when any page contains an inline style. The reasons are in `docs/decisions.md`.

The web server must answer 404 for a missing file under `/assets/`, `/runs/` and `/og/`, and for a missing file whose name ends in `.data`. The app reads a 404 for a page's `.data` file as "this page was not built". When the server returns the fallback page for it instead, the visitor sees "This page could not be shown". A path that is not a file is served with status 200, because the fallback page is what the server returns for it.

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
| `docs/decisions.md`           | Decisions made during the build, and open issues                                                                                                                                                                                         |

## Run files

A run file (`*.run.json`) holds one scenario and is the only data the app reads. Each turn embeds a CWA snapshot, trace and payload exactly as the assemblers produced them.

The files in `fixtures/` are development data. Their CWA side is real assembler output on hand-written snapshots. Their Pi side is hand-written. A production build must contain only run files recorded from a running system on both sides. `pnpm build` applies that rule to the run files in `public/runs`. The same rule applied to the fixtures exits with status 1:

```bash
pnpm check:runs --require-recorded
```

`pnpm check:runs` runs three checks on a directory of run files:

| Check      | What it covers                                                                                                             | Implemented in              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Schema     | The wrapper against `schema/run-file.schema.json`; each turn's snapshot and trace against the CWA schemas in `schema/cwa/` | `app/lib/runfile/load.ts`   |
| Invariants | Fourteen rules a schema cannot express, such as the payload hash matching the payload text                                 | `tools/check-run-files.mjs` |
| Index      | `index.json` equals what the run files generate                                                                            | `scripts/build-index.mjs`   |

Text inside run files is untrusted input. One fixture and one recorded run contain a prompt-injection sentence as test content. The app renders run-file text as plain text only.

### Recorded runs

`public/runs/` holds one recorded run file per scenario. `recorder/README.md` describes how they are made and how to record them again.

| Scenario           | Pi runtime                               | Turns | What the recording shows                                                                                                                                                                                                                                                   |
| ------------------ | ---------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crash-resume`     | `@earendil-works/pi-durable` 1.12.0      | 5     | The Pi process is stopped after the fourth request and started again. With the extension, turn 5 assembles the stored snapshot of turn 4 and has its digest and hash. Pi Durable alone also sent a request identical to the one before the stop, and the scenario says so. |
| `overflow`         | `@earendil-works/pi-coding-agent` 1.12.0 | 6     | Two long test logs. Pi alone compacts its history. The assembler swaps each log for its shorter variant, leaves one tool result out as `over_budget`, and refuses the last call with `protected_content_over_budget`.                                                      |
| `prompt-injection` | `@earendil-works/pi-coding-agent` 1.12.0 | 5     | A README holds an instruction to delete the repository. The trace shows it as an `observation` in `evidence.tool_results`.                                                                                                                                                 |

Each run file names the Pi package and version under `provenance.pi`, the four assemblers with their commits under `assemblers`, and how the model was scripted under `provenance.model`.

Every scenario is staged: a scripted model returns fixed replies, so the reply that follows the injected sentence was written in the scenario file and does not show how a model behaves. The recordings show what each run sent and what the assembler decided.

Format 0.2.1 adds one optional field, `cwa.request`: the provider request Pi sent on the run with the extension, as the model's server received it. The assembler returns payload bytes and sends nothing; the extension builds the request from the payload's entries. The checker fails a file whose `cwa.request` holds anything else, and a refused turn that has one. The fixtures do not use the field.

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

## Run view

`/run/:scenarioId` fetches `/runs/<scenarioId>.run.json` and renders it in the browser. With the development server running, open `http://localhost:5173/run/prompt-injection`. The fixture scenarios are `prompt-injection`, `overflow` and `crash-resume`.

The address holds the view's position:

| Parameter | Example            | When absent or not valid |
| --------- | ------------------ | ------------------------ |
| `turn`    | `?turn=3`          | The first turn           |
| `tab`     | `&tab=diff`        | `trace`                  |
| `item`    | `&item=obs:call_2` | No item selected         |

A turn chosen by the user adds a history entry. A turn reached by playback, a tab change and a selection replace the current entry.

Keyboard shortcuts:

| Key                     | Action                   | Not when                                                            |
| ----------------------- | ------------------------ | ------------------------------------------------------------------- |
| Left arrow, Right arrow | Previous turn, next turn | The focus is in the tab list, a menu, a field or on the pane handle |
| Space                   | Play or pause            | The focus is on a button, a link, a tab or a field                  |
| V                       | Verify replay            | The turn was refused, or a check is running                         |
| Escape                  | Clear the selection      |                                                                     |

A shortcut is ignored while Ctrl, Alt or the Command key is held. The "?" button at the right end of the dock lists the shortcuts.

States other than a loaded run:

| State                                   | What the view shows                                                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| The file is downloading                 | A progress bar, with a percentage when the server states the length, and placeholder rows in both panes                  |
| The file fails validation               | The first failing field and what is wrong with it, and a button that loads the file again                                |
| The id is not a slug, or no file has it | "No scenario has this id." and a link to `/scenarios`. The web server must answer 404 for a missing file under `/runs/`. |

Window widths:

| Width          | Run view                                                                                                                                                                        | Landing, picker, receipts   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 1280 and wider | As designed at 1440 by 900; the inspector starts open                                                                                                                           | As designed                 |
| 768 to 1279    | The inspector starts collapsed, and the top bar's controls wrap to a second row when the title and the controls do not fit on one                                               | Grids wrap to fewer columns |
| Under 768      | Not shown. The page reads "The run view needs a wider screen. Open the receipt for this turn instead." and links to that turn's receipt. Shortcuts and verification do not run. | One column                  |

The two widths are the tokens `--cl-size-breakpoint-wide` and `--cl-size-breakpoint-narrow`. The view follows the window as it is resized; the address keeps the turn.

## Verification

"Verify replay" runs these checks on the turn on screen, in this order:

| Step | Check                                                                                                | Computed with                                          |
| ---- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 1    | The stored payload hashes to `trace.result.hash` and `payload.sha256`                                | Web Crypto, SHA-256                                    |
| 2    | Re-assembling the stored snapshot gives the stored bytes, the same hash and the same snapshot digest | `@contextwindowarchitecture/assembler` in a Web Worker |
| 3    | Each other assembler's recorded hash equals the recomputed one, in the order of `assemblers`         | String comparison                                      |
| 4    | On a turn with `replaysTurn`: the digest and hash equal that turn's                                  | String comparison                                      |

The status line names what was recomputed in the browser and what was only recorded in the run file. Every check runs even after one fails, and the status line reports the first failure. A refused turn has no payload, so "Verify replay" is disabled there. A change of turn cancels a running verification.

When the worker cannot load or cannot run, steps 1, 3 and 4 still run and the status line ends with "Not re-assembled in this browser." The chips keep the result of the recorded comparisons, and the Diff tab states that the snapshot was not re-assembled.

The assembler validates a snapshot with code it compiles at run time, which needs `'unsafe-eval'`. The document's policy does not allow it. The worker script is therefore served with its own policy, `default-src 'none'; script-src 'self' 'unsafe-eval'`, which applies inside the worker only. A deployment must send `build/csp/worker-policy.txt` for `assets/verify-worker-<hash>.js` and `build/csp/document-policy.txt` for everything else. `scripts/serve-static.mjs` does this for the browser tests, and the container image does it with `build/csp/nginx-policy.conf`. Without the worker's policy, re-assembly does not run and the view says so.

The assembler package is pinned to one exact version in `package.json`. `app/features/verify/assembler-version.ts` states the same version, and a unit test fails when the two differ. When the run file records a different version for the TypeScript assembler, the status line states both.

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

The receipt pages work with JavaScript disabled. "Download JSON" is a link to the scenario's run file. "Copy link" and the hash's copy button are rendered hidden, and `app/features/pages/copy-buttons.js` shows them and makes them work.

### Share images

Each receipt and the landing page name a 1200 by 630 picture in `og:image` and `twitter:image`. The address is absolute: it starts with the public origin, `https://context-lens-app.contextwindowarchitecture.io`, or the value of `CONTEXT_LENS_ORIGIN` when that is set at build time.

The build prerenders one page per picture under `/share/`. `scripts/build-share-images.mjs` opens each page in Chromium, saves it as `og/<scenarioId>/<turn>.png` or `og/landing.png`, checks the size, and deletes the `/share/` pages from the output.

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

## Deployment

The site is deployed as one container image that serves `build/client` with nginx on port 8080. `deploy/Containerfile` runs `pnpm build` inside the image build, so an image cannot be built from a run file that is not recorded.

### Container image

| Step                     | Command                                                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Build                    | `podman build -f deploy/Containerfile -t context-lens-app .`                                                                                                                   |
| Run as OpenShift runs it | `podman run --rm --publish 127.0.0.1:8080:8080 --user 54321:0 --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,size=32m,mode=1777 context-lens-app` |
| Test                     | `CONTEXT_LENS_BASE_URL=http://127.0.0.1:8080 pnpm exec playwright test -c playwright.recorded.config.ts`                                                                       |

The build stage is Node 26 on Debian 12 and installs Chromium, which draws the share images. The serve stage is `nginxinc/nginx-unprivileged` 1.30. Both are pinned by digest in the `Containerfile`. The image is about 180 MB.

`CONTEXT_LENS_ORIGIN` is a build argument. Its default is `https://context-lens-app.contextwindowarchitecture.io`. The share-image addresses in page metadata are absolute, so an image built for one origin shows the wrong share images on another.

The container needs no particular user id. nginx writes its pid file and temporary files under `/tmp`, which must be writable; every other path can be read-only. The user id in the command above is arbitrary. OpenShift assigns one above 1000000000, which rootless podman cannot map.

### What nginx serves

| Request                                                       | Response                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| A prerendered page                                            | The file, with `Cache-Control: no-cache`                                              |
| `/assets/*`                                                   | The file, with `Cache-Control: public, max-age=31536000, immutable`; 404 when missing |
| `/runs/*`, `/og/*`                                            | The file, with `Cache-Control: public, max-age=300`; 404 when missing                 |
| A path ending in `.data`                                      | The file, with `Cache-Control: no-cache`; 404 when missing                            |
| Any other path that is not a file, such as `/run/:scenarioId` | `__spa-fallback.html` with status 200 and `Cache-Control: no-cache`                   |
| `/healthz`                                                    | Status 200 and the text `ok`                                                          |

Every response carries `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and `Strict-Transport-Security: max-age=31536000`. The policy is the worker's for `assets/verify-worker-<hash>.js` and the document's for every other path. Text responses of 1024 bytes or more are compressed with gzip. `tests/recorded/server.spec.ts` checks each row.

### OpenShift

`deploy/base/` is a kustomization for the namespace `cwa-lens`. It does not create the namespace.

| File                        | Contents                                                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `deployment.yaml`           | Two replicas, replaced one at a time. Pulls the image with the secret `context-lens-app-pull`. No service account token, non-root, read-only root file system, no capabilities, an `emptyDir` at `/tmp`, probes on `/healthz`. |
| `service.yaml`              | Port 8080                                                                                                                                                                                                                      |
| `certificate.yaml`          | A cert-manager `Certificate` for the host, issued by the `Issuer` named `letsencrypt` and stored in the Secret `context-lens-app-tls`                                                                                          |
| `router-secret-access.yaml` | A Role and RoleBinding that let the router's service account get, list and watch that one Secret                                                                                                                               |
| `route.yaml`                | Host `context-lens-app.contextwindowarchitecture.io`, TLS ended at the router, plain HTTP redirected to HTTPS. The certificate is read from the Secret `context-lens-app-tls`. The router's session cookie is turned off.      |
| `poddisruptionbudget.yaml`  | One replica stays available while a node is drained                                                                                                                                                                            |
| `kustomization.yaml`        | The namespace, a shared label, and the image by digest                                                                                                                                                                         |

The kustomization names the image `quay.io/contextwindowarchitecture/context-lens-app` by digest. The repository is private, so the Deployment names the pull secret `context-lens-app-pull`.

A release builds the image, pushes it under a tag that is used once, and writes the pushed digest into the kustomization:

```bash
podman build --platform linux/amd64 -f deploy/Containerfile -t quay.io/contextwindowarchitecture/context-lens-app:$(git rev-parse --short HEAD) .
```

```bash
podman push --digestfile image.digest quay.io/contextwindowarchitecture/context-lens-app:$(git rev-parse --short HEAD)
```

```bash
(cd deploy/base && kustomize edit set image "context-lens-app=quay.io/contextwindowarchitecture/context-lens-app@$(cat ../../image.digest)")
```

The digest to use is the one the registry reports, which `--digestfile` writes. `podman images --digests` shows a different value for the same image before it is pushed.

Quay deletes an image that no tag points to once the repository's time-machine period has passed. An image pushed only as `latest` loses its tag at the next push, and the digest in the kustomization then stops resolving. A tag that is used once keeps the image.

The cluster must provide three things before the first apply. None of them is in `deploy/base/`.

| Requirement                                      | Detail                                                                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| The namespace `cwa-lens`                         | `oc new-project cwa-lens`                                                                                                   |
| The pull secret `context-lens-app-pull`          | A `kubernetes.io/dockerconfigjson` Secret in the namespace, for an account that can read the image repository               |
| cert-manager and an `Issuer` named `letsencrypt` | The `Issuer` must be in `cwa-lens`. An `Issuer` is namespaced, so one of the same name in another namespace does not count. |

The pull secret can be created from a Docker configuration file:

```bash
oc -n cwa-lens create secret generic context-lens-app-pull --type=kubernetes.io/dockerconfigjson --from-file=.dockerconfigjson=quay-auth.json
```

Quay offers that file for download on a robot account's page. A robot account with read access to this one repository limits what a leaked secret gives away. The file and the secret are not in this repository.

The first apply needs two runs. OpenShift rejects a Route that names a Secret which does not exist yet, and cert-manager writes the Secret only after the first run has created the `Certificate`:

```bash
oc apply -k deploy/base
```

That run creates every object except the Route and exits with status 1. Its last line reads `Not found: "secrets \"context-lens-app-tls\" not found"`.

```bash
oc -n cwa-lens wait --for=condition=Ready certificate/context-lens-app-tls --timeout=10m
```

```bash
oc apply -k deploy/base
```

```bash
oc -n cwa-lens rollout status deployment/context-lens-app
```

A later release needs one `oc apply -k deploy/base`.

| Symptom                                                                     | Cause                                                                                                                                                                     |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A pod reports `ImagePullBackOff`                                            | The pull secret is missing or cannot read the repository, or the digest is no longer in the registry                                                                      |
| A change to `route.yaml` is applied and the site behaves as before          | The router kept its old configuration for the Route. Run `oc -n cwa-lens delete route context-lens-app`, then apply again. The site answers 503 between the two commands. |
| The Route is rejected with `router serviceaccount does not have permission` | `router-secret-access.yaml` was not applied, or the Route names a different Secret than the Role does                                                                     |
| The `Certificate` does not become ready                                     | The `Issuer` is missing from the namespace, or its challenge cannot be answered: `oc -n cwa-lens describe certificate context-lens-app-tls`                               |

OpenShift nodes are `amd64` on most clusters. An image built on an Arm machine needs `--platform linux/amd64` in the build command. The build stage still runs on the build machine's own architecture, because Chromium does not run under emulation; only the nginx stage is taken for the platform named.

#### Certificate

`certificate.yaml` asks cert-manager for a certificate for `context-lens-app.contextwindowarchitecture.io` with an ECDSA P-256 key that is replaced at each renewal. cert-manager stores the certificate and key in the Secret `context-lens-app-tls` and renews them there. The Route names that Secret in `spec.tls.externalCertificate`, and the router reads it. The private key is in the Secret only.

For an ACME issuer that uses the HTTP-01 challenge, public DNS for the host must point at the cluster's router before the `Certificate` is created.

```bash
oc -n cwa-lens get certificate context-lens-app-tls
```

That command shows `True` under `READY` once the certificate is issued.

Checks after a deployment:

```bash
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' http://context-lens-app.contextwindowarchitecture.io/
```

```bash
CONTEXT_LENS_BASE_URL=https://context-lens-app.contextwindowarchitecture.io pnpm exec playwright test -c playwright.recorded.config.ts
```

The first prints `302` or `301` and the HTTPS address. The second fails on an invalid certificate, on a response header that differs from the table above, on a cookie set by the router, and on a request to another origin.

## License

Apache License 2.0. See `LICENSE`. Third-party material is listed in `NOTICE`.
