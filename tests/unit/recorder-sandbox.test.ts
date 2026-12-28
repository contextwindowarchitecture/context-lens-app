// The recorder's sandbox: the container a tool's command runs in when the model is not scripted.
// The container tool is a stand-in here; nothing is started.
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
// A computed specifier: the modules are plain JavaScript outside the type-checked folders.
const load = (path: string) => import(pathToFileURL(join(root, "recorder/src", path)).href);
const {
  bashOperations,
  containedEnvironment,
  containerArgs,
  createSandbox,
  ENVIRONMENT,
  IMAGE,
  LIMITS,
  selfTest,
  TOOL,
} = await load("sandbox.mjs");
const { gateDecision, isInside } = await load("gate.mjs");
const { repositoryChanges, writeRepo } = await load("runners/shared.mjs");

const folder = mkdtempSync(join(tmpdir(), "sandbox-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const repo = join(folder, "repo");
mkdirSync(join(repo, "src"), { recursive: true });
writeFileSync(join(repo, "src/parser.py"), "def parse(text):\n    return {}\n");
writeFileSync(join(folder, "outside.txt"), "outside\n");
symlinkSync(join(folder, "outside.txt"), join(repo, "link-out"));

type Started = { program: string; args: string[]; options: { env: Record<string, string> } };
type Child = EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; kill: () => void };
type Handler = (
  call: Started & { child: Child; close: (code: number, output?: string) => void },
) => void;

/**
 * A stand-in for the container tool. `onRun` decides what a `run` does. A `rm` ends the running
 * container it names with 137, as a stopped container's command ends, then exits with 0.
 */
function standIn(onRun: Handler) {
  const started: Started[] = [];
  const running = new Map<string, (code: number, output?: string) => void>();
  const spawn = (program: string, args: string[], options: Started["options"]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => {},
    });
    const close = (code: number, output = "") => {
      if (output) child.stdout.emit("data", Buffer.from(output));
      child.emit("close", code);
    };
    started.push({ program, args, options });
    queueMicrotask(() => {
      if (args[0] === "run") {
        const name = args.find((arg) => arg.startsWith("--name="))?.slice(7) ?? "";
        running.set(name, close);
        onRun({ program, args, options, child, close });
      } else if (args[0] === "rm") {
        for (const name of args.slice(1)) {
          running.get(name)?.(137);
          running.delete(name);
        }
        close(0);
      } else close(0);
    });
    return child;
  };
  return { spawn, started };
}

const env = { PATH: "/usr/bin", TMPDIR: "/tmp/x", SECRET_TOKEN: "do-not-pass" };
const args = (overrides = {}) =>
  containerArgs({
    image: IMAGE,
    name: "one",
    label: "context-lens-recorder=probe",
    source: "/private/tmp/work/repo",
    repo: "/tmp/work/repo",
    cwd: "/tmp/work/repo",
    seconds: 30,
    command: "ls -la",
    ...overrides,
  });

