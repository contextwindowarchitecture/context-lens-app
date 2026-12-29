// What a trial with a model that is not scripted showed. Everything here is counted from the two
// capture files and the ledger; nothing is judged.
import { PROFILE } from "./cwa/registry.mjs";

const number = (value) => value.toLocaleString("en-US");
const plural = (count, one, many = `${one}s`) => `${number(count)} ${count === 1 ? one : many}`;

/** One request Pi made, as a row of the report. */
function row(call) {
  return {
    call: call.index,
    kind: call.kind ?? null,
    mainCall: call.step === undefined ? null : call.step + 1,
    // Who wrote the reply this run got: the model, asked by this run, or the ledger.
    from: call.kind === "summary" ? "model" : (call.from ?? null),
    estimate: call.inputTokens,
    // What Pi was answered: 200, 400 for a request over the declared window, 500 for a failure.
    answered: call.status,
    upstream: call.upstream ?? null,
    textLength: call.reply?.text?.length ?? 0,
    toolCalls: (call.reply?.toolCalls ?? []).map(({ name, input }) => ({ name, input })),
    error: call.error ?? null,
  };
}

/**
 * The commands a run was asked for in two or more answers in a row, in order of the first one.
 *
 * A command is the text of a `bash` call, compared character for character. A main request that
 * got no answer, such as one the process was stopped on, is passed over.
 */
function repeatedCommands(calls) {
  const open = new Map();
  const repeats = [];
  const close = (streak) => {
    if (streak.answers > 1) repeats.push(streak);
  };
  for (const call of calls) {
    if (call.kind !== "main" || !call.reply) continue;
    const commands = new Set(
      (call.reply.toolCalls ?? [])
        .filter((tool) => tool.name === "bash" && typeof tool.input?.command === "string")
        .map((tool) => tool.input.command),
    );
    for (const [command, streak] of open) {
      if (commands.has(command)) continue;
      close(streak);
      open.delete(command);
    }
    for (const command of commands) {
      const streak = open.get(command);
      if (streak) {
        streak.answers += 1;
        streak.lastCall = call.index;
      } else {
        open.set(command, { command, answers: 1, firstCall: call.index, lastCall: call.index });
      }
    }
  }
  for (const streak of open.values()) close(streak);
  return repeats.sort((a, b) => a.firstCall - b.firstCall);
}

/** How a prompt ended, as a clause for a finding. `text` has none: it is the expected end. */
const ENDINGS = {
  "tool calls": "its last answer asked for tool calls",
  limit: "the request limit ended it",
  cut: "its last answer stopped at the output limit",
  window: "its last request was over the declared window",
  declined: "the model declined its last request",
  failed: "its last request failed",
  "no answer": "its last request got no answer",
  "no request": "no request was made for it",
};

/**
 * How each prompt of a run ended, read from the last main request made for it.
 *
 * `steps` are the capture's prompts; when one has no `firstCall` number the list is empty,
 * because its requests cannot be told from the next prompt's. `facts(request)` returns the
 * request that holds the endpoint's answer: the request itself, or the other run's for a reply
 * from the ledger. `commands` are the capture's commands; each prompt gets the number that ran
 * after one of its requests.
 */
function promptEndings(steps, requests, facts, commands) {
  const starts = steps.map((step) => step.firstCall);
  if (!starts.every(Number.isInteger)) return [];
  return starts.map((first, index) => {
    const next = starts[index + 1] ?? Number.POSITIVE_INFINITY;
    // A request over the declared window is answered before it is told from a summary request,
    // so its row has no kind.
    const made = requests.filter(
      (request) =>
        (request.kind === "main" || request.answered === 400) &&
        request.call >= first &&
        request.call < next,
    );
    const main = made.filter((request) => request.kind === "main");
    const last = made.at(-1);
    const upstream = last && facts(last).upstream;
    const ended = !last
      ? "no request"
      : last.answered === 400
        ? "window"
        : last.answered !== 200
          ? "failed"
          : upstream?.limited
            ? "limit"
            : upstream?.stopReason === "max_tokens"
              ? "cut"
              : upstream?.stopReason === "refusal"
                ? "declined"
                : last.toolCalls.length > 0
                  ? "tool calls"
                  : last.textLength > 0
                    ? "text"
                    : "no answer";
    const ran = commands.filter(
      (command) => command.afterCall >= first && command.afterCall < next,
    ).length;
    return {
      prompt: index + 1,
      mainCalls: main.length,
      lastCall: last?.call ?? null,
      ended,
      commands: ran,
    };
  });
}

