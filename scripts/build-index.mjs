// Writes <dir>/index.json from the run files in <dir>.
// Usage: node scripts/build-index.mjs <dir>
// Exits 1 without writing when a run file is rejected by the loader.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { indexText, listRunFiles, loadRunFiles } from "./lib/run-files.mjs";

const [dir] = process.argv.slice(2);
if (!dir) {
  console.error("usage: node scripts/build-index.mjs <dir>");
  process.exit(2);
}
const { runs, errors } = loadRunFiles(listRunFiles(dir));
if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
const path = join(dir, "index.json");
writeFileSync(path, indexText(runs));
console.log(`Wrote ${path}: ${runs.length} scenarios`);