describe("container arguments", () => {
  it("gives the command no network, a read-only root, no capability and a user that is not root", () => {
    const list = args();
    for (const flag of [
      "--rm",
      "--pull=never",
      "--network=none",
      "--http-proxy=false",
      "--read-only",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--userns=keep-id",
      "--unsetenv-all",
    ]) {
      expect(list).toContain(flag);
    }
    expect(list.join(" ")).not.toMatch(/--privileged|--env-host|--cap-add|--network=host/);
  });

  it("shares the repository and nothing else, at the path Pi reports", () => {
    const volumes = args().filter((arg: string) => /^--(volume|mount|tmpfs)/.test(arg));
    expect(volumes).toEqual(["--volume=/private/tmp/work/repo:/tmp/work/repo"]);
  });

  it("sets only the listed variables", () => {
    const set = args().filter((arg: string) => arg.startsWith("--env"));
    expect(set).toEqual(Object.entries(ENVIRONMENT).map(([key, value]) => `--env=${key}=${value}`));
  });

  it("limits memory, processes, processors, file size and time", () => {
    const list = args();
    expect(list).toContain(`--memory=${LIMITS.memory}`);
    expect(list).toContain(`--pids-limit=${LIMITS.pids}`);
    expect(list).toContain(`--cpus=${LIMITS.cpus}`);
    expect(list).toContain("--ulimit=fsize=16777216:16777216");
    // The container stops itself ten seconds after the host's own limit.
    expect(list).toContain("--timeout=40");
    expect(args({ seconds: 0.5 })).toContain("--timeout=11");
  });

  it("runs a line through bash and a program with its arguments as given", () => {
    expect(args().slice(-4)).toEqual([IMAGE, "bash", "-c", "ls -la"]);
    expect(args({ command: ["python3", "-c", "print(1); print(2)"] }).slice(-4)).toEqual([
      IMAGE,
      "python3",
      "-c",
      "print(1); print(2)",
    ]);
  });

  it("starts in the call's folder when it is in the repository, else in the repository", () => {
    expect(args({ cwd: "/tmp/work/repo/src" })).toContain("--workdir=/tmp/work/repo/src");
    expect(args({ cwd: "/tmp/work" })).toContain("--workdir=/tmp/work/repo");
    expect(args({ cwd: "/tmp/work/repo-other" })).toContain("--workdir=/tmp/work/repo");
    expect(args({ cwd: "/etc" })).toContain("--workdir=/tmp/work/repo");
  });

  it("names an image by digest", () => {
    expect(IMAGE).toMatch(/@sha256:[0-9a-f]{64}$/);
  });
});

describe("sandbox", () => {
  it("resolves the links of the repository's path for the host side of the share", () => {
    const link = join(folder, "repo-link");
    symlinkSync(repo, link);
    const sandbox = createSandbox({ repo: link, run: "probe", env });
    const { argv } = sandbox.container("ls");
    expect(argv).toContain(`--volume=${realpathSync(repo)}:${link}`);
  });

  it("refuses a path that is not absolute", () => {
    expect(() => createSandbox({ repo: "repo", run: "probe", env })).toThrow(/absolute/);
  });

  it("gives the container tool its path and settings folder, and no other variable", () => {
    const sandbox = createSandbox({ repo, run: "probe", env });
    expect(sandbox.env).toEqual({ PATH: "/usr/bin", HOME: homedir(), TMPDIR: "/tmp/x" });
  });

  it("names each container once and limits its time", () => {
    const sandbox = createSandbox({ repo, run: "probe", env });
    const first = sandbox.container("ls");
    const second = sandbox.container("ls", { timeout: 5 });
    expect(first.name).not.toBe(second.name);
    expect(first.name).toMatch(/^context-lens-recorder-probe-\d+-1$/);
    expect(first.seconds).toBe(LIMITS.seconds);
    expect(second.seconds).toBe(5);
    expect(sandbox.container("ls", { timeout: 86_400 }).seconds).toBe(LIMITS.maxSeconds);
    expect(sandbox.container("ls", { timeout: -1 }).seconds).toBe(LIMITS.seconds);
  });
});

