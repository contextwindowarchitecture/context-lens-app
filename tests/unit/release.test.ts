import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = resolve("scripts/release.mjs");
const KUSTOMIZATION = "deploy/base/kustomization.yaml";
const MANIFEST = `namespace: example
images:
  # The release tag to deploy.
  - name: app
    newName: registry.example/app
    newTag: v1.0.0
`;

// git reads neither the machine's nor the user's configuration, so no hook and no key of theirs is used.
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", env: ENV });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** A bare remote and a clone of it on main, whose kustomization names v1.0.0 and is pushed. */
function repository() {
  const base = mkdtempSync(join(tmpdir(), "release-"));
  const remote = join(base, "remote.git");
  const work = join(base, "work");
  git(base, "init", "--quiet", "--bare", "--initial-branch=main", remote);
  git(base, "init", "--quiet", "--initial-branch=main", work);
  // Tags are signed with a key made for this test, in the SSH format, which needs no keyring.
  const key = join(base, "key");
  spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
  for (const [name, value] of [
    ["user.name", "Test"],
    ["user.email", "test@example.com"],
    ["gpg.format", "ssh"],
    ["user.signingkey", `${key}.pub`],
  ]) {
    git(work, "config", name as string, value as string);
  }
  git(work, "remote", "add", "origin", remote);
  mkdirSync(join(work, "deploy/base"), { recursive: true });
  writeFileSync(join(work, KUSTOMIZATION), MANIFEST);
  git(work, "add", ".");
  git(work, "commit", "--quiet", "-m", "Start");
  git(work, "push", "--quiet", "origin", "main");
  return { work, remote };
}

function release(cwd: string, ...args: string[]) {
  return spawnSync("node", [SCRIPT, ...args], { cwd, encoding: "utf8", env: ENV });
}

/** What a failed release must leave alone: the file, the commits, the tags, and the remote. */
function state({ work, remote }: { work: string; remote: string }) {
  return {
    manifest: readFileSync(join(work, KUSTOMIZATION), "utf8"),
    head: git(work, "rev-parse", "HEAD"),
    tags: git(work, "tag", "--list"),
    remoteRefs: git(remote, "for-each-ref", "--format=%(refname) %(objectname)"),
  };
}

