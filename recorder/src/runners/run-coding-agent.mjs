// Runs one scenario on the Pi coding agent against the scripted model and writes what happened
// to `<work>/<side>.capture.json`. Runs as its own process, from the folder Pi is installed in.
//
// Usage: node run-coding-agent.mjs <scenario module> <pi|cwa> <work folder> [--model [options]]
//
// With `--model` the replies come from the endpoint the environment names, not from the scenario,
// and the command of a `bash` call runs in a container (see sandbox.mjs). The options after it
// are `--unpaired` and `--profile-version <n>` (see `runOptions` in shared.mjs).
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  createAgentSession,
  createBashToolDefinition,
  createReadToolDefinition,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { createCwaExtension } from "../cwa/extension.mjs";
import { gateDecision } from "../gate.mjs";
import { bashOperations, createSandbox } from "../sandbox.mjs";
import { startScriptedServer } from "../scripted-server.mjs";
import {
  installedPackage,
  isSummaryRequest,
  replySources,
  repositoryChanges,
  runOptions,
  writeRepo,
} from "./shared.mjs";

const [scenarioPath, side, work, replyMode, ...options] = process.argv.slice(2);
const { paired, profile } = runOptions(replyMode, options);
const scenario = (await import(pathToFileURL(scenarioPath).href)).default;
const PROVIDER = "scripted";

const cwd = join(work, "repo");
const agentDir = join(work, "agent");
for (const folder of [cwd, agentDir, join(work, `${side}-state`)]) {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
}
writeRepo(cwd, scenario.repo);
// A model that is not scripted writes its own commands; they run in a container.
const sandbox =
  replyMode === "--model" ? createSandbox({ repo: cwd, run: `${scenario.id}-${side}` }) : null;
// The repository was just written again; a command must not start on the folder as it was.
if (sandbox) await sandbox.settle();
const gate = { allow: scenario.allow, cwd, contained: sandbox !== null };

// The scripted model. The run with the extension takes the scenario's replies in order and
// stores them; the run without it is given the stored ones (see ledger.mjs). A request Pi makes
// to summarize older messages takes the scenario's `compactionSummary`.
const { replies, summary } = replySources({
  scenario,
  side,
  work,
  mode: replyMode,
  paired,
});
const server = await startScriptedServer({
  windows: Object.fromEntries(
    Object.entries(scenario.models).map(([id, limits]) => [id, limits.contextWindow]),
  ),
  async reply(body, call, request) {
    if (isSummaryRequest(body)) {
      call.kind = "summary";
      return summary(body, call, request);
    }
    call.kind = "main";
    const answer = await replies.next(body, { call, request });
    call.step = answer.index;
    if (answer.kill) throw new Error("This runner cannot stop the Pi process; use Pi Durable.");
    call.from = answer.from;
    return answer.reply;
  },
});

writeFileSync(
  join(agentDir, "models.json"),
  JSON.stringify({
    providers: {
      [PROVIDER]: {
        baseUrl: server.url,
        api: "anthropic-messages",
        apiKey: "scripted",
        models: Object.entries(scenario.models).map(([id, limits]) => ({
          id,
          name: limits.name,
          reasoning: false,
          input: ["text"],
          contextWindow: limits.contextWindow,
          maxTokens: limits.maxTokens,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        })),
      },
    },
  }),
);

// With the extension the assembler fits each call, so Pi's own compaction is off on that run.
const settings = side === "cwa" ? { compaction: { enabled: false } } : scenario.settings;
const settingsManager = SettingsManager.inMemory({ ...settings, retry: { enabled: false } });
const modelRuntime = await ModelRuntime.create({
  modelsPath: join(agentDir, "models.json"),
  authPath: join(agentDir, "auth.json"),
});

const events = [];
const hooks = [];
// Tool calls the gate did not let run (see gate.mjs).
const blocked = [];
// Commands that ran in the container.
const commands = [];
const cwa =
  side === "cwa"
    ? createCwaExtension({
        stateDir: join(work, "cwa-state"),
        models: scenario.models,
        scope: { tenant: "context-lens", session: scenario.id },
        profile,
      })
    : null;