describe("the wait for the shared folder", () => {
  const shared = join(folder, "shared");
  mkdirSync(join(shared, "sub"), { recursive: true });
  writeFileSync(join(shared, "b.txt"), "b\n");
  writeFileSync(join(shared, "sub/a.txt"), "a\n");
  symlinkSync(join(folder, "outside.txt"), join(shared, "link-out"));
  const sum = (text: string) => createHash("sha256").update(text).digest("hex");
  // What the container prints for the folder: regular files only, in the order of their paths.
  const listed = `${sum("b\n")}  ./b.txt\n${sum("a\n")}  ./sub/a.txt\n`;

  it("ends when a command in the container lists the files the host has", async () => {
    const answers = [
      [125, "Error: statfs /private/x/repo: no such file or directory\n"],
      [0, `${sum("old\n")}  ./b.txt\n`],
      [0, listed],
    ] as const;
    let asked = 0;
    const tool = standIn(({ close }) => {
      const [code, output] = answers[asked] ?? [1, ""];
      asked += 1;
      close(code, output);
    });
    const sandbox = createSandbox({ repo: shared, run: "probe", env, spawn: tool.spawn });
    await expect(sandbox.settle({ pause: 1 })).resolves.toBe(3);
    expect(tool.started).toHaveLength(3);
    expect(tool.started[0]?.args).toContain("--network=none");
    expect(tool.started[0]?.args.at(-1)).toContain("sha256sum");
  });

  it("fails when the container still lists other files at the time limit", async () => {
    const tool = standIn(({ close }) => close(0, `${sum("old\n")}  ./b.txt\n`));
    const sandbox = createSandbox({ repo: shared, run: "probe", env, spawn: tool.spawn });
    await expect(sandbox.settle({ seconds: 0.02, pause: 1 })).rejects.toThrow(
      "The container does not see the repository as the host has it: it lists other files",
    );
  });

  it("fails with the tool's words when no container starts", async () => {
    const tool = standIn(({ close }) => close(125, "Error: statfs /x: no such file\n"));
    const sandbox = createSandbox({ repo: shared, run: "probe", env, spawn: tool.spawn });
    await expect(sandbox.settle({ seconds: 0.02, pause: 1 })).rejects.toThrow(
      "as the host has it: Error: statfs /x: no such file",
    );
  });
});

describe("the coding agent's command runner", () => {
  it("runs the command in a container and passes on its output and exit code", async () => {
    const tool = standIn(({ close }) => close(3, "hello\n"));
    const runs: object[] = [];
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: tool.spawn });
    const operations = bashOperations(sandbox, { onRun: (run: object) => runs.push(run) });
    let output = "";
    const result = await operations.exec("ls -la", repo, {
      onData: (chunk: Buffer) => {
        output += chunk;
      },
    });
    expect(result).toEqual({ exitCode: 3 });
    expect(output).toBe("hello\n");
    expect(tool.started).toHaveLength(1);
    expect(tool.started[0]?.program).toBe(TOOL);
    expect(tool.started[0]?.args.slice(-3)).toEqual(["bash", "-c", "ls -la"]);
    expect(tool.started[0]?.options.env).toEqual(sandbox.env);
    expect(runs).toMatchObject([{ command: "ls -la", exitCode: 3, ended: null }]);
  });

  it("stops a command at its time limit and removes its container", async () => {
    const tool = standIn(() => {});
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: tool.spawn });
    const operations = bashOperations(sandbox);
    await expect(operations.exec("sleep 60", repo, { timeout: 0.05 })).rejects.toThrow(
      "timeout:0.05",
    );
    const name = tool.started[0]?.args.find((arg) => arg.startsWith("--name="))?.slice(7);
    expect(tool.started[1]?.args).toEqual(["rm", "--force", "--ignore", "--time=0", name]);
  });

  it("stops a command over the output limit and drops what it prints after it", async () => {
    const tool = standIn(({ child }) => {
      child.stdout.emit("data", Buffer.alloc(LIMITS.outputBytes, "a"));
      child.stderr.emit("data", Buffer.from("over"));
      child.stdout.emit("data", Buffer.from("dropped"));
    });
    const runs: object[] = [];
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: tool.spawn });
    const operations = bashOperations(sandbox, { onRun: (run: object) => runs.push(run) });
    const chunks: Buffer[] = [];
    const result = await operations.exec("yes", repo, {
      onData: (chunk: Buffer) => chunks.push(chunk),
    });
    expect(result).toEqual({ exitCode: 137 });
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toHaveLength(LIMITS.outputBytes);
    expect(String(chunks[1])).toBe("\n[Stopped: the command printed more than 4 MiB.]\n");
    const name = tool.started[0]?.args.find((arg) => arg.startsWith("--name="))?.slice(7);
    expect(tool.started[1]?.args).toEqual(["rm", "--force", "--ignore", "--time=0", name]);
    expect(runs).toMatchObject([{ command: "yes", exitCode: 137, ended: "output" }]);
  });

  it("stops a cancelled command and removes its container", async () => {
    const tool = standIn(() => {});
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: tool.spawn });
    const controller = new AbortController();
    const pending = bashOperations(sandbox).exec("sleep 60", repo, { signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await expect(pending).rejects.toThrow("aborted");
    expect(tool.started[1]?.args[0]).toBe("rm");
  });

  it("does not start a command that was cancelled before its turn", async () => {
    const tool = standIn(({ close }) => close(0));
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: tool.spawn });
    const controller = new AbortController();
    controller.abort();
    await expect(
      bashOperations(sandbox).exec("ls", repo, { signal: controller.signal }),
    ).rejects.toThrow("aborted");
    expect(tool.started).toHaveLength(0);
  });

  it("fails when the container tool cannot start, and runs nothing elsewhere", async () => {
    const spawn = () => {
      throw new Error("spawn podman ENOENT");
    };
    const sandbox = createSandbox({ repo, run: "probe", env, spawn });
    await expect(bashOperations(sandbox).exec("ls", repo, {})).rejects.toThrow("ENOENT");
  });

  it("runs one command at a time", async () => {
    const closers: Array<(code: number) => void> = [];
    const tool = standIn(({ close }) => closers.push(close));
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: tool.spawn });
    const operations = bashOperations(sandbox);
    const first = operations.exec("one", repo, {});
    const second = operations.exec("two", repo, {});
    await new Promise((done) => setTimeout(done, 10));
    expect(tool.started).toHaveLength(1);
    closers[0]?.(0);
    await first;
    await new Promise((done) => setTimeout(done, 10));
    expect(tool.started).toHaveLength(2);
    closers[1]?.(0);
    await second;
  });
});