describe("scripts/release.mjs", () => {
  it("sets the tag, commits with a sign-off, signs the tag and pushes both", () => {
    const repo = repository();
    const result = release(repo.work, "v1.1.0");
    expect(result.status).toBe(0);

    expect(readFileSync(join(repo.work, KUSTOMIZATION), "utf8")).toBe(
      MANIFEST.replace("newTag: v1.0.0", "newTag: v1.1.0"),
    );
    expect(result.stdout).toContain("deploy with: oc apply -k deploy/base");
    expect(result.stdout).toContain("oc -n example rollout status deployment/context-lens-app");
    expect(result.stdout).not.toContain("rollout restart");
    const message = git(repo.work, "log", "-1", "--format=%B");
    expect(message).toContain("Release v1.1.0");
    expect(message).toContain("Signed-off-by: Test <test@example.com>");
    expect(git(repo.work, "show", "--stat", "--format=", "HEAD")).toContain(KUSTOMIZATION);
    expect(git(repo.work, "status", "--porcelain")).toBe("");

    // An annotated, signed tag on the release commit.
    const head = git(repo.work, "rev-parse", "HEAD");
    expect(git(repo.work, "rev-parse", "v1.1.0^{commit}")).toBe(head);
    expect(git(repo.work, "cat-file", "tag", "v1.1.0")).toContain("-----BEGIN SSH SIGNATURE-----");

    // The remote has the commit on main and the same tag object.
    expect(git(repo.remote, "rev-parse", "refs/heads/main")).toBe(head);
    expect(git(repo.remote, "rev-parse", "refs/tags/v1.1.0")).toBe(
      git(repo.work, "rev-parse", "refs/tags/v1.1.0"),
    );
  });

  it("changes nothing on a dry run", () => {
    const repo = repository();
    const before = state(repo);
    const result = release(repo.work, "v1.0.1", "--dry-run");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Release v1.0.1");
    expect(result.stdout).toContain("Dry run: nothing was changed.");
    expect(state(repo)).toEqual(before);
  });

  it("pushes earlier unpushed commits with the release", () => {
    const repo = repository();
    writeFileSync(join(repo.work, "notes.txt"), "a change\n");
    git(repo.work, "add", "notes.txt");
    git(repo.work, "commit", "--quiet", "-m", "A change");
    const result = release(repo.work, "v2.0.0");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("with 1 earlier unpushed commit(s)");
    expect(git(repo.remote, "rev-parse", "refs/heads/main")).toBe(
      git(repo.work, "rev-parse", "HEAD"),
    );
  });

  it.each([
    ["no version", []],
    ["a version without the v", ["1.1.0"]],
    ["a version with two parts", ["v1.1"]],
    ["a version with a suffix", ["v1.1.0-rc1"]],
    ["two versions", ["v1.1.0", "v1.2.0"]],
  ])("refuses %s", (_name, args) => {
    const repo = repository();
    const before = state(repo);
    const result = release(repo.work, ...args);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("has the form v1.2.3");
    expect(state(repo)).toEqual(before);
  });

  it("refuses a lower version", () => {
    const repo = repository();
    const before = state(repo);
    const result = release(repo.work, "v0.9.9");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("v0.9.9 is lower than v1.0.0");
    expect(state(repo)).toEqual(before);
  });

  it("tags HEAD without a commit when the kustomization names the version already", () => {
    const repo = repository();
    const head = git(repo.work, "rev-parse", "HEAD");

    const plan = release(repo.work, "v1.0.0", "--dry-run");
    expect(plan.status).toBe(0);
    expect(plan.stdout).toContain(
      "commit: none, deploy/base/kustomization.yaml names v1.0.0 already",
    );
    expect(git(repo.work, "tag", "--list")).toBe("");

    const result = release(repo.work, "v1.0.0");
    expect(result.status).toBe(0);
    expect(git(repo.work, "rev-parse", "HEAD")).toBe(head);
    expect(result.stdout).toContain("oc -n example rollout restart deployment/context-lens-app");
    expect(readFileSync(join(repo.work, KUSTOMIZATION), "utf8")).toBe(MANIFEST);
    expect(git(repo.work, "rev-parse", "v1.0.0^{commit}")).toBe(head);
    expect(git(repo.work, "cat-file", "tag", "v1.0.0")).toContain("-----BEGIN SSH SIGNATURE-----");
    expect(git(repo.remote, "rev-parse", "refs/tags/v1.0.0")).toBe(
      git(repo.work, "rev-parse", "refs/tags/v1.0.0"),
    );
  });

  it("refuses the version already named when its tag is on the remote", () => {
    const repo = repository();
    git(repo.work, "tag", "v1.0.0");
    git(repo.work, "push", "--quiet", "origin", "v1.0.0");
    git(repo.work, "tag", "--delete", "v1.0.0");
    const before = state(repo);
    const result = release(repo.work, "v1.0.0");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("the tag v1.0.0 exists on origin already");
    expect(state(repo)).toEqual(before);
  });

  it("compares versions by number, not by text", () => {
    const repo = repository();
    writeFileSync(join(repo.work, KUSTOMIZATION), MANIFEST.replace("v1.0.0", "v1.9.0"));
    git(repo.work, "commit", "--quiet", "-am", "Name v1.9.0");
    expect(release(repo.work, "v1.10.0", "--dry-run").status).toBe(0);
  });

  it("refuses a branch other than main", () => {
    const repo = repository();
    git(repo.work, "switch", "--quiet", "-c", "feature");
    const result = release(repo.work, "v1.1.0");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("a release is made from main");
  });

  it("refuses a changed tracked file and ignores an untracked one", () => {
    const repo = repository();
    writeFileSync(join(repo.work, "scratch.txt"), "untracked\n");
    expect(release(repo.work, "v1.1.0", "--dry-run").status).toBe(0);

    writeFileSync(join(repo.work, KUSTOMIZATION), `${MANIFEST}# edited\n`);
    const before = state(repo);
    const result = release(repo.work, "v1.1.0");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("commit or discard these changes first");
    expect(state(repo)).toEqual(before);
  });

  it("refuses a tag that exists here or on the remote", () => {
    const local = repository();
    git(local.work, "tag", "v1.1.0");
    const here = release(local.work, "v1.1.0");
    expect(here.status).toBe(1);
    expect(here.stderr).toContain("exists in this repository already");

    const pushed = repository();
    git(pushed.work, "tag", "v1.1.0");
    git(pushed.work, "push", "--quiet", "origin", "v1.1.0");
    git(pushed.work, "tag", "--delete", "v1.1.0");
    const there = release(pushed.work, "v1.1.0");
    expect(there.status).toBe(1);
    expect(there.stderr).toContain("exists on origin already");
  });

  it("refuses when main is behind the remote", () => {
    const repo = repository();
    const other = join(repo.work, "..", "other");
    git(join(repo.work, ".."), "clone", "--quiet", repo.remote, other);
    git(other, "config", "user.name", "Other");
    git(other, "config", "user.email", "other@example.com");
    writeFileSync(join(other, "later.txt"), "pushed by someone else\n");
    git(other, "add", "later.txt");
    git(other, "commit", "--quiet", "-m", "Later");
    git(other, "push", "--quiet", "origin", "main");

    const before = state(repo);
    const result = release(repo.work, "v1.1.0");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("pull first");
    expect(state(repo).manifest).toBe(before.manifest);
    expect(state(repo).tags).toBe("");
  });

  it("refuses a kustomization without exactly one newTag line", () => {
    const repo = repository();
    writeFileSync(join(repo.work, KUSTOMIZATION), `${MANIFEST}    newTag: v1.0.0\n`);
    git(repo.work, "commit", "--quiet", "-am", "Two tags");
    const result = release(repo.work, "v1.1.0");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("exactly one newTag line; it holds 2");
  });
});
