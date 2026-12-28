// Runs the command of a tool call in a container, for a run whose model is not scripted.
//
// Pi, the extension and the credential stay on the host. The command of a `bash` call runs in a
// new container with no network, a read-only root, no capability and none of the host's
// variables. The scenario's repository is the one folder the container shares with the host, at
// the path Pi reports. The container is removed when its command ends, so no process outlives
// its command.
//
// A `read` call reads on the host. Commands and reads take one lock, so no command runs between
// the check of a read's path and the opening of its file.
//
// There is no other way to run a command here: a container that cannot start is an error.
import { spawn as nodeSpawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

export const TOOL = "podman";
// Python as the scenarios' repositories need it, with bash and the usual file tools.
export const IMAGE =
  "docker.io/library/python:3.14-slim@sha256:6d1ef73b35eb9aa9e2e268517bc82e2e8ec7a74dbac397b46c70b020331084d0";
export const LABEL = "context-lens-recorder";
export const HOSTNAME = "sandbox";
/**
 * `seconds` is a command's time limit when the call names none; `maxSeconds` is the most a call
 * may name. `fileBytes` is the largest file a command may write: the repository is on the host's
 * disk, and a command that writes without end is stopped there. `outputBytes` is the most output
 * a command may print: Pi keeps a command's whole output in a file on the host, so a command over
 * the limit is stopped.
 */
export const LIMITS = {
  memory: "1g",
  pids: 256,
  cpus: 2,
  fileBytes: 16 * 1024 * 1024,
  outputBytes: 4 * 1024 * 1024,
  seconds: 120,
  maxSeconds: 600,
};
/** Every variable a command gets. Python writes no `__pycache__`, so a run adds no file of its own. */
export const ENVIRONMENT = {
  HOME: "/tmp",
  LANG: "C.UTF-8",
  PATH: "/usr/local/bin:/usr/bin:/bin",
  PYTHONDONTWRITEBYTECODE: "1",
};
// Seconds the container may outlive the host's own time limit before it stops itself. This is
// what ends a command whose Pi process was stopped.
const GRACE = 10;
// What a command's output ends with when the command was stopped at the output limit.
const OUTPUT_NOTE = `\n[Stopped: the command printed more than ${LIMITS.outputBytes / 1024 / 1024} MiB.]\n`;

/** True for `path` equal to `root` or below it, by the text of the two paths. */
function within(root, path) {
  const tail = relative(root, path);
  return tail === "" || (tail !== ".." && !tail.startsWith(`..${sep}`) && !isAbsolute(tail));
}

/**
 * The arguments of the container tool for one command.
 *
 * `source` is the repository on the host with its links resolved; `repo` is the path Pi reports
 * for it, and the path it has in the container. `command` is a line for bash, or a program and
 * its arguments.
 */
export function containerArgs({ image, name, label, source, repo, cwd, seconds, command }) {
  return [
    "run",
    "--rm",
    "--pull=never",
    `--name=${name}`,
    `--label=${label}`,
    "--network=none",
    "--http-proxy=false",
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    // The host user's id, which is not root and owns the repository's files.
    "--userns=keep-id",
    `--hostname=${HOSTNAME}`,
    `--memory=${LIMITS.memory}`,
    `--pids-limit=${LIMITS.pids}`,
    `--cpus=${LIMITS.cpus}`,
    `--ulimit=fsize=${LIMITS.fileBytes}:${LIMITS.fileBytes}`,
    `--timeout=${Math.ceil(seconds) + GRACE}`,
    "--unsetenv-all",
    ...Object.entries(ENVIRONMENT).map(([key, value]) => `--env=${key}=${value}`),
    `--volume=${source}:${repo}`,
    `--workdir=${within(repo, cwd) ? cwd : repo}`,
    image,
    ...(typeof command === "string" ? ["bash", "-c", command] : command),
  ];
}

// Prints one line for each regular file below the current folder: its SHA-256 and its path.
const LISTING = "find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum";

/** What `LISTING` prints for `folder` when the container sees the files the host has. */
function listing(folder) {
  const lines = [];
  const walk = (at, prefix) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(join(at, entry.name), path);
      else if (entry.isFile()) {
        const hash = createHash("sha256").update(readFileSync(join(at, entry.name)));
        lines.push([path, `${hash.digest("hex")}  ${path}\n`]);
      }
    }
  };
  walk(folder, ".");
  return lines
    .sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
    .map(([, line]) => line)
    .join("");
}