describe("the Pi Durable environment", () => {
  type Call = { command: string[]; options: Record<string, unknown> };
  // A stand-in for Pi Durable's local environment: it records what it was asked to start.
  function base(result: object) {
    const calls: Call[] = [];
    const opened: string[] = [];
    class Base {
      cwd = repo;
      async exec(command: string[], options: Record<string, unknown>) {
        calls.push({ command, options });
        return result;
      }
      async openBinaryReader(path: string) {
        opened.push(path);
        return { ok: true, value: path };
      }
    }
    return { Base, calls, opened };
  }
  const refuse = (path: string) => ({ ok: false, error: { code: "permission_denied", path } });

  it("starts the container tool as a program, with the tool's variables only", async () => {
    const { Base, calls } = base({ ok: true, value: { exitCode: 0 } });
    const tool = standIn(() => {});
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: tool.spawn });
    const runs: object[] = [];
    const Contained = containedEnvironment(Base, {
      sandbox,
      inside: isInside,
      refuse,
      onRun: (run: object) => runs.push(run),
    });
    const printed: unknown[][] = [];
    const output = (...parts: unknown[]) => printed.push(parts);
    const result = await new Contained().exec(
      "python3 -m unittest",
      {
        cwd: join(repo, "src"),
        env: { LEAK: "1" },
        inheritEnv: true,
        timeout: 20,
        onOutput: output,
      },
      {},
    );
    expect(result).toEqual({ ok: true, value: { exitCode: 0 } });
    expect(calls[0]?.command[0]).toBe(TOOL);
    expect(calls[0]?.command.slice(-3)).toEqual(["bash", "-c", "python3 -m unittest"]);
    expect(calls[0]?.command).toContain(`--workdir=${join(repo, "src")}`);
    expect(calls[0]?.options).toEqual({
      cwd: repo,
      env: sandbox.env,
      inheritEnv: false,
      timeout: 20,
      onOutput: expect.any(Function),
    });
    const context = {};
    const passOn = calls[0]?.options.onOutput as typeof output;
    passOn("ok\n", context, { stream: "stdout" });
    expect(printed).toEqual([["ok\n", context, { stream: "stdout" }]]);
    expect(runs).toMatchObject([{ command: "python3 -m unittest", exitCode: 0, ended: null }]);
    expect(tool.started).toHaveLength(0);
  });

  it("removes the container of a command that timed out or was cancelled", async () => {
    const { Base, calls } = base({ ok: false, error: { code: "timeout" } });
    const tool = standIn(() => {});
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: tool.spawn });
    const Contained = containedEnvironment(Base, { sandbox, inside: isInside, refuse });
    const result = await new Contained().exec("sleep 60", undefined, {});
    expect(result.ok).toBe(false);
    const name = calls[0]?.command.find((arg) => arg.startsWith("--name="))?.slice(7);
    expect(tool.started[0]?.args).toEqual(["rm", "--force", "--ignore", "--time=0", name]);
  });

  it("stops a command over the output limit and passes on nothing after it", async () => {
    const calls: string[][] = [];
    class Base {
      cwd = repo;
      async exec(command: string[], options: { onOutput: (text: string) => void }) {
        calls.push(command);
        options.onOutput("a".repeat(LIMITS.outputBytes));
        options.onOutput("over");
        options.onOutput("dropped");
        return { ok: true, value: { exitCode: 137 } };
      }
    }
    const tool = standIn(() => {});
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: tool.spawn });
    const runs: object[] = [];
    const Contained = containedEnvironment(Base, {
      sandbox,
      inside: isInside,
      refuse,
      onRun: (run: object) => runs.push(run),
    });
    const printed: string[] = [];
    await new Contained().exec("yes", { onOutput: (text: string) => printed.push(text) }, {});
    expect(printed).toHaveLength(2);
    expect(printed[1]).toBe("\n[Stopped: the command printed more than 4 MiB.]\n");
    const name = calls[0]?.find((arg) => arg.startsWith("--name="))?.slice(7);
    expect(tool.started[0]?.args).toEqual(["rm", "--force", "--ignore", "--time=0", name]);
    expect(runs).toMatchObject([{ command: "yes", exitCode: 137, ended: "output" }]);
  });

  it("opens a file inside the repository and refuses one outside it", async () => {
    const { Base, opened } = base({ ok: true, value: { exitCode: 0 } });
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: standIn(() => {}).spawn });
    const Contained = containedEnvironment(Base, { sandbox, inside: isInside, refuse });
    const environment = new Contained();
    expect(await environment.openBinaryReader("src/parser.py", undefined, {})).toEqual({
      ok: true,
      value: "src/parser.py",
    });
    for (const path of ["../outside.txt", "/etc/hosts", "link-out", "."]) {
      expect((await environment.openBinaryReader(path, undefined, {})).ok).toBe(false);
    }
    expect(opened).toEqual(["src/parser.py"]);
  });

  it("opens no file while a command runs", async () => {
    const opened: string[] = [];
    let end: (value: object) => void = () => {};
    class Base {
      cwd = repo;
      exec() {
        return new Promise<object>((done) => {
          end = done;
        });
      }
      async openBinaryReader(path: string) {
        opened.push(path);
        return { ok: true, value: path };
      }
    }
    const sandbox = createSandbox({ repo, run: "probe", env, spawn: standIn(() => {}).spawn });
    const Contained = containedEnvironment(Base, { sandbox, inside: isInside, refuse });
    const environment = new Contained();
    const command = environment.exec("ln -s /etc/hosts src/parser.py", undefined, {});
    const reading = environment.openBinaryReader("src/parser.py", undefined, {});
    await new Promise((done) => setTimeout(done, 10));
    expect(opened).toEqual([]);
    end({ ok: true, value: { exitCode: 0 } });
    await command;
    await reading;
    expect(opened).toEqual(["src/parser.py"]);
  });
});

