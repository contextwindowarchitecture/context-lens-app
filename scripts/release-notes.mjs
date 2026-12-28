// Prints the commits of a release as Markdown, for the GitHub Release's notes: every commit
// from the previous version tag, exclusive, to the given commit, newest first. A first
// release lists the whole history. No dependencies.
//
// Usage: node scripts/release-notes.mjs <commit-or-tag>
//
// With GITHUB_REPOSITORY set to owner/name, each short hash links to its commit on GitHub.

import { spawnSync } from "node:child_process";

// A tag that starts a version: v1.2.3 and anything after it.
const VERSION_TAGS = "v[0-9]*.[0-9]*.[0-9]*";
// The notes list at most this many commits and count the rest; GitHub limits the length of a release's text.
const MOST_COMMITS = 200;

function fail(message) {
  console.error(`release-notes: ${message}`);
  process.exit(1);
}

function git(args) {
  return spawnSync("git", args, { encoding: "utf8" });
}

const [ref, ...rest] = process.argv.slice(2);
if (!ref || rest.length > 0) fail("usage: node scripts/release-notes.mjs <commit-or-tag>");

const resolved = git(["rev-parse", "--quiet", "--verify", `${ref}^{commit}`]);
if (resolved.status !== 0) fail(`${ref} does not name a commit`);
const commit = resolved.stdout.trim();

// The nearest version tag on an earlier commit. The first parent is the start, so a tag on
// the commit itself, which is the release being made, does not count.
const described = git(["describe", "--tags", "--abbrev=0", "--match", VERSION_TAGS, `${commit}^`]);
const previous = described.status === 0 ? described.stdout.trim() : null;

const range = previous ? `${previous}..${commit}` : commit;
// One record per commit: full hash, short hash, subject, separated by a unit separator.
const log = git(["log", "--format=%H%x1f%h%x1f%s", range]);
if (log.status !== 0) fail(`git log ${range} failed:\n${log.stderr.trim()}`);
const commits = log.stdout
  .split("\n")
  .filter((line) => line !== "")
  .map((line) => line.split("\x1f"));

const repository = process.env.GITHUB_REPOSITORY;
const lines = [previous ? `## Commits since ${previous}` : "## Commits", ""];
for (const [hash, short, subject] of commits.slice(0, MOST_COMMITS)) {
  const name = repository
    ? `[\`${short}\`](https://github.com/${repository}/commit/${hash})`
    : `\`${short}\``;
  lines.push(`- ${name} ${subject}`);
}
if (commits.length > MOST_COMMITS) {
  lines.push(`- and ${commits.length - MOST_COMMITS} earlier commits`);
}
if (commits.length === 0) lines.push("None.");

console.log(lines.join("\n"));
