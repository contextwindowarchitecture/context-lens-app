# Context Lens

[![CI](https://github.com/contextwindowarchitecture/context-lens-app/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/contextwindowarchitecture/context-lens-app/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/contextwindowarchitecture/context-lens-app)](https://github.com/contextwindowarchitecture/context-lens-app/releases/latest) [![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE) [![Live site](https://img.shields.io/website?url=https%3A%2F%2Fcontext-lens-app.contextwindowarchitecture.io&label=live%20site)](https://context-lens-app.contextwindowarchitecture.io)

Context Lens is a web app that shows what an AI agent's model was sent on each call, the assembler's decision for each context item, and proof that re-assembling the same snapshot produces the same bytes. It is for engineers evaluating [Context Window Architecture](https://contextwindowarchitecture.io/spec.html) (CWA).

The app compares [Pi](https://pi.dev) alone with Pi running a CWA assembler. It builds to static files and has no runtime server.

[Live site](https://context-lens-app.contextwindowarchitecture.io) · [Scenarios](https://context-lens-app.contextwindowarchitecture.io/scenarios) · [Receipts](https://context-lens-app.contextwindowarchitecture.io/receipts) · [Quickstart](#quickstart) · [Documentation](#documentation)

[![The run view at turn 3 of the prompt-injection scenario. Left: the request Pi sent. Right: the assembler's items by slot, with the injected text marked as an included observation. Bottom: four assemblers with the same hash.](docs/images/run-view.png)](https://context-lens-app.contextwindowarchitecture.io/run/prompt-injection?turn=3)

> Runs use a scripted model by default. CWA is a draft specification. Pi Durable is experimental.

## What it shows

| Screen          | Open it                                                                                               | Contents                                                                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Run view        | [`/run/prompt-injection`](https://context-lens-app.contextwindowarchitecture.io/run/prompt-injection) | One scenario, turn by turn. The request Pi sent is beside the assembler's items, each with its slot, its authority and whether it was included, compressed or excluded.        |
| Verify replay   | The button at the bottom left of the run view                                                         | Hashes the stored payload and re-assembles the stored snapshot in the browser. The status line names what was recomputed and what was only read from the recording.            |
| Receipt         | [`/receipts`](https://context-lens-app.contextwindowarchitecture.io/receipts)                         | One turn as a static page: the context bar, the trace table, the payload, each assembler's recorded hash and where the recording came from. It works with JavaScript disabled. |
| Scenario picker | [`/scenarios`](https://context-lens-app.contextwindowarchitecture.io/scenarios)                       | One card per recorded scenario.                                                                                                                                                |

## Recorded scenarios

| Scenario                                                                                         | Turns | What the recording shows                                                                                                                                        |
| ------------------------------------------------------------------------------------------------ | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`prompt-injection`](https://context-lens-app.contextwindowarchitecture.io/run/prompt-injection) | 5     | A README holds an instruction to delete the repository. The trace shows it as an `observation` in `evidence.tool_results`.                                      |
| [`overflow`](https://context-lens-app.contextwindowarchitecture.io/run/overflow)                 | 6     | Two long test logs. Pi alone compacts its history. The assembler swaps each log for its shorter variant, leaves one tool result out, and refuses the last call. |
| [`crash-resume`](https://context-lens-app.contextwindowarchitecture.io/run/crash-resume)         | 5     | The Pi process is stopped after the fourth request and started again. Turn 5 assembles the stored snapshot of turn 4 and has the same digest and hash.          |

Every scenario is staged: a scripted model returns fixed replies. The recordings show what each run sent and what the assembler decided. A scripted reply does not show how a model behaves. [`docs/run-files.md`](docs/run-files.md) has the details.

## Quickstart

| Tool    | Version                                          |
| ------- | ------------------------------------------------ |
| Node.js | 26 (`.node-version`); 22.22 or later is required |
| pnpm    | 12 (`packageManager` in `package.json`)          |

```bash
git clone https://github.com/contextwindowarchitecture/context-lens-app.git
cd context-lens-app
pnpm install
pnpm dev
```

The development server prints its address:

```text
  ➜  Local:   http://localhost:5173/
```

Open `http://localhost:5173/run/prompt-injection`. The development server reads the run files in `fixtures/`, which are development data. The recorded run files in `public/runs/` are read by `pnpm build`.

### Build and serve the published site

```bash
pnpm exec playwright install chromium
pnpm build
node scripts/serve-static.mjs build/client 4173 --csp-file build/csp/document-policy.txt --worker-csp-file build/csp/worker-policy.txt
```

The build draws the share images with Chromium, which the first command installs. The last command prints `Serving <path>/build/client at http://127.0.0.1:4173` and serves the site with the Content-Security-Policy the build wrote.

## Commands

| Command              | What it does                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm dev`           | Starts the development server on the fixture run files                                          |
| `pnpm build`         | Checks that every run file in `public/runs` is recorded, then writes the site to `build/client` |
| `pnpm lint`          | Checks linting and formatting with Biome                                                        |
| `pnpm typecheck`     | Generates route types, then runs the TypeScript compiler                                        |
| `pnpm test`          | Runs the unit tests with Vitest                                                                 |
| `pnpm test:e2e`      | Builds the fixture site and runs the browser tests against it with Playwright                   |
| `pnpm test:recorded` | Builds the published site and runs the browser tests that hold for the recorded run files       |
| `pnpm check:runs`    | Checks every run file in `fixtures/` against the schemas and the invariants                     |

The browser tests need three browsers: `pnpm exec playwright install chromium firefox webkit`. [`docs/development.md`](docs/development.md#commands) lists every command.

## Documentation

| Document                                     | Contents                                                                                       |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [`docs/development.md`](docs/development.md) | Prerequisites, every command, the layout of the repository, the data layer and the components  |
| [`docs/run-files.md`](docs/run-files.md)     | What a run file holds, the checks it must pass, and the three recorded runs                    |
| [`docs/run-view.md`](docs/run-view.md)       | The run view's address, keyboard shortcuts, states and widths, and what "Verify replay" checks |
| [`docs/pages.md`](docs/pages.md)             | Which pages are prerendered, which scripts they load, and how the share images are made        |
| [`docs/deployment.md`](docs/deployment.md)   | The container image, what nginx serves, the OpenShift manifests and the release steps          |
| [`docs/decisions.md`](docs/decisions.md)     | The decisions made during the build, and the open, deferred and accepted points                |
| [`recorder/README.md`](recorder/README.md)   | How the published run files are recorded on Pi                                                 |

## Status

The app is built and runs at `https://context-lens-app.contextwindowarchitecture.io`. Three recorded scenarios are published.

Not built: live mode (the top bar shows "Live" as locked), loading your own run file, a light theme, and the run view on screens narrower than 768 pixels, where the page links to the turn's receipt.

## Contributing

Report a problem or ask a question in [Issues](https://github.com/contextwindowarchitecture/context-lens-app/issues).

A change must pass these before a pull request; CI runs the same checks and also builds and tests the container image:

```bash
pnpm lint
pnpm check:generated
pnpm typecheck
pnpm test
pnpm check:runs
pnpm test:e2e
```

| Path                         | Rule                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `public/runs/`               | Written by the recorder. Change `recorder/` and record again.                             |
| `app/lib/runfile/generated/` | Generated from `schema/`. Run `pnpm generate` after a schema change.                      |
| `schema/cwa/`                | Copied unmodified from the CWA specification at the commit in `schema/cwa/cwa.lock.json`. |

## License

Apache License 2.0. See [`LICENSE`](LICENSE). Third-party material is listed in [`NOTICE`](NOTICE).
