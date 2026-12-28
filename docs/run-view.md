# Run view and verification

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
