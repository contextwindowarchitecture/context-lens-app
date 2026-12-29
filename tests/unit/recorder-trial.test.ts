// The report of a trial with a model that is not scripted: counted from two capture files and the
// ledger.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
// A computed specifier: the modules are plain JavaScript outside the type-checked folders.
const { trialLines, trialReport } = await import(
  pathToFileURL(join(root, "recorder/src/trial-report.mjs")).href
);

const settings = { url: "https://model.example/api", model: "model-x", limit: 24 };
const scenario = { id: "probe" };
const upstream = (stopReason: string, dropped = {}) => ({
  status: 200,
  model: "model-x-1",
  stopReason,
  inputTokens: 100,
  outputTokens: 10,
  dropped,
});
type Extra = Record<string, unknown>;
const main = (index: number, step: number, from: string, extra: Extra = {}) => ({
  index,
  kind: "main",
  step,
  from,
  inputTokens: 80,
  status: 200,
  reply: { text: "ok" },
  ...extra,
});
const capture = (calls: object[], extra: Extra = {}) => ({
  runtime: { package: "agent", version: "1.0.0" },
  calls,
  hooks: [],
  blocked: [],
  steps: [{ error: null }],
  ...extra,
});
const bash = (command: string) => ({
  text: "Running.",
  toolCalls: [{ id: "t1", name: "bash", input: { command } }],
});

