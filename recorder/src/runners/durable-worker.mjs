// One Pi Durable process. The driver in run-durable.mjs starts it, may stop it with SIGKILL, and
// starts it again in `resume` mode on the same storage.
//
// Usage: node durable-worker.mjs <scenario module> <pi|cwa> <work folder> <server url> <first|resume>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { createModels, createProvider } from "@earendil-works/pi-ai/models";
import {
  createRegistry,
  defineExtension,
  GenerationTask,
  Harness,
  hook,
  section,
  ToolTask,
} from "@earendil-works/pi-durable";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { CodingTools } from "@earendil-works/pi-durable/tools";
import { createCwaExtension } from "../cwa/extension.mjs";
import { gateDecision } from "../gate.mjs";

const [scenarioPath, side, work, serverUrl, mode] = process.argv.slice(2);
const scenario = (await import(pathToFileURL(scenarioPath).href)).default;
const context = BACKGROUND_CONTEXT;
const PROVIDER = "scripted";
const cwd = join(work, "repo");

const provider = createProvider({
  id: PROVIDER,
  name: "Scripted",
  baseUrl: serverUrl,
  auth: {
    apiKey: {
      name: "Scripted",
      resolve: async () => ({ auth: { apiKey: "scripted" }, source: "recorder" }),
    },
  },
  models: Object.entries(scenario.models).map(([id, limits]) => ({
    id,
    name: limits.name,
    api: "anthropic-messages",
    provider: PROVIDER,
    baseUrl: serverUrl,
    input: ["text"],
    reasoning: false,
    contextWindow: limits.contextWindow,
    maxTokens: limits.maxTokens,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  })),
  api: anthropicMessagesApi(),
});
const models = createModels();
models.setProvider(provider);

// The prompt of the coding-agent example that ships with Pi Durable: a preamble and the working
// directory, next to the built-in coding tools.
const Coding = defineExtension({
  name: "coding",
  sections: [
    section("preamble", () => "You are a coding agent. Use the tools to inspect the project.", {
      tag: false,
    }),
    section("cwd", (input) => input.env?.cwd),
  ],
});

const registry = createRegistry();
registry.install(CodingTools);
registry.install(Coding);
// Both runs: a tool call the gate does not allow is blocked, and the driver is told (see gate.mjs).
registry.install(
  defineExtension({
    name: "gate",
    hooks: [
      hook(ToolTask, {
        async beforeTool(call) {
          const reason = gateDecision({ allow: scenario.allow, cwd }, call.name, call.arguments);
          if (reason === null) return undefined;
          const message = { type: "blocked", tool: call.name, input: call.arguments, reason };
          await new Promise((sent) => process.send(message, sent));
          return { block: reason };
        },
      }),
    ],
  }),
);

if (side === "cwa") {
  const cwa = createCwaExtension({
    stateDir: join(work, "cwa-state"),
    models: scenario.models,
    scope: { tenant: "context-lens", session: scenario.id },
  });
  let current = null;
  registry.install(
    defineExtension({
      name: "cwa",
      hooks: [
        hook(GenerationTask, {
          async beforeProviderRequest(request) {
            const result = await cwa.handle(request.payload);
            if (result.outcome === "refused") {
              // The driver keeps the count of main calls; tell it before the run stops.
              await new Promise((sent) => process.send({ type: "refused" }, sent));
              throw new Error(`The assembler refused this call: ${result.reason}.`);
            }
            current = result.call;
            return { payload: result.request };
          },
          afterResponse() {
            if (current !== null) cwa.answered(current);
            current = null;
          },
        }),
      ],
    }),
  );
}

const storage = await openNodeSqliteStorage(join(work, `${side}-state`, "session.sqlite"));
const harness = await Harness.open(
  storage,
  {
    models,
    registry,
    settings: { retry: { maxRetries: 3 } },
    env: ({ cwd: directory = cwd }) => new NodeExecutionEnv({ cwd: directory }),
  },
  context,
);

if (mode === "first") {
  const model = { provider: PROVIDER, modelId: Object.keys(scenario.models)[0] };
  const conversation = await harness.root(context, { agent: { model, cwd } });
  for (const step of scenario.steps) {
    await (await conversation.submit({ type: "input", content: step.prompt }, context)).wait(
      context,
    );
  }
} else {
  // Continue whatever the stopped process left unfinished.
  harness.resume();
  await harness.waitForIdle(context);
}
await harness.close(context);
process.exit(0);