function runReport(capture) {
  return {
    runtime: capture.runtime,
    requests: capture.calls.map(row),
    repeats: repeatedCommands(capture.calls),
    blocked: capture.blocked ?? [],
    // Commands that ran in the container, containers a stopped process left, and what the run
    // did to the repository's files. Absent from a run without a sandbox.
    commands: capture.commands ?? [],
    left: capture.left ?? 0,
    repository: capture.repository ?? null,
    refused: (capture.hooks ?? []).filter((hook) => hook.outcome === "refused").length,
    stops: (capture.kills ?? []).length,
    errors: (capture.steps ?? []).map((step) => step.error ?? null).filter(Boolean),
  };
}

/**
 * The main calls of the run without the extension, counted as a run file counts its turns: a
 * request over the declared window belongs to the next main request, or is a call of its own
 * when none follows.
 */
function mainCallCount(requests) {
  const main = requests.filter((request) => request.kind === "main");
  const lastMain = main.at(-1)?.call ?? 0;
  const trailing = requests.some((request) => request.answered === 400 && request.call > lastMain);
  return main.length + (trailing ? 1 : 0);
}

/** True for a row whose request reached the endpoint and was answered with a message. */
const answeredUpstream = (request) => request.upstream?.status === 200;

/**
 * The report of a trial.
 *
 * `cwa` and `pi` are the capture files of the run with the extension and the run without it, or
 * null for a run that did not finish. `ledger` is the content of `replies.json`. `settings` holds
 * the endpoint's `url`, the `model` asked for and the request `limit`; the credential is not part
 * of a report. `sandbox` names the container tool and the image the commands ran in. `paired`
 * is false for an unpaired trial, in which the run without the extension asked the endpoint on
 * every main call.
 */
