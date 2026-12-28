// Starts a release. Sets the image tag in deploy/base/kustomization.yaml, commits that one
// change with a sign-off, creates a signed tag on the commit, and pushes main and the tag in
// one atomic push. The pushed tag starts .github/workflows/release.yml, which builds, tests
// and pushes the image. No dependencies.
//
// Usage: node scripts/release.mjs <version> [--dry-run]
//
// <version> has the form v1.2.3 and must not be lower than the tag the kustomization names.
// When the kustomization names <version> already, no commit is made and the tag goes on HEAD.
// --dry-run runs every check and prints what a release would do; it changes nothing.

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REMOTE = "origin";
const BRANCH = "main";
const KUSTOMIZATION = "deploy/base/kustomization.yaml";
const VERSION = /^v(\d+)\.(\d+)\.(\d+)$/;
// The one line that names the image tag.
const NEW_TAG_LINE = /^(\s*newTag:\s*)(\S+)[ \t]*$/gm;

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

/** Runs git and returns its result; the caller reads `status`. */
function git(args, cwd) {
  return spawnSync("git", args, { cwd, encoding: "utf8" });
}

/** Runs git and returns its trimmed output, or stops with git's own message. */
function gitOutput(args, cwd) {
  const result = git(args, cwd);
  if (result.status !== 0) {
    fail(`git ${args.join(" ")} failed:\n${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout.trim();
}

/** 1 when a is the greater version, -1 when b is, 0 when they are equal. */
function compareVersions(a, b) {
  const [left, right] = [a, b].map((version) => VERSION.exec(version).slice(1).map(Number));
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] > right[index] ? 1 : -1;
  }
  return 0;
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const positional = args.filter((arg) => arg !== "--dry-run");
const version = positional[0];
if (positional.length !== 1 || !VERSION.test(version)) {
  fail("usage: pnpm release <version> [--dry-run], where <version> has the form v1.2.3");
}

const rootResult = git(["rev-parse", "--show-toplevel"], process.cwd());
if (rootResult.status !== 0) fail("not inside a git repository");
const root = rootResult.stdout.trim();

if (gitOutput(["rev-parse", "--abbrev-ref", "HEAD"], root) !== BRANCH) {
  fail(`a release is made from ${BRANCH}; check it out first`);
}

// Untracked files are left alone: the release commit holds the kustomization and nothing else.
const changed = gitOutput(["status", "--porcelain", "--untracked-files=no"], root);
if (changed !== "") {
  fail(`commit or discard these changes first:\n${changed}`);
}

const file = join(root, KUSTOMIZATION);
const before = readFileSync(file, "utf8");
const tagLines = [...before.matchAll(NEW_TAG_LINE)];
if (tagLines.length !== 1) {
  fail(`${KUSTOMIZATION} must hold exactly one newTag line; it holds ${tagLines.length}`);
}
const current = tagLines[0][2];
if (!VERSION.test(current)) {
  fail(`${KUSTOMIZATION} names the tag ${current}, which does not have the form v1.2.3`);
}
const order = compareVersions(version, current);
if (order < 0) {
  fail(`${version} is lower than ${current}, the version ${KUSTOMIZATION} names`);
}
// The kustomization names this version already: there is nothing to commit, and the tag goes
// on HEAD. The checks below still refuse a tag that exists here or on the remote.
const named = order === 0;

if (git(["rev-parse", "--quiet", "--verify", `refs/tags/${version}`], root).status === 0) {
  fail(`the tag ${version} exists in this repository already`);
}
// Exit status 2 means the remote answered and has no such tag.
const remoteTag = git(["ls-remote", "--exit-code", "--tags", REMOTE, `refs/tags/${version}`], root);
if (remoteTag.status === 0) fail(`the tag ${version} exists on ${REMOTE} already`);
if (remoteTag.status !== 2) fail(`cannot reach ${REMOTE}:\n${remoteTag.stderr.trim()}`);

gitOutput(["fetch", "--quiet", REMOTE, BRANCH], root);
if (git(["merge-base", "--is-ancestor", `${REMOTE}/${BRANCH}`, "HEAD"], root).status !== 0) {
  fail(`${BRANCH} does not contain ${REMOTE}/${BRANCH}; pull first`);
}
const ahead = Number(gitOutput(["rev-list", "--count", `${REMOTE}/${BRANCH}..HEAD`], root));

console.log(`Release ${version} (${KUSTOMIZATION} names ${current})`);
console.log(
  named
    ? `  commit: none, ${KUSTOMIZATION} names ${version} already`
    : `  commit: "Release ${version}", changing newTag to ${version}`,
);
console.log(
  named
    ? `  tag:    ${version}, signed, on ${gitOutput(["log", "-1", "--format=%h %s", "HEAD"], root)}`
    : `  tag:    ${version}, signed, on that commit`,
);
console.log(
  `  push:   ${BRANCH} and ${version} to ${REMOTE} together, with ${ahead} earlier unpushed commit(s)`,
);
if (dryRun) {
  console.log("Dry run: nothing was changed.");
  process.exit(0);
}

if (!named) {
  writeFileSync(
    file,
    before.replace(NEW_TAG_LINE, (_line, prefix) => `${prefix}${version}`),
  );
  const commit = spawnSync(
    "git",
    ["commit", "--signoff", "-m", `Release ${version}`, KUSTOMIZATION],
    {
      cwd: root,
      stdio: "inherit",
    },
  );
  if (commit.status !== 0) {
    // Nothing was committed, so the file goes back to what it was.
    writeFileSync(file, before);
    fail("the commit failed; the kustomization was restored and nothing was tagged or pushed");
  }
}

const tag = spawnSync("git", ["tag", "--sign", version, "-m", `Release ${version}`], {
  cwd: root,
  stdio: "inherit",
});
if (tag.status !== 0) {
  fail(
    named
      ? "the tag could not be created; nothing was committed or pushed"
      : `the tag could not be created; the commit "Release ${version}" exists and nothing was pushed.\n` +
          "Run the same command again to create the tag and push.\n" +
          "Or undo the commit with: git reset --hard HEAD~1",
  );
}

const push = spawnSync("git", ["push", "--atomic", REMOTE, BRANCH, version], {
  cwd: root,
  stdio: "inherit",
});
if (push.status !== 0) {
  fail(
    `the push failed; the tag ${version} exists in this repository only.\n` +
      `Push again with: git push --atomic ${REMOTE} ${BRANCH} ${version}`,
  );
}

console.log(
  `Pushed ${BRANCH} and ${version}. The Release workflow now builds, tests and pushes the image.`,
);
console.log("Watch it with: gh run watch");
// The namespace the manifests are applied to, for the commands printed below.
const namespace = /^namespace:\s*(\S+)/m.exec(before)?.[1];
const inNamespace = namespace ? ` -n ${namespace}` : "";
console.log("When it has passed, deploy with: oc apply -k deploy/base");
if (named) {
  // An apply of manifests the cluster already has starts no pod, and a pod pulls only when it starts.
  console.log(
    `If the cluster runs ${version} already, the apply reports "unchanged". Start new pods with: oc${inNamespace} rollout restart deployment/context-lens-app`,
  );
}
console.log(`Then wait for: oc${inNamespace} rollout status deployment/context-lens-app`);