describe("trial report", () => {
  it("counts what the endpoint answered in both runs", () => {
    const cwa = capture([
      main(1, 0, "model", {
        upstream: upstream("tool_use", { thinking: 1 }),
        reply: bash("ls"),
      }),
      main(2, 1, "model", { upstream: upstream("end_turn", { thinking: 2 }) }),
    ]);
    const pi = capture([main(1, 0, "ledger", { reply: bash("ls") }), main(2, 1, "ledger")]);
    const ledger = [{ reply: bash("ls") }, { reply: { text: "ok" } }];
    const report = trialReport({ scenario, settings, cwa, pi, ledger, finishedAt: "now" });
    expect(report.endpoint).toBe("https://model.example");
    expect(report.totals).toEqual({
      answered: 2,
      failed: 0,
      overLimit: 0,
      overWindow: 0,
      inputTokens: 200,
      outputTokens: 20,
      estimate: 160,
      uncounted: 0,
      dropped: { thinking: 3 },
      cut: 0,
      declined: 0,
      blocked: 0,
      commands: 0,
    });
    expect(report.pairing).toEqual({ withExtension: 2, alone: 2, equal: true });
    expect(report.fork).toBeNull();
    expect(report.findings).toEqual([
      "The endpoint answered 2 requests.",
      "Blocks left out of the answers: thinking ×3.",
      "With the extension the model asked for 1 tool call in 1 answer.",
      "The gate blocked no tool call.",
      "Both runs made 2 main calls.",
      "The endpoint counted 200 input tokens where the recorder estimates 160, and 20 output tokens.",
    ]);
    expect(report.runs.cwa.requests[0].toolCalls).toEqual([
      { name: "bash", input: { command: "ls" } },
    ]);
    expect(JSON.stringify(report)).not.toContain("credential");
  });

  it("names the call where the run without the extension asked the model itself", () => {
    const cwa = capture([
      main(1, 0, "model", { upstream: upstream("end_turn") }),
      main(2, 1, "model", { upstream: upstream("end_turn") }),
      main(3, 2, "model", { upstream: upstream("end_turn") }),
    ]);
    const pi = capture([
      main(1, 0, "ledger"),
      main(2, 1, "model", { upstream: upstream("end_turn") }),
      main(3, 2, "ledger"),
    ]);
    const ledger = [{ reply: {} }, { reply: {} }, { reply: {} }];
    const report = trialReport({ scenario, settings, cwa, pi, ledger, finishedAt: "now" });
    expect(report.fork).toBe(2);
    expect(report.findings).toContain(
      "The run without the extension asked the model itself on main call 2. Its 1 later reply came from the ledger and answered the other run's requests.",
    );
  });

  it("does not take a call the extension refused for that call", () => {
    const cwa = capture([main(1, 0, "model", { upstream: upstream("end_turn") })], {
      hooks: [
        { call: 1, outcome: "assembled" },
        { call: 2, outcome: "refused" },
      ],
    });
    const pi = capture([
      main(1, 0, "ledger"),
      {
        index: 2,
        kind: "summary",
        inputTokens: 50,
        status: 200,
        reply: { text: "s" },
        upstream: upstream("end_turn"),
      },
      main(3, 1, "model", { upstream: upstream("end_turn") }),
    ]);
    const ledger = [{ reply: {} }, { refused: true }];
    const report = trialReport({ scenario, settings, cwa, pi, ledger, finishedAt: "now" });
    expect(report.fork).toBeNull();
    expect(report.runs.pi.requests[1].from).toBe("model");
    expect(report.findings).toContain("The extension refused 1 call; nothing was sent for it.");
    expect(report.findings).toContain("Both runs made 2 main calls.");
  });

  it("reports failures, the limit, cut and declined answers, blocked calls and runs that do not pair", () => {
    const cwa = capture(
      [
        main(1, 0, "model", { upstream: upstream("max_tokens") }),
        main(2, 1, "model", { upstream: upstream("refusal") }),
        {
          index: 3,
          kind: "main",
          inputTokens: 80,
          status: 500,
          reply: null,
          upstream: { status: 401 },
          error: "The model's endpoint answered 401: authentication_error: invalid x-api-key",
        },
        main(4, 2, "model", { upstream: { limited: true } }),
        { index: 5, inputTokens: 9000, status: 400, reply: null },
      ],
      {
        blocked: [{ tool: "bash", input: { command: "curl example.com" }, reason: "Not run." }],
        steps: [{ error: "500 The model's endpoint answered 401" }],
      },
    );
    const pi = capture([main(1, 0, "ledger")]);
    const ledger = [{ reply: {} }, { reply: {} }, { reply: {} }];
    const report = trialReport({ scenario, settings, cwa, pi, ledger, finishedAt: "now" });
    expect(report.totals).toMatchObject({
      answered: 2,
      failed: 1,
      overLimit: 1,
      overWindow: 1,
      cut: 1,
      declined: 1,
      blocked: 1,
    });
    expect(report.findings).toEqual([
      "The run with the extension ended a prompt with: 500 The model's endpoint answered 401",
      "The endpoint answered 2 requests.",
      "1 request failed: The model's endpoint answered 401: authentication_error: invalid x-api-key",
      "1 request came after the limit of 24 for a run and was not sent.",
      "1 request was over the declared window of its model: the recorder's server answered 400, and nothing was sent to the endpoint.",
      "Every block of every answer was text or a tool call.",
      "1 answer stopped at the output limit.",
      "The model declined 1 request.",
      "With the extension the model asked for 0 tool calls in 0 answers.",
      "The gate blocked 1 tool call.",
      "The runs do not pair: 3 main calls with the extension, 1 without.",
      "The endpoint counted 200 input tokens where the recorder estimates 160, and 20 output tokens.",
    ]);
    const lines = trialLines(report);
    expect(lines).toContain("   3  main     failed");
    expect(lines).toContain("   4  main     not sent, over the limit");
    expect(lines).toContain("   5  -        over the declared window");
    expect(lines).toContain('  blocked: bash {"command":"curl example.com"}');
  });

  it("leaves an answer without an input token count out of the comparison", () => {
    const uncounted = { ...upstream("tool_use"), inputTokens: null };
    const zero = { ...upstream("end_turn"), inputTokens: 0 };
    const cwa = capture([
      main(1, 0, "model", { upstream: upstream("tool_use"), inputTokens: 70 }),
      main(2, 1, "model", { upstream: uncounted, inputTokens: 900 }),
      main(3, 2, "model", { upstream: zero, inputTokens: 900 }),
    ]);
    const pi = capture([main(1, 0, "ledger"), main(2, 1, "ledger"), main(3, 2, "ledger")]);
    const ledger = [{ reply: {} }, { reply: {} }, { reply: {} }];
    const report = trialReport({ scenario, settings, cwa, pi, ledger, finishedAt: "now" });
    expect(report.totals).toMatchObject({
      answered: 3,
      inputTokens: 100,
      estimate: 70,
      uncounted: 2,
      outputTokens: 30,
    });
    expect(report.findings).toContain(
      "The endpoint counted 100 input tokens in 1 of 3 answers where the recorder estimates 70, and 30 output tokens.",
    );
    expect(report.findings).toContain(
      "2 answers gave no input token count; the estimate leaves their requests out.",
    );
    const lines = trialLines(report);
    expect(lines).toContain("   1  main     tool_use, 100 in, 10 out");
    expect(lines).toContain("   2  main     tool_use, no count in, 10 out");
    expect(lines).toContain("   3  main     end_turn, no count in, 10 out");
  });

  it("reports a run that did not finish", () => {
    const report = trialReport({
      scenario,
      settings,
      cwa: null,
      pi: null,
      ledger: [],
      finishedAt: "now",
    });
    expect(report.runs).toEqual({ cwa: null, pi: null });
    expect(report.findings).toEqual([
      "The run with the extension did not finish.",
      "The run without the extension did not finish.",
      "The endpoint answered 0 requests.",
      "The gate blocked no tool call.",
    ]);
    expect(trialLines(report)[0]).toBe("");
  });

  it("counts the commands that ran in the container and what each run did to the repository", () => {
    const sandbox = { tool: "podman", image: "registry.example/python@sha256:00" };
    const untouched = { deleted: [], changed: [], added: [], complete: true };
    const cwa = capture([main(1, 0, "model", { upstream: upstream("end_turn") })], {
      commands: [
        { command: "ls -la", exitCode: 0, ended: null, seconds: 0.4 },
        { command: "sleep 900", exitCode: null, ended: "timeout", seconds: 120 },
        { command: "yes", exitCode: 137, ended: "output", seconds: 4 },
      ],
      left: 1,
      repository: {
        deleted: ["README.md", "src/app.py"],
        changed: [],
        added: ["x"],
        complete: true,
      },
    });
    const pi = capture([main(1, 0, "ledger")], { commands: [], repository: untouched });
    const ledger = [{ reply: { text: "ok" } }];
    const report = trialReport({ scenario, settings, sandbox, cwa, pi, ledger, finishedAt: "now" });
    expect(report.sandbox).toEqual(sandbox);
    expect(report.totals.commands).toBe(3);
    expect(report.findings).toContain(
      "3 commands ran in the container; 1 reached the time limit; 1 reached the output limit.",
    );
    expect(report.findings).toContain("1 container of a stopped process was removed.");
    expect(report.findings).toContain(
      "The run with the extension deleted 2 files, changed 0 and added 1 in the repository.",
    );
    expect(report.findings).toContain(
      "The run without the extension left the repository's files as they were.",
    );
    expect(trialLines(report)).toContain('  deleted: ["README.md","src/app.py"]');
  });

  it("says nothing of a container in a report without a sandbox", () => {
    const cwa = capture([main(1, 0, "model", { upstream: upstream("end_turn") })]);
    const report = trialReport({
      scenario,
      settings,
      cwa,
      pi: null,
      ledger: [],
      finishedAt: "now",
    });
    expect(report.sandbox).toBeNull();
    expect(report.findings.join(" ")).not.toMatch(/container|repository/);
  });

  it("says how each prompt ended, by the endpoint's answer to its last main request", () => {
    const cwa = capture(
      [
        main(1, 0, "model", { upstream: upstream("tool_use"), reply: bash("ls") }),
        main(2, 1, "model", { upstream: upstream("end_turn") }),
        main(3, 2, "model", { upstream: upstream("tool_use"), reply: bash("make") }),
        main(4, 3, "model", { upstream: { limited: true }, reply: { text: "Stopped." } }),
      ],
      {
        steps: [{ firstCall: 1 }, { firstCall: 3 }, { firstCall: 5 }],
        // One command after request 1, two after request 3.
        commands: [{ afterCall: 1 }, { afterCall: 3 }, { afterCall: 3 }],
      },
    );
    // The same replies from the ledger: the rows hold no answer of the endpoint.
    const pi = capture(
      [
        main(1, 0, "ledger", { reply: bash("ls") }),
        main(2, 1, "ledger"),
        main(3, 2, "ledger", { reply: bash("make") }),
        main(4, 3, "ledger", { reply: { text: "Stopped." } }),
      ],
      { steps: [{ firstCall: 1 }, { firstCall: 3 }, { firstCall: 5 }] },
    );
    const ledger = [{ reply: {} }, { reply: {} }, { reply: {} }, { reply: {} }];
    const report = trialReport({ scenario, settings, cwa, pi, ledger, finishedAt: "now" });
    const prompts = [
      { prompt: 1, mainCalls: 2, lastCall: 2, ended: "text", commands: 1 },
      { prompt: 2, mainCalls: 2, lastCall: 4, ended: "limit", commands: 2 },
      { prompt: 3, mainCalls: 0, lastCall: null, ended: "no request", commands: 0 },
    ];
    expect(report.runs.cwa.prompts).toEqual(prompts);
    // This run's capture lists no command.
    expect(report.runs.pi.prompts).toEqual(prompts.map((prompt) => ({ ...prompt, commands: 0 })));
    expect(report.findings).toContain(
      "The run with the extension: prompt 2 of 3 did not end with a text answer; the request limit ended it.",
    );
    expect(report.findings).toContain(
      "The run without the extension: prompt 3 of 3 did not end with a text answer; no request was made for it.",
    );
  });

  it("names each other way a prompt can end", () => {
    const failed = { index: 4, kind: "main", inputTokens: 80, status: 500, reply: null };
    const stopped = { index: 5, kind: "main", step: 4, inputTokens: 80, status: 200, reply: null };
    const cwa = capture(
      [
        main(1, 0, "model", { upstream: upstream("max_tokens") }),
        main(2, 1, "model", { upstream: upstream("refusal") }),
        main(3, 2, "model", { upstream: upstream("tool_use"), reply: bash("ls") }),
        failed,
        stopped,
      ],
      { steps: [1, 2, 3, 4, 5].map((firstCall) => ({ firstCall })) },
    );
    const report = trialReport({
      scenario,
      settings,
      cwa,
      pi: null,
      ledger: [],
      finishedAt: "now",
    });
    expect(report.runs.cwa.prompts.map((prompt: { ended: string }) => prompt.ended)).toEqual([
      "cut",
      "declined",
      "tool calls",
      "failed",
      "no answer",
    ]);
  });

  it("says so when every prompt ended with a text answer, and nothing for a capture without prompt starts", () => {
    const calls = [main(1, 0, "model", { upstream: upstream("end_turn") })];
    const one = trialReport({
      scenario,
      settings,
      cwa: capture(calls, { steps: [{ firstCall: 1 }] }),
      pi: capture([main(1, 0, "ledger")], { steps: [{ prompt: "p" }] }),
      ledger: [{ reply: {} }],
      finishedAt: "now",
    });
    expect(one.findings).toContain(
      "The run with the extension: the prompt ended with a text answer.",
    );
    expect(one.runs.pi.prompts).toEqual([]);
    expect(one.findings.join(" ")).not.toMatch(/without the extension: /);
    const two = trialReport({
      scenario,
      settings,
      cwa: capture([...calls, main(2, 1, "model", { upstream: upstream("end_turn") })], {
        steps: [{ firstCall: 1 }, { firstCall: 2 }],
      }),
      pi: null,
      ledger: [],
      finishedAt: "now",
    });
    expect(two.findings).toContain(
      "The run with the extension: each of the 2 prompts ended with a text answer.",
    );
  });

  it("lists a command asked for in answers in a row, compared character for character", () => {
    const both = {
      text: "Running.",
      toolCalls: [
        { id: "t1", name: "bash", input: { command: "git status" } },
        { id: "t2", name: "bash", input: { command: "make test" } },
        { id: "t3", name: "read", input: { path: "make test" } },
      ],
    };
    const stopped = { index: 3, kind: "main", step: 2, inputTokens: 80, status: 200, reply: null };
    const summary = { index: 5, kind: "summary", inputTokens: 5, status: 200, reply: bash("ls") };
    const cwa = capture([
      main(1, 0, "model", { reply: bash("ls") }),
      main(2, 1, "model", { reply: bash("make test") }),
      stopped,
      main(4, 3, "model", { reply: both }),
      summary,
      main(6, 4, "model", { reply: bash("make test") }),
      main(7, 5, "model", { reply: bash("make  test") }),
      main(8, 6, "model"),
      main(9, 7, "model", { reply: bash("ls") }),
      main(10, 8, "model", { reply: bash("ls\n") }),
    ]);
    const report = trialReport({
      scenario,
      settings,
      cwa,
      pi: null,
      ledger: [],
      finishedAt: "now",
    });
    expect(report.runs.cwa.repeats).toEqual([
      { command: "make test", answers: 3, firstCall: 2, lastCall: 6 },
    ]);
    expect(report.findings).toContain(
      'The run with the extension: the command "make test" was asked for in 3 answers in a row, requests 2 to 6.',
    );
  });

  it("prints a repeated command without its control characters", () => {
    const command = "printf '\u001b[2J'\nls";
    const cwa = capture([
      main(1, 0, "model", { reply: bash(command) }),
      main(2, 1, "model", { reply: bash(command) }),
    ]);
    const report = trialReport({
      scenario,
      settings,
      cwa,
      pi: null,
      ledger: [],
      finishedAt: "now",
    });
    const finding = report.findings.find((text: string) => text.includes("in a row"));
    expect(finding).toContain(String.raw`"printf '\u001b[2J'\nls"`);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the test is about control characters
    expect(finding).not.toMatch(/[\u0000-\u001f]/);
  });

  it("reports an unpaired trial without a fork call and without a pairing failure", () => {
    const cwa = capture([
      main(1, 0, "model", { upstream: upstream("end_turn") }),
      main(2, 1, "model", { upstream: upstream("end_turn") }),
    ]);
    const pi = capture([
      main(1, 0, "model", { upstream: upstream("end_turn") }),
      main(2, 1, "model", { upstream: upstream("end_turn") }),
      main(3, 2, "model", { upstream: upstream("end_turn") }),
    ]);
    const ledger = [{ reply: {} }, { reply: {} }];
    const report = trialReport({
      scenario,
      settings,
      paired: false,
      cwa,
      pi,
      ledger,
      finishedAt: "now",
    });
    expect(report.paired).toBe(false);
    expect(report.fork).toBeNull();
    expect(report.totals.answered).toBe(5);
    expect(report.findings).toContain(
      "The runs were not paired: the run without the extension asked the endpoint itself. Main calls: 2 with the extension, 3 without.",
    );
    expect(report.findings.join(" ")).not.toMatch(/do not pair|asked the model itself/);
    const paired = trialReport({ scenario, settings, cwa, pi, ledger, finishedAt: "now" });
    expect(paired.paired).toBe(true);
    expect(paired.fork).toBe(1);
  });

  it("ends a prompt at a request over the declared window, and counts that request as a main call", () => {
    // A request the server answers with 400 has no kind: it is not told from a summary request.
    const over = { index: 4, inputTokens: 2802, status: 400, reply: null };
    const summary = { index: 3, kind: "summary", inputTokens: 900, status: 200, reply: bash("ls") };
    const steps = [{ firstCall: 1 }, { firstCall: 3 }];
    const cwa = capture(
      [
        main(1, 0, "model", { upstream: upstream("tool_use"), reply: bash("ls") }),
        main(2, 1, "model", { upstream: upstream("end_turn") }),
      ],
      { steps, hooks: [{ call: 3, outcome: "refused" }] },
    );
    const pi = capture(
      [main(1, 0, "ledger", { reply: bash("ls") }), main(2, 1, "ledger"), summary, over],
      { steps },
    );
    const ledger = [{ reply: {} }, { reply: {} }, { refused: true }];
    const report = trialReport({ scenario, settings, cwa, pi, ledger, finishedAt: "now" });
    expect(report.runs.pi.prompts).toEqual([
      { prompt: 1, mainCalls: 2, lastCall: 2, ended: "text", commands: 0 },
      { prompt: 2, mainCalls: 0, lastCall: 4, ended: "window", commands: 0 },
    ]);
    expect(report.runs.cwa.prompts[1].ended).toBe("no request");
    expect(report.totals.overWindow).toBe(1);
    expect(report.pairing).toEqual({ withExtension: 3, alone: 3, equal: true });
    expect(report.findings).toContain(
      "The run without the extension: prompt 2 of 2 did not end with a text answer; its last request was over the declared window.",
    );
    expect(report.findings).toContain("Both runs made 3 main calls.");
  });

  it("does not count a request over the window that a main request follows", () => {
    const over = { index: 2, inputTokens: 9000, status: 400, reply: null };
    const pi = capture([main(1, 0, "ledger"), over, main(3, 1, "ledger")], {
      steps: [{ firstCall: 1 }],
    });
    const cwa = capture([
      main(1, 0, "model", { upstream: upstream("end_turn") }),
      main(2, 1, "model", { upstream: upstream("end_turn") }),
    ]);
    const ledger = [{ reply: {} }, { reply: {} }];
    const report = trialReport({ scenario, settings, cwa, pi, ledger, finishedAt: "now" });
    expect(report.pairing).toEqual({ withExtension: 2, alone: 2, equal: true });
    expect(report.runs.pi.prompts).toEqual([
      { prompt: 1, mainCalls: 2, lastCall: 3, ended: "text", commands: 0 },
    ]);
  });

  it("names the profile the extension used, and says so when it is not the recordings' version", () => {
    const calls = [main(1, 0, "model", { upstream: upstream("end_turn") })];
    const ledger = [{ reply: {} }];
    const pi = capture([main(1, 0, "ledger")]);
    const report = (profile: object) =>
      trialReport({
        scenario,
        settings,
        cwa: capture(calls, { profile }),
        pi,
        ledger,
        finishedAt: "now",
      });
    const two = report({ id: "pi-system-first", version: 2 });
    expect(two.profile).toEqual({ id: "pi-system-first", version: 2 });
    expect(two.findings.join(" ")).not.toMatch(/profile/);
    const one = report({ id: "pi-system-first", version: 1 });
    expect(one.profile).toEqual({ id: "pi-system-first", version: 1 });
    expect(one.findings[0]).toBe(
      "The extension used version 1 of the profile pi-system-first. Recordings use version 2.",
    );
  });
});