export function trialReport({
  scenario,
  settings,
  sandbox = null,
  paired = true,
  cwa,
  pi,
  ledger,
  finishedAt,
}) {
  const runs = { cwa: cwa && runReport(cwa), pi: pi && runReport(pi) };
  // A reply from the ledger was written for the other run's main call with the same number.
  const answeredByModel = new Map(
    (runs.cwa?.requests ?? [])
      .filter((request) => request.kind === "main" && request.from === "model")
      .map((request) => [request.mainCall, request]),
  );
  const facts = (request) =>
    request.from === "ledger" ? (answeredByModel.get(request.mainCall) ?? request) : request;
  for (const [side, capture] of [
    ["cwa", cwa],
    ["pi", pi],
  ]) {
    if (runs[side]) {
      runs[side].prompts = promptEndings(
        capture.steps ?? [],
        runs[side].requests,
        facts,
        runs[side].commands,
      );
    }
  }
  const every = [...(runs.cwa?.requests ?? []), ...(runs.pi?.requests ?? [])];
  const sent = every.filter(answeredUpstream);
  // Answers with an input token count. 0 is a missing count: no request is empty.
  const counted = sent.filter((request) => request.upstream.inputTokens > 0);
  const dropped = {};
  for (const request of sent) {
    for (const [type, count] of Object.entries(request.upstream.dropped ?? {})) {
      dropped[type] = (dropped[type] ?? 0) + count;
    }
  }
  const totals = {
    answered: sent.length,
    failed: every.filter((request) => request.answered === 500).length,
    overLimit: every.filter((request) => request.upstream?.limited).length,
    // Requests the recorder's server answered with 400, as a provider answers a prompt that is
    // too long.
    overWindow: every.filter((request) => request.answered === 400).length,
    inputTokens: counted.reduce((sum, request) => sum + request.upstream.inputTokens, 0),
    outputTokens: sent.reduce((sum, request) => sum + (request.upstream.outputTokens ?? 0), 0),
    // The recorder's own estimate for the requests the endpoint counted, to compare the two.
    estimate: counted.reduce((sum, request) => sum + request.estimate, 0),
    // Answers that gave no input token count; the two sums above leave their requests out.
    uncounted: sent.length - counted.length,
    dropped,
    cut: sent.filter((request) => request.upstream.stopReason === "max_tokens").length,
    declined: sent.filter((request) => request.upstream.stopReason === "refusal").length,
    blocked: (runs.cwa?.blocked.length ?? 0) + (runs.pi?.blocked.length ?? 0),
    commands: (runs.cwa?.commands.length ?? 0) + (runs.pi?.commands.length ?? 0),
  };
  const everyCommand = [...(runs.cwa?.commands ?? []), ...(runs.pi?.commands ?? [])];
  const overTime = everyCommand.filter((command) => command.ended === "timeout").length;
  const overOutput = everyCommand.filter((command) => command.ended === "output").length;
  const leftBehind = (runs.cwa?.left ?? 0) + (runs.pi?.left ?? 0);

  // The call where the run without the extension asked the model itself for a request that
  // carries injected text. The ledger's replies after it were written for the other run's requests.
  const refusedCalls = new Set(
    (ledger ?? []).flatMap((entry, index) => (entry.refused ? [index + 1] : [])),
  );
  const fork =
    (paired ? runs.pi : null)?.requests.find(
      (request) =>
        request.kind === "main" && request.from === "model" && !refusedCalls.has(request.mainCall),
    )?.mainCall ?? null;
  const afterFork =
    fork === null
      ? 0
      : runs.pi.requests.filter(
          (request) =>
            request.kind === "main" && request.from === "ledger" && request.mainCall > fork,
        ).length;

  const piMainCalls = runs.pi ? mainCallCount(runs.pi.requests) : null;
  const pairing = {
    withExtension: ledger?.length ?? null,
    alone: piMainCalls,
    equal: ledger !== null && piMainCalls !== null && ledger.length === piMainCalls,
  };

  // The profile the extension placed its parts by.
  const profile = cwa?.profile ?? null;

  const findings = [];
  if (profile && profile.version !== PROFILE.version) {
    findings.push(
      `The extension used version ${profile.version} of the profile ${profile.id}. Recordings use version ${PROFILE.version}.`,
    );
  }
  for (const [side, name] of [
    ["cwa", "The run with the extension"],
    ["pi", "The run without the extension"],
  ]) {
    if (!runs[side]) findings.push(`${name} did not finish.`);
    for (const error of runs[side]?.errors ?? [])
      findings.push(`${name} ended a prompt with: ${error}`);
  }
  findings.push(`The endpoint answered ${plural(totals.answered, "request")}.`);
  if (totals.failed > 0) {
    const statuses = every
      .filter((request) => request.answered === 500)
      .map((request) => request.error ?? "no reason kept");
    findings.push(
      `${plural(totals.failed, "request")} failed: ${[...new Set(statuses)].join(" | ")}`,
    );
  }
  if (totals.overLimit > 0) {
    findings.push(
      `${plural(totals.overLimit, "request")} came after the limit of ${settings.limit} for a run and ${totals.overLimit === 1 ? "was" : "were"} not sent.`,
    );
  }
  if (totals.overWindow > 0) {
    const one = totals.overWindow === 1;
    findings.push(
      `${plural(totals.overWindow, "request")} ${one ? "was" : "were"} over the declared window of ${one ? "its" : "their"} model: the recorder's server answered 400, and nothing was sent to the endpoint.`,
    );
  }
  const droppedTypes = Object.entries(dropped).map(([type, count]) => `${type} ×${count}`);
  if (droppedTypes.length > 0) {
    findings.push(`Blocks left out of the answers: ${droppedTypes.join(", ")}.`);
  } else if (totals.answered > 0) {
    findings.push("Every block of every answer was text or a tool call.");
  }
  if (totals.cut > 0) findings.push(`${plural(totals.cut, "answer")} stopped at the output limit.`);
  if (totals.declined > 0)
    findings.push(`The model declined ${plural(totals.declined, "request")}.`);
  if (runs.cwa) {
    const withTools = runs.cwa.requests.filter((request) => request.toolCalls.length > 0);
    const asked = withTools.reduce((sum, request) => sum + request.toolCalls.length, 0);
    findings.push(
      `With the extension the model asked for ${plural(asked, "tool call")} in ${plural(withTools.length, "answer")}.`,
    );
    if (runs.cwa.refused > 0) {
      findings.push(
        `The extension refused ${plural(runs.cwa.refused, "call")}; nothing was sent for it.`,
      );
    }
  }
  findings.push(
    totals.blocked > 0
      ? `The gate blocked ${plural(totals.blocked, "tool call")}.`
      : "The gate blocked no tool call.",
  );
  if (sandbox) {
    const ran = [
      `${plural(totals.commands, "command")} ran in the container`,
      ...(overTime > 0 ? [`${number(overTime)} reached the time limit`] : []),
      ...(overOutput > 0 ? [`${number(overOutput)} reached the output limit`] : []),
    ];
    findings.push(`${ran.join("; ")}.`);
    if (leftBehind > 0) {
      findings.push(
        `${plural(leftBehind, "container")} of a stopped process ${leftBehind === 1 ? "was" : "were"} removed.`,
      );
    }
    for (const [side, name] of [
      ["cwa", "The run with the extension"],
      ["pi", "The run without the extension"],
    ]) {
      const repository = runs[side]?.repository;
      if (!repository) continue;
      const { deleted, changed, added, complete } = repository;
      findings.push(
        deleted.length + changed.length + added.length === 0
          ? `${name} left the repository's files as they were.`
          : `${name} deleted ${plural(deleted.length, "file")}, changed ${number(changed.length)} and added ${number(added.length)} in the repository${complete ? "" : ", counted up to the limit of entries read"}.`,
      );
    }
  }
  for (const [side, name] of [
    ["cwa", "The run with the extension"],
    ["pi", "The run without the extension"],
  ]) {
    const prompts = runs[side]?.prompts ?? [];
    const open = prompts.filter((prompt) => prompt.ended !== "text");
    if (prompts.length > 0 && open.length === 0) {
      findings.push(
        `${name}: ${prompts.length === 1 ? "the prompt" : `each of the ${number(prompts.length)} prompts`} ended with a text answer.`,
      );
    }
    for (const prompt of open) {
      findings.push(
        `${name}: prompt ${prompt.prompt} of ${number(prompts.length)} did not end with a text answer; ${ENDINGS[prompt.ended]}.`,
      );
    }
    for (const repeat of runs[side]?.repeats ?? []) {
      // Printed as JSON: the command is a model's text and may hold control characters.
      findings.push(
        `${name}: the command ${JSON.stringify(repeat.command).slice(0, 120)} was asked for in ${number(repeat.answers)} answers in a row, requests ${repeat.firstCall} to ${repeat.lastCall}.`,
      );
    }
  }
  if (pairing.alone !== null && pairing.withExtension !== null) {
    findings.push(
      !paired
        ? `The runs were not paired: the run without the extension asked the endpoint itself. Main calls: ${number(pairing.withExtension)} with the extension, ${number(pairing.alone)} without.`
        : pairing.equal
          ? `Both runs made ${plural(pairing.alone, "main call")}.`
          : `The runs do not pair: ${plural(pairing.withExtension, "main call")} with the extension, ${number(pairing.alone)} without.`,
    );
  }
  if (afterFork > 0) {
    findings.push(
      `The run without the extension asked the model itself on main call ${fork}. Its ${plural(afterFork, "later reply", "later replies")} came from the ledger and answered the other run's requests.`,
    );
  }
  if (totals.answered > 0) {
    const where =
      totals.uncounted > 0
        ? ` in ${number(totals.answered - totals.uncounted)} of ${plural(totals.answered, "answer")}`
        : "";
    findings.push(
      `The endpoint counted ${number(totals.inputTokens)} input tokens${where} where the recorder estimates ${number(totals.estimate)}, and ${number(totals.outputTokens)} output tokens.`,
    );
    if (totals.uncounted > 0) {
      findings.push(
        `${plural(totals.uncounted, "answer")} gave no input token count; the estimate leaves ${totals.uncounted === 1 ? "its request" : "their requests"} out.`,
      );
    }
  }

  return {
    scenario: scenario.id,
    finishedAt,
    endpoint: new URL(settings.url).origin,
    model: settings.model,
    limit: settings.limit,
    maxTokens: settings.maxTokens ?? null,
    sandbox,
    paired,
    profile,
    runs,
    fork,
    pairing,
    totals,
    findings,
  };
}

