// Checks every run file in a directory.
// Usage: node scripts/check-runs.mjs [--require-recorded] <dir>
// 1. Schema: the loader validates the wrapper, and each snapshot and trace against CWA's schemas.
// 2. Invariants: tools/check-run-files.mjs. --require-recorded is passed on to it.
// 3. Index: <dir>/index.json equals what scripts/build-index.mjs would write.
// A directory with no run files passes: there is nothing to reject.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { indexText, listRunFiles, loadRunFiles } from "./lib/run-files.mjs";

const args = process.argv.slice(2);
const flags = args.filter((arg) => arg.startsWith("--"));
const [dir] = args.filter((arg) => !arg.startsWith("--"));
if (!dir || flags.some((flag) => flag !== "--require-recorded")) {
  console.error("usage: node scripts/check-runs.mjs [--require-recorded] <dir>");
  process.exit(2);
}

const paths = listRunFiles(dir);
if (paths.length === 0) {
  console.log(`No run files in ${dir}.`);
  process.exit(0);
}

let failed = false;
const { runs, errors } = loadRunFiles(paths);
for (const error of errors) console.error(`schema  ${error}`);
if (errors.length > 0) failed = true;
else console.log(`schema  ${paths.length} files valid`);

// The invariant checker reads the files itself, so it runs even when the schema step found a problem.
const checker = join(dirname(fileURLToPath(import.meta.url)), "../tools/check-run-files.mjs");
const invariants = spawnSync(process.execPath, [checker, ...flags, ...paths], { stdio: "inherit" });
if (invariants.status !== 0) failed = true;

if (errors.length === 0) {
  const indexPath = join(dir, "index.json");
  const current = existsSync(indexPath) ? readFileSync(indexPath, "utf8") : null;
  if (current === indexText(runs)) console.log("index   up to date");
  else {
    console.error(`index   ${indexPath} is out of date. Run: node scripts/build-index.mjs ${dir}`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