/** Runs the container tool to its end. Resolves with its exit code and output; never rejects. */
function tool(spawn, env, args) {
  return new Promise((done) => {
    let output = "";
    let child;
    try {
      child = spawn(TOOL, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      done({ code: null, output: String(error?.message ?? error) });
      return;
    }
    child.stdout?.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      output += chunk;
    });
    child.once("error", (error) => done({ code: null, output: String(error?.message ?? error) }));
    child.once("close", (code) => done({ code, output }));
  });
}

/**
 * The sandbox of one run.
 *
 * `repo` is the folder Pi works in, as Pi reports it. `run` names the run in container names and
 * labels. The container tool itself gets `PATH`, the home folder it keeps its settings in, and
 * `TMPDIR`; none of them reaches a command.
 */
export function createSandbox({ repo, run, image = IMAGE, spawn = nodeSpawn, env = process.env }) {
  if (!isAbsolute(repo)) throw new Error("The sandbox needs the repository's absolute path.");
  const source = realpathSync(repo);
  if (`${source}${repo}`.includes(":")) {
    throw new Error("The sandbox cannot share a folder whose path holds a colon.");
  }
  const label = `${LABEL}=${run}`;
  const toolEnv = { PATH: env.PATH ?? "", HOME: homedir() };
  if (env.TMPDIR !== undefined) toolEnv.TMPDIR = env.TMPDIR;
  let count = 0;
  let last = Promise.resolve();

  return {
    repo,
    image,
    label,
    env: toolEnv,
    spawn,
    /** What to start for one command: the container's name, the tool's arguments and the time limit. */
    container(command, { cwd = repo, timeout } = {}) {
      const asked = Number.isFinite(timeout) && timeout > 0 ? timeout : LIMITS.seconds;
      const seconds = Math.min(asked, LIMITS.maxSeconds);
      count += 1;
      const name = `${LABEL}-${run}-${process.pid}-${count}`;
      return {
        name,
        seconds,
        argv: containerArgs({
          image,
          name,
          label,
          source,
          repo,
          cwd: resolve(repo, cwd),
          seconds,
          command,
        }),
      };
    },
    /** Stops and removes one container. Resolves when the tool has ended, whatever it answered. */
    remove(name) {
      return tool(spawn, toolEnv, ["rm", "--force", "--ignore", "--time=0", name]);
    },
    /**
     * Waits until a command in the container sees the repository's files as the host has them,
     * and resolves with the number of tries. The machine's file share shows a path that the host
     * deleted and wrote again as missing for some seconds. Rejects after `seconds`.
     */
    settle({ seconds = 30, pause = 500 } = {}) {
      return this.lock(async () => {
        const expected = listing(source);
        const until = Date.now() + seconds * 1000;
        for (let tries = 1; ; tries += 1) {
          const run = this.container(LISTING, { timeout: 30 });
          const seen = await tool(spawn, toolEnv, run.argv);
          if (seen.code === 0 && seen.output === expected) return tries;
          if (seen.code === null || Date.now() >= until) {
            const said =
              seen.code === 0 ? "it lists other files" : seen.output.trim().split("\n")[0];
            throw new Error(
              `The container does not see the repository as the host has it: ${said}`,
            );
          }
          await new Promise((wake) => setTimeout(wake, pause));
        }
      });
    },
    /** Removes every container this run left, for example after its Pi process was stopped. */
    async removeAll() {
      const listed = await tool(spawn, toolEnv, [
        "ps",
        "--all",
        "--quiet",
        `--filter=label=${label}`,
      ]);
      const ids = listed.code === 0 ? listed.output.split(/\s+/).filter(Boolean) : [];
      if (ids.length > 0)
        await tool(spawn, toolEnv, ["rm", "--force", "--ignore", "--time=0", ...ids]);
      return ids.length;
    },
    /** Runs `task` when every earlier task has ended. One command or one read runs at a time. */
    lock(task) {
      const result = last.then(task, task);
      last = result.catch(() => {});
      return result;
    },
  };
}