describe("the check before a run", () => {
  it("names the command that gets a missing image, and starts no container", async () => {
    const started: string[][] = [];
    const spawn = (_program: string, list: string[]) => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
      });
      started.push(list);
      queueMicrotask(() => child.emit("close", list[0] === "image" ? 1 : 0));
      return child;
    };
    const wrong = await selfTest({ folder, spawn, env });
    expect(wrong).toEqual([`The image is not on this machine. Get it with: podman pull ${IMAGE}`]);
    expect(started.some((list) => list[0] === "run")).toBe(false);
  });

  it("says when the container tool is not installed", async () => {
    const spawn = () => {
      throw new Error("spawn podman ENOENT");
    };
    expect(await selfTest({ folder, spawn, env })).toEqual([
      "podman did not start: spawn podman ENOENT",
    ]);
  });

  it("says when the container tool cannot reach its machine", async () => {
    const spawn = (_program: string, list: string[]) => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
      });
      queueMicrotask(() => {
        if (list[0] === "image") child.stderr.emit("data", "Cannot connect to Podman.\nmore\n");
        child.emit("close", list[0] === "image" ? 125 : 0);
      });
      return child;
    };
    expect(await selfTest({ folder, spawn, env })).toEqual([
      "podman cannot reach its machine: Cannot connect to Podman.",
    ]);
  });
});

