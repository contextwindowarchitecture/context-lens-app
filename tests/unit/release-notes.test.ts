import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = resolve("scripts/release-notes.mjs");

// git reads neither the machine's nor the user's configuration, so no hook and no key of theirs is used.
const ENV: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};
delete ENV.GITHUB_REPOSITORY;

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", env: ENV });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** An empty repository on main. */
function repository() {
  const work = mkdtempSync(join(tmpdir(), "release-notes-"));
  git(work, "init", "--quiet", "--initial-branch=main");
  return work;
}

/** Adds an empty commit with the given subject and returns its short hash. */
function commit(work: string, subject: string) {
  git(work, "commit", "--quiet", "--allow-empty", "-m", subject);
  return git(work, "rev-parse", "--short", "HEAD");
}

function notes(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return spawnSync("node", [SCRIPT, ...args], { cwd, encoding: "utf8", env: { ...ENV, ...env } });
}

describe("scripts/release-notes.mjs", () => {
  it("lists the commits after the previous version tag, newest first", () => {
    const work = repository();
    commit(work, "Start");
    commit(work, "Release v1.0.0");
    git(work, "tag", "v1.0.0");
    const fix = commit(work, "Fix the header");
    const release = commit(work, "Release v1.1.0");
    git(work, "tag", "-a", "v1.1.0", "-m", "Release v1.1.0");

    const result = notes(work, ["v1.1.0"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      `## Commits since v1.0.0\n\n- \`${release}\` Release v1.1.0\n- \`${fix}\` Fix the header\n`,
    );
  });

  it("gives the same list for the tag and for its commit", () => {
    const work = repository();
    commit(work, "Start");
    git(work, "tag", "v1.0.0");
    commit(work, "A change");
    git(work, "tag", "-a", "v1.0.1", "-m", "Release v1.0.1");
    const byTag = notes(work, ["v1.0.1"]).stdout;
    expect(byTag).toContain("## Commits since v1.0.0");
    expect(notes(work, [git(work, "rev-parse", "HEAD")]).stdout).toBe(byTag);
  });

  it("lists the whole history for a first release", () => {
    const work = repository();
    const start = commit(work, "Start");
    const second = commit(work, "Second");
    git(work, "tag", "v1.0.0");
    const result = notes(work, ["v1.0.0"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`## Commits\n\n- \`${second}\` Second\n- \`${start}\` Start\n`);
  });

  it("lists a release made on the repository's first commit", () => {
    const work = repository();
    const start = commit(work, "Start");
    git(work, "tag", "v1.0.0");
    expect(notes(work, ["v1.0.0"]).stdout).toBe(`## Commits\n\n- \`${start}\` Start\n`);
  });

  it("ignores a tag that is not a version", () => {
    const work = repository();
    commit(work, "Start");
    git(work, "tag", "v1.0.0");
    commit(work, "A change");
    git(work, "tag", "nightly");
    commit(work, "Release v1.0.1");
    git(work, "tag", "v1.0.1");
    const result = notes(work, ["v1.0.1"]);
    expect(result.stdout).toContain("## Commits since v1.0.0");
    expect(result.stdout).toContain("A change");
  });

  it("links each commit when the repository is known", () => {
    const work = repository();
    const start = commit(work, "Start");
    const full = git(work, "rev-parse", "HEAD");
    const result = notes(work, ["HEAD"], { GITHUB_REPOSITORY: "example/app" });
    expect(result.stdout).toBe(
      `## Commits\n\n- [\`${start}\`](https://github.com/example/app/commit/${full}) Start\n`,
    );
  });

  it("lists at most 200 commits and counts the rest", () => {
    const work = repository();
    // One git process writes all 203 commits.
    const stream = Array.from({ length: 203 }, (_, index) => {
      const subject = `Commit ${index}`;
      const parent = index === 0 ? "" : `from :${index}\n`;
      return `commit refs/heads/main\nmark :${index + 1}\ncommitter Test <test@example.com> ${1700000000 + index} +0000\ndata ${subject.length}\n${subject}\n${parent}\n`;
    }).join("");
    const imported = spawnSync("git", ["fast-import", "--quiet"], {
      cwd: work,
      input: stream,
      env: ENV,
    });
    expect(imported.status).toBe(0);
    const lines = notes(work, ["HEAD"]).stdout.trimEnd().split("\n");
    expect(lines).toHaveLength(2 + 200 + 1);
    expect(lines[2]).toContain("Commit 202");
    expect(lines.at(-1)).toBe("- and 3 earlier commits");
  });

  it.each([
    ["no argument", []],
    ["two arguments", ["HEAD", "HEAD"]],
  ])("refuses %s", (_name, args) => {
    const work = repository();
    commit(work, "Start");
    const result = notes(work, args);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("usage:");
  });

  it("refuses a name that is not a commit", () => {
    const work = repository();
    commit(work, "Start");
    const result = notes(work, ["v9.9.9"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("v9.9.9 does not name a commit");
    expect(result.stdout).toBe("");
  });
});