/**
 * The command runner of the Pi coding agent's `bash` tool, in the sandbox.
 *
 * Follows the tool's contract: resolves with the exit code, rejects with `timeout:<seconds>` at
 * the time limit and with `aborted` when the call is cancelled. A command over the output limit
 * is stopped and resolves with the exit code of a stopped command; its output ends with a note.
 * `onRun` gets one entry for each command: `{ command, exitCode, ended, seconds }`, where `ended`
 * is null, `timeout`, `aborted` or `output`.
 */
export function bashOperations(sandbox, { onRun } = {}) {
  const exec = (command, cwd, { onData, signal, timeout } = {}) =>
    new Promise((done, fail) => {
      if (signal?.aborted) {
        fail(new Error("aborted"));
        return;
      }
      const run = sandbox.container(command, { cwd, timeout });
      const started = Date.now();
      let ended = null;
      let child;
      let finished = false;
      // A tool that cannot start reports an error and then a close; only the first one counts.
      const finish = (exitCode, error) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        onRun?.({ command, exitCode, ended, seconds: (Date.now() - started) / 1000 });
        if (error) fail(error);
        else done({ exitCode });
      };
      // Removing the container ends the tool's own process; the kill is for a tool that hangs.
      const end = (why) => {
        if (ended !== null) return;
        ended = why;
        sandbox.remove(run.name).then(() => child?.kill("SIGKILL"));
      };
      const onAbort = () => end("aborted");
      const timer = setTimeout(() => end("timeout"), run.seconds * 1000);
      try {
        child = sandbox.spawn(TOOL, run.argv, {
          env: sandbox.env,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (error) {
        finish(null, error);
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      // Output passes until the limit; what comes after the limit is dropped.
      let bytes = 0;
      const forward = (chunk) => {
        if (bytes > LIMITS.outputBytes) return;
        bytes += chunk.length;
        if (bytes > LIMITS.outputBytes) {
          end("output");
          onData?.(Buffer.from(OUTPUT_NOTE));
        } else onData?.(chunk);
      };
      child.stdout?.on("data", forward);
      child.stderr?.on("data", forward);
      child.once("error", (error) => finish(null, error));
      child.once("close", (code) => {
        if (ended === "aborted") finish(null, new Error("aborted"));
        else if (ended === "timeout") finish(null, new Error(`timeout:${run.seconds}`));
        else finish(code ?? 1);
      });
    });
  return { exec: (...args) => sandbox.lock(() => exec(...args)) };
}

/**
 * A Pi Durable environment whose commands run in the sandbox and whose file reads stay inside the
 * repository.
 *
 * `Base` is Pi Durable's local environment class. `inside(root, path)` is the gate's test for a
 * path in the repository, and `refuse(path)` builds the result of a read that is outside it.
 * `onRun` gets one entry for each command, as `bashOperations` gives.
 */
export function containedEnvironment(Base, { sandbox, inside, refuse, onRun }) {
  return class extends Base {
    exec(command, options, context) {
      return sandbox.lock(async () => {
        const run = sandbox.container(command, { cwd: options?.cwd, timeout: options?.timeout });
        const started = Date.now();
        // The base class keeps the whole output in a file on the host. A command over the output
        // limit loses its container, which ends the tool's process and the output with it.
        let bytes = 0;
        let stopped;
        const onOutput = (text, ...rest) => {
          if (bytes > LIMITS.outputBytes) return;
          bytes += Buffer.byteLength(text);
          if (bytes > LIMITS.outputBytes) {
            stopped = sandbox.remove(run.name);
            options?.onOutput?.(OUTPUT_NOTE, ...rest);
          } else options?.onOutput?.(text, ...rest);
        };
        // The base class starts the tool as a program with its arguments, without a shell, and
        // keeps its handling of output, the time limit and a cancelled call.
        const result = await super.exec(
          [TOOL, ...run.argv],
          {
            ...options,
            cwd: sandbox.repo,
            env: sandbox.env,
            inheritEnv: false,
            timeout: run.seconds,
            onOutput,
          },
          context,
        );
        await stopped;
        // The base class stops the tool's process, which leaves the container running.
        if (!result.ok) await sandbox.remove(run.name);
        onRun?.({
          command: typeof command === "string" ? command : command.join(" "),
          exitCode: result.ok ? result.value.exitCode : null,
          ended: result.ok ? (stopped ? "output" : null) : result.error.code,
          seconds: (Date.now() - started) / 1000,
        });
        return result;
      });
    }

    openBinaryReader(path, options, context) {
      return sandbox.lock(() => {
        const target = resolve(this.cwd, path);
        return inside(sandbox.repo, target)
          ? super.openBinaryReader(path, options, context)
          : refuse(target);
      });
    }
  };
}

const ALLOWED_VARIABLES = new Set([
  ...Object.keys(ENVIRONMENT),
  // Set by bash and by the container tool.
  "HOSTNAME",
  "OLDPWD",
  "PWD",
  "SHLVL",
  "_",
  "container",
]);

/**
 * Checks on this machine that a command in the sandbox has what the design says, before a run
 * spends anything. `folder` is an existing folder to work in. Resolves with the list of what is
 * wrong; an empty list means every check passed.
 */
export async function selfTest({ folder, image = IMAGE, spawn = nodeSpawn, env = process.env }) {
  const base = mkdtempSync(join(folder, "sandbox-check-"));
  try {
    const repo = join(base, "repo");
    mkdirSync(repo);
    writeFileSync(join(repo, "probe.txt"), "from the host\n");
    writeFileSync(join(base, "outside.txt"), "outside\n");
    const sandbox = createSandbox({ repo, run: "check", image, spawn, env });

    const version = await tool(spawn, sandbox.env, ["--version"]);
    if (version.code !== 0)
      return [`${TOOL} did not start: ${version.output.trim() || "not found"}`];
    const present = await tool(spawn, sandbox.env, ["image", "exists", image]);
    if (present.code === 1)
      return [`The image is not on this machine. Get it with: ${TOOL} pull ${image}`];
    if (present.code !== 0) {
      return [`${TOOL} cannot reach its machine: ${present.output.trim().split("\n")[0]}`];
    }

    const quoted = (path) => `'${path.replaceAll("'", `'\\''`)}'`;
    const script = [
      'echo "uid=$(id -u)"',
      'echo "net=$(ls /sys/class/net | tr "\\n" " ")"',
      'if touch /probe 2>/dev/null; then echo "root=writable"; else echo "root=read-only"; fi',
      'if touch /tmp/probe 2>/dev/null; then echo "tmp=writable"; else echo "tmp=read-only"; fi',
      'echo "env=$(env | cut -d= -f1 | sort | tr "\\n" " ")"',
      'echo "host=$(cat /proc/sys/kernel/hostname)"',
      'echo "pwd=$(pwd)"',
      'echo "probe=$(cat probe.txt)"',
      'if echo "from the container" > written.txt; then echo "write=ok"; else echo "write=failed"; fi',
      `if [ -e ${quoted(join(base, "outside.txt"))} ]; then echo "outside=visible"; else echo "outside=hidden"; fi`,
      `if [ -e ${quoted(homedir())} ]; then echo "home=visible"; else echo "home=hidden"; fi`,
      `if head -c ${2 * LIMITS.fileBytes} /dev/zero > big.bin 2>/dev/null; then echo "big=written"; else echo "big=stopped"; fi`,
      "rm -f big.bin",
      'python3 -c "print(\\"python=ok\\")"',
    ].join("\n");
    const operations = bashOperations(sandbox);
    let output = "";
    let exitCode;
    try {
      ({ exitCode } = await operations.exec(script, repo, {
        onData: (chunk) => {
          output += chunk;
        },
        timeout: 60,
      }));
    } catch (error) {
      return [`A command in the sandbox did not end: ${error.message}`];
    }
    const facts = Object.fromEntries(
      output
        .split("\n")
        .filter((line) => line.includes("="))
        .map((line) => [
          line.slice(0, line.indexOf("=")),
          line.slice(line.indexOf("=") + 1).trim(),
        ]),
    );
    const wrong = [];
    const expect = (ok, message) => {
      if (!ok) wrong.push(message);
    };
    if (exitCode !== 0 || facts.python !== "ok") {
      wrong.push(`The check command exited with ${exitCode}: ${output.trim().slice(-300)}`);
    }
    expect(
      /^[1-9]\d*$/.test(facts.uid ?? ""),
      `The command's user id is ${facts.uid}, not a user that is not root.`,
    );
    expect(facts.net === "lo", `The container has network interfaces: ${facts.net}.`);
    expect(facts.root === "read-only", "The container's root is writable.");
    expect(facts.tmp === "writable", "The command cannot write to /tmp.");
    const extra = (facts.env ?? "")
      .split(" ")
      .filter((name) => name && !ALLOWED_VARIABLES.has(name));
    expect(extra.length === 0, `The command has other variables: ${extra.join(", ")}.`);
    expect(facts.host === HOSTNAME, `The container's host name is ${facts.host}.`);
    expect(facts.pwd === repo, `The command's folder is ${facts.pwd}, not the repository's path.`);
    expect(facts.probe === "from the host", "The command does not see the repository's files.");
    const written = join(repo, "written.txt");
    expect(
      facts.write === "ok" &&
        existsSync(written) &&
        readFileSync(written, "utf8") === "from the container\n",
      "A file the command writes in the repository does not reach the host.",
    );
    expect(facts.outside === "hidden", "The command sees a file outside the repository.");
    expect(facts.big === "stopped", "A command can write a file over the size limit.");
    expect(facts.home === "hidden", "The command sees the home folder.");
    if (wrong.length > 0) return wrong;

    // The time limit: the command is stopped and its container is gone.
    const started = Date.now();
    let limit = "ended by itself";
    try {
      await operations.exec("sleep 30", repo, { timeout: 1 });
    } catch (error) {
      limit = error.message;
    }
    expect(limit === "timeout:1", `A command over its time limit ${limit}.`);
    expect(
      Date.now() - started < 15_000,
      "Stopping a command over its time limit took over 15 seconds.",
    );
    expect((await sandbox.removeAll()) === 0, "A stopped command left its container.");

    // The output limit: the command is stopped and what it printed after the limit is dropped.
    let printed = 0;
    let flood = "did not end";
    try {
      await operations.exec("yes", repo, {
        onData: (chunk) => {
          printed += chunk.length;
        },
        timeout: 30,
      });
      flood = "ended";
    } catch (error) {
      flood = error.message;
    }
    expect(
      flood === "ended" && printed <= LIMITS.outputBytes + OUTPUT_NOTE.length,
      `A command that prints without end was not stopped at the output limit (${flood}, ${printed} bytes).`,
    );
    expect(
      (await sandbox.removeAll()) === 0,
      "A command stopped for its output left its container.",
    );
    return wrong;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