/** Both runs: gates tool calls and records compaction. With CWA: also replaces each provider request. */
function extension(api) {
  if (sandbox) {
    // Pi's own tools, with the command sent to the container. A read checks its path again when
    // its turn comes: no command runs between that check and the read.
    const onRun = (run) => commands.push({ ...run, afterCall: server.calls.length });
    api.registerTool(
      createBashToolDefinition(cwd, { operations: bashOperations(sandbox, { onRun }) }),
    );
    const read = createReadToolDefinition(cwd);
    api.registerTool({
      ...read,
      execute: (id, params, ...rest) =>
        sandbox.lock(() => {
          const reason = gateDecision(gate, "read", params);
          if (reason !== null) throw new Error(reason);
          return read.execute(id, params, ...rest);
        }),
    });
  }
  api.on("tool_call", (event) => {
    const reason = gateDecision(gate, event.toolName, event.input);
    if (reason === null) return undefined;
    blocked.push({
      tool: event.toolName,
      input: event.input,
      reason,
      afterCall: server.calls.length,
    });
    return { block: true, reason };
  });
  let pending = null;
  api.on("session_before_compact", (event) => {
    pending = {
      reason: event.reason,
      summarizedMessages:
        event.preparation.messagesToSummarize.length + event.preparation.turnPrefixMessages.length,
    };
  });
  api.on("session_compact", () => {
    events.push({ kind: "compaction", afterCall: server.calls.length, ...pending });
  });
  if (!cwa) return;
  let current = null;
  api.on("before_provider_request", async (event, ctx) => {
    const result = await cwa.handle(event.payload);
    hooks.push({ call: result.call, outcome: result.outcome, reason: result.reason ?? null });
    if (result.outcome === "refused") {
      // Nothing is sent. Stopping the run is how the refusal reaches the user.
      replies.refused();
      ctx.abort();
      return undefined;
    }
    current = result.call;
    return result.request;
  });
  api.on("after_provider_response", () => {
    if (current !== null) cwa.answered(current);
    current = null;
  });
}

const resourceLoader = new DefaultResourceLoader({
  cwd,
  agentDir,
  settingsManager,
  noExtensions: true,
  noSkills: true,
  noPromptTemplates: true,
  noThemes: true,
  extensionFactories: [extension],
});
await resourceLoader.reload();

const firstModel = scenario.steps[0].model ?? Object.keys(scenario.models)[0];
const { session } = await createAgentSession({
  cwd,
  agentDir,
  modelRuntime,
  model: modelRuntime.getModel(PROVIDER, firstModel),
  settingsManager,
  resourceLoader,
  sessionManager: SessionManager.inMemory(cwd),
});
await session.bindExtensions({});

const steps = [];
for (const step of scenario.steps) {
  if (step.model) await session.setModel(modelRuntime.getModel(PROVIDER, step.model));
  const record = {
    prompt: step.prompt,
    model: step.model ?? firstModel,
    firstCall: server.calls.length + 1,
    error: null,
  };
  try {
    await session.prompt(step.prompt);
  } catch (error) {
    record.error = String(error?.message ?? error);
  }
  steps.push(record);
}

writeFileSync(
  join(work, `${side}.capture.json`),
  JSON.stringify({
    side,
    ...(cwa ? { profile: { id: profile.id, version: profile.version } } : {}),
    runtime: installedPackage("@earendil-works/pi-coding-agent"),
    settings,
    calls: server.calls,
    events,
    hooks,
    blocked,
    steps,
    ...(sandbox
      ? {
          commands,
          left: await sandbox.removeAll(),
          repository: repositoryChanges(cwd, scenario.repo),
        }
      : {}),
  }),
);
if (cwa) cpSync(join(work, "cwa-state"), join(work, "cwa-snapshots"), { recursive: true });
await server.close();
process.exit(0);
