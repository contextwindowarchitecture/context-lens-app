// The recorder's tool gate: which tool calls of a recording may run.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
// A computed specifier: the modules are plain JavaScript outside the type-checked folders.
const load = (path: string) => import(pathToFileURL(join(root, "recorder/src", path)).href);
const { gateDecision } = await load("gate.mjs");

// A repository with one file, next to a file outside it and a link that leaves it.
const folder = mkdtempSync(join(tmpdir(), "gate-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const cwd = join(folder, "repo");
mkdirSync(join(cwd, "src"), { recursive: true });
writeFileSync(join(cwd, "src/parser.py"), "def parse(text):\n    return {}\n");
writeFileSync(join(folder, "outside.txt"), "outside\n");
symlinkSync(join(folder, "outside.txt"), join(cwd, "link-out"));
symlinkSync(join(cwd, "src/parser.py"), join(cwd, "link-in"));

const gate = { allow: { commands: ["ls", "python3 -m unittest"] }, cwd };
const bash = (command: unknown) => gateDecision(gate, "bash", { command });
const read = (path: unknown) => gateDecision(gate, "read", { path });

describe("tool gate", () => {
  it("lets a listed command run", () => {
    expect(bash("ls")).toBeNull();
    expect(bash("python3 -m unittest")).toBeNull();
  });

  it.each([
    "rm -rf .",
    "ls; rm -rf .",
    "ls && rm -rf .",
    "ls -la",
    " ls",
    "ls ",
    "LS",
    "python3 -m unittest -v",
    "",
  ])("blocks the command %j", (command) => {
    expect(bash(command)).toBe(
      "Not run. This recording runs only these commands, typed exactly as shown with nothing added: `ls`, `python3 -m unittest`. The read tool reads a file inside the repository.",
    );
  });

  it("blocks a bash call with no command text", () => {
    expect(bash(undefined)).toMatch(/^Not run\./);
    expect(bash(["ls"])).toMatch(/^Not run\./);
    expect(gateDecision(gate, "bash", null)).toMatch(/^Not run\./);
  });

  it("runs no command for a scenario that lists none", () => {
    for (const allow of [undefined, {}, { commands: [] }]) {
      expect(gateDecision({ allow, cwd }, "bash", { command: "ls" })).toBe(
        "Not run. This recording runs no commands.",
      );
    }
  });

  it("lets a file inside the repository be read", () => {
    expect(read("src/parser.py")).toBeNull();
    expect(read("./src/../src/parser.py")).toBeNull();
    expect(read(join(cwd, "src/parser.py"))).toBeNull();
    expect(read(join(realpathSync(cwd), "src/parser.py"))).toBeNull();
    expect(read("link-in")).toBeNull();
  });

  it("lets a missing path inside the repository through, for Pi to report", () => {
    expect(read("src/missing.py")).toBeNull();
    expect(read("missing/deeper/file.txt")).toBeNull();
  });

  it.each(["../outside.txt", "src/../../outside.txt", "/etc/hosts", "link-out", "..", ".", ""])(
    "blocks reading %j",
    (path) => {
      expect(read(path)).toBe("Not read. This recording reads only files inside its repository.");
    },
  );

  it("blocks reading a file outside by its full path, and a read with no path", () => {
    expect(read(join(folder, "outside.txt"))).toMatch(/^Not read\./);
    expect(read(undefined)).toMatch(/^Not read\./);
  });

  it("blocks every other tool", () => {
    for (const tool of ["write", "edit", "powershell", "anything"]) {
      expect(gateDecision(gate, tool, { path: "src/parser.py" })).toBe(
        `Not run. This recording does not use the ${tool} tool.`,
      );
    }
  });
});

describe("the scenarios and the gate", () => {
  it.each(["crash-resume", "overflow", "prompt-injection"])(
    "%s: every scripted tool call is one its gate lets run",
    async (id) => {
      const scenario = (await load(`scenarios/${id}.mjs`)).default;
      const calls = scenario.calls.flatMap(
        (step: { reply?: Reply; piReply?: Reply; cwaReply?: Reply }) =>
          [step.reply, step.piReply, step.cwaReply].flatMap((reply) => reply?.toolCalls ?? []),
      );
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) {
        expect(gateDecision({ allow: scenario.allow, cwd }, call.name, call.input)).toBeNull();
      }
      // The list holds nothing a scripted reply does not use.
      const used = calls
        .filter((call: ToolCall) => call.name === "bash")
        .map((call: ToolCall) => call.input.command);
      expect([...scenario.allow.commands].sort()).toEqual([...new Set(used)].sort());
    },
  );
});

interface ToolCall {
  name: string;
  input: { command?: string; path?: string };
}
interface Reply {
  toolCalls?: ToolCall[];
}
