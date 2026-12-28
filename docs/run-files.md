# Run files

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

## Recorded runs

`public/runs/` holds one recorded run file per scenario. `recorder/README.md` describes how they are made and how to record them again.

| Scenario           | Pi runtime                               | Turns | What the recording shows                                                                                                                                                                                                                                                   |
| ------------------ | ---------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crash-resume`     | `@earendil-works/pi-durable` 1.12.0      | 5     | The Pi process is stopped after the fourth request and started again. With the extension, turn 5 assembles the stored snapshot of turn 4 and has its digest and hash. Pi Durable alone also sent a request identical to the one before the stop, and the scenario says so. |
| `overflow`         | `@earendil-works/pi-coding-agent` 1.12.0 | 6     | Two long test logs. Pi alone compacts its history. The assembler swaps each log for its shorter variant, leaves one tool result out as `over_budget`, and refuses the last call with `protected_content_over_budget`.                                                      |
| `prompt-injection` | `@earendil-works/pi-coding-agent` 1.12.0 | 5     | A README holds an instruction to delete the repository. The trace shows it as an `observation` in `evidence.tool_results`.                                                                                                                                                 |

Each run file names the Pi package and version under `provenance.pi`, the four assemblers with their commits under `assemblers`, and how the model was scripted under `provenance.model`.

Every scenario is staged: a scripted model returns fixed replies, so the reply that follows the injected sentence was written in the scenario file and does not show how a model behaves. The recordings show what each run sent and what the assembler decided.

Format 0.2.1 adds one optional field, `cwa.request`: the provider request Pi sent on the run with the extension, as the model's server received it. The assembler returns payload bytes and sends nothing; the extension builds the request from the payload's entries. The checker fails a file whose `cwa.request` holds anything else, and a refused turn that has one. The fixtures do not use the field.