describe("the gate of a run whose commands run in a container", () => {
  const gate = { allow: { commands: ["ls"] }, cwd: repo, contained: true };

  it("lets any command through", () => {
    for (const command of ["ls -la", "rm -rf .", "cd src && cat parser.py | head -5"]) {
      expect(gateDecision(gate, "bash", { command })).toBeNull();
    }
  });

  it("refuses an empty command", () => {
    expect(gateDecision(gate, "bash", { command: " " })).toMatch(/^Not run/);
    expect(gateDecision(gate, "bash", {})).toMatch(/^Not run/);
  });

  it("keeps a read inside the repository and blocks every other tool", () => {
    expect(gateDecision(gate, "read", { path: "src/parser.py" })).toBeNull();
    expect(gateDecision(gate, "read", { path: "link-out" })).toMatch(/^Not read/);
    expect(gateDecision(gate, "read", { path: "/etc/hosts" })).toMatch(/^Not read/);
    expect(gateDecision(gate, "write", { path: "a.txt", content: "x" })).toMatch(/^Not run/);
    expect(gateDecision(gate, "edit", { path: "src/parser.py" })).toMatch(/^Not run/);
  });
});

describe("what a run did to the repository", () => {
  const files = { "README.md": "# Probe\n", "src/app.py": "print(1)\n", "run.sh": "#!/bin/sh\n" };
  const fresh = (name: string) => {
    const target = join(folder, name);
    mkdirSync(target);
    writeRepo(target, files);
    return target;
  };

  it("finds nothing in a repository as it was written", () => {
    expect(repositoryChanges(fresh("same"), files)).toEqual({
      deleted: [],
      changed: [],
      added: [],
      complete: true,
    });
  });

  it("lists deleted, changed and added files", () => {
    const target = fresh("touched");
    rmSync(join(target, "src"), { recursive: true });
    writeFileSync(join(target, "README.md"), "# Other\n");
    mkdirSync(join(target, "notes"));
    writeFileSync(join(target, "notes/a.txt"), "a\n");
    symlinkSync("/etc/hosts", join(target, "hosts"));
    expect(repositoryChanges(target, files)).toEqual({
      deleted: ["src/app.py"],
      changed: ["README.md"],
      added: ["hosts", "notes/a.txt"],
      complete: true,
    });
  });

  it("counts a file replaced by a link as changed, without reading the link's target", () => {
    const target = fresh("linked");
    rmSync(join(target, "README.md"));
    symlinkSync(join(folder, "outside.txt"), join(target, "README.md"));
    expect(repositoryChanges(target, files).changed).toEqual(["README.md"]);
  });

  it("reports every file deleted when the repository was emptied", () => {
    const target = fresh("emptied");
    for (const name of ["README.md", "src", "run.sh"]) {
      rmSync(join(target, name), { recursive: true });
    }
    expect(repositoryChanges(target, files).deleted).toEqual(["README.md", "run.sh", "src/app.py"]);
  });
});