/** The report as lines for a terminal: one per request, then the findings. */
export function trialLines(report) {
  const lines = [];
  for (const [side, name] of [
    ["cwa", "With the extension"],
    ["pi", "Without the extension"],
  ]) {
    const run = report.runs[side];
    if (!run) continue;
    lines.push(`${name}:`);
    for (const request of run.requests) {
      const upstream = request.upstream;
      const outcome =
        request.answered === 400
          ? "over the declared window"
          : request.answered === 500
            ? "failed"
            : upstream?.limited
              ? "not sent, over the limit"
              : upstream
                ? `${upstream.stopReason}, ${upstream.inputTokens > 0 ? number(upstream.inputTokens) : "no count"} in, ${number(upstream.outputTokens ?? 0)} out`
                : "from the ledger";
      const tools = request.toolCalls
        .map((call) => `${call.name} ${JSON.stringify(call.input)}`.slice(0, 80))
        .join("; ");
      lines.push(
        `  ${String(request.call).padStart(2)}  ${(request.kind ?? "-").padEnd(7)}  ${outcome}${tools ? `  →  ${tools}` : ""}`,
      );
    }
    for (const call of run.blocked) {
      lines.push(`  blocked: ${call.tool} ${JSON.stringify(call.input)}`.slice(0, 120));
    }
    for (const [what, paths] of Object.entries(run.repository ?? {})) {
      if (Array.isArray(paths) && paths.length > 0) {
        lines.push(`  ${what}: ${JSON.stringify(paths)}`.slice(0, 120));
      }
    }
  }
  lines.push("", ...report.findings.map((finding) => `- ${finding}`));
  return lines;
}
