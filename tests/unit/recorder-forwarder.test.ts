// The recorder's model forwarder: settings from the environment, a Messages response as a reply,
// and what is sent to the endpoint. The endpoint here is a server in this process.
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
// A computed specifier: the modules are plain JavaScript outside the type-checked folders.
const { createForwarder, forwarderFromEnv, replyFromMessage, VARIABLES } = await import(
  pathToFileURL(join(root, "recorder/src/model-forwarder.mjs")).href
);

const KEY = "key-0123456789abcdef";
const env = (extra: Record<string, string> = {}) => ({
  CONTEXT_LENS_MODEL_URL: "https://model.example",
  CONTEXT_LENS_MODEL: "model-x",
  CONTEXT_LENS_MODEL_KEY: KEY,
  ...extra,
});

describe("forwarder settings", () => {
  it("reads the endpoint, the model and a key, and removes its variables from the environment", () => {
    const source: Record<string, string> = env({ PATH: "/usr/bin" });
    expect(forwarderFromEnv(source)).toEqual({
      url: "https://model.example",
      model: "model-x",
      credential: { header: "x-api-key", value: KEY },
      maxTokens: undefined,
      limit: 24,
    });
    expect(source).toEqual({ PATH: "/usr/bin" });
  });

  it("sends a token as a bearer credential and removes it too", () => {
    const source: Record<string, string> = env({ CONTEXT_LENS_MODEL_TOKEN: "token-abcdefgh" });
    delete source.CONTEXT_LENS_MODEL_KEY;
    expect(forwarderFromEnv(source).credential).toEqual({
      header: "authorization",
      value: "Bearer token-abcdefgh",
    });
    expect(source.CONTEXT_LENS_MODEL_TOKEN).toBeUndefined();
  });

  it("keeps a path on the endpoint and drops a trailing slash", () => {
    expect(
      forwarderFromEnv(env({ CONTEXT_LENS_MODEL_URL: "https://model.example/api/" })).url,
    ).toBe("https://model.example/api");
  });

  it.each([
    ["https://model.example/v1", "https://model.example"],
    ["https://model.example/v1/", "https://model.example"],
    ["https://model.example/gateway/v1", "https://model.example/gateway"],
    ["https://model.example/v1beta", "https://model.example/v1beta"],
  ])("takes %s as the base address %s", (given, base) => {
    expect(forwarderFromEnv(env({ CONTEXT_LENS_MODEL_URL: given })).url).toBe(base);
  });

  it.each([
    "https://model.example/v1/chat/completions",
    "https://model.example/v1/messages",
    "https://model.example/v1/responses/",
    "https://model.example/v1/completions",
  ])("refuses %s, an address that names an operation", (given) => {
    expect(() => forwarderFromEnv(env({ CONTEXT_LENS_MODEL_URL: given }))).toThrow(
      /must be the endpoint's base address, without \/.+: the forwarder adds \/v1\/messages\./,
    );
  });

  it("reads the output limit and the request limit", () => {
    const settings = forwarderFromEnv(
      env({ CONTEXT_LENS_MODEL_MAX_TOKENS: "4096", CONTEXT_LENS_MODEL_LIMIT: "8" }),
    );
    expect(settings.maxTokens).toBe(4096);
    expect(settings.limit).toBe(8);
  });

  it.each([
    [{ CONTEXT_LENS_MODEL_URL: "" }, /Set CONTEXT_LENS_MODEL_URL/],
    [{ CONTEXT_LENS_MODEL_URL: "not an address" }, /is not an address/],
    [{ CONTEXT_LENS_MODEL_URL: "http://model.example" }, /must be https/],
    [{ CONTEXT_LENS_MODEL_URL: "ftp://127.0.0.1" }, /must be https/],
    [{ CONTEXT_LENS_MODEL_URL: "https://user:secret@model.example" }, /an address only/],
    [{ CONTEXT_LENS_MODEL_URL: "https://model.example?key=1" }, /an address only/],
    [{ CONTEXT_LENS_MODEL: "" }, /Set CONTEXT_LENS_MODEL to/],
    [{ CONTEXT_LENS_MODEL_KEY: "" }, /exactly one of/],
    [{ CONTEXT_LENS_MODEL_TOKEN: "token-abcdefgh" }, /exactly one of/],
    [{ CONTEXT_LENS_MODEL_MAX_TOKENS: "0" }, /whole number above 0/],
    [{ CONTEXT_LENS_MODEL_MAX_TOKENS: "1e3" }, /whole number above 0/],
    [{ CONTEXT_LENS_MODEL_LIMIT: "-1" }, /whole number above 0/],
  ])("refuses %j", (extra, message) => {
    const source = env(extra as Record<string, string>);
    expect(() => forwarderFromEnv(source)).toThrow(message);
    // A refused setting never echoes the credential.
    try {
      forwarderFromEnv(env(extra as Record<string, string>));
    } catch (error) {
      expect(String(error)).not.toContain(KEY);
    }
  });

  it.each(["http://127.0.0.1:4000", "http://localhost:4000", "http://[::1]:4000"])(
    "accepts %s, an address on this machine without TLS",
    (url) => {
      expect(forwarderFromEnv(env({ CONTEXT_LENS_MODEL_URL: url })).url).toBe(url);
    },
  );

  it("names every variable it reads", () => {
    expect(
      Object.values(VARIABLES).every((name) => String(name).startsWith("CONTEXT_LENS_MODEL")),
    ).toBe(true);
  });
});

describe("a Messages response as a reply", () => {
  it("keeps the text and the tool calls", () => {
    const message = {
      content: [
        { type: "text", text: "Running the tests." },
        { type: "tool_use", id: "toolu_1", name: "bash", input: { command: "ls" } },
      ],
      stop_reason: "tool_use",
    };
    expect(replyFromMessage(message)).toEqual({
      reply: {
        text: "Running the tests.",
        toolCalls: [{ id: "toolu_1", name: "bash", input: { command: "ls" } }],
      },
      dropped: {},
    });
  });

  it("drops and counts every other block", () => {
    const message = {
      content: [
        { type: "thinking", thinking: "", signature: "abc" },
        { type: "text", text: "One." },
        { type: "thinking", thinking: "", signature: "def" },
        { type: "server_tool_use", id: "s1", name: "web_search", input: {} },
        { type: "text", text: "Two." },
        { text: "no type" },
        null,
      ],
      stop_reason: "end_turn",
    };
    expect(replyFromMessage(message)).toEqual({
      reply: { text: "One.\n\nTwo." },
      dropped: { thinking: 2, server_tool_use: 1, unknown: 2 },
    });
  });

  it("marks an answer cut at the output limit and no other stop", () => {
    const cut = { content: [{ type: "text", text: "I will" }], stop_reason: "max_tokens" };
    expect(replyFromMessage(cut).reply).toEqual({ text: "I will", stopReason: "max_tokens" });
    for (const stop of ["end_turn", "tool_use", "refusal", "pause_turn", null]) {
      expect(replyFromMessage({ content: [], stop_reason: stop }).reply).toEqual({});
    }
  });

  it("gives a tool call without input an empty one, and reads a response without content", () => {
    const message = { content: [{ type: "tool_use", id: "t", name: "read" }] };
    expect(replyFromMessage(message).reply.toolCalls).toEqual([
      { id: "t", name: "read", input: {} },
    ]);
    expect(replyFromMessage({})).toEqual({ reply: {}, dropped: {} });
    expect(replyFromMessage(null)).toEqual({ reply: {}, dropped: {} });
  });
});

/** What the stand-in endpoint received, and what it answers next. */
const seen: { url: string; headers: IncomingHttpHeaders; body: Record<string, unknown> }[] = [];
let answer: { status: number; body: string; delayMs?: number } = { status: 200, body: "{}" };
const endpoint = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    seen.push({
      url: request.url ?? "",
      headers: request.headers,
      body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
    });
    const { status, body, delayMs = 0 } = answer;
    setTimeout(() => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(body);
    }, delayMs);
  });
});
await new Promise<void>((done) => endpoint.listen(0, "127.0.0.1", done));
const address = `http://127.0.0.1:${(endpoint.address() as AddressInfo).port}`;
afterAll(() => {
  endpoint.closeAllConnections();
  endpoint.close();
});

const MESSAGE = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "model-x-2026",
  content: [
    { type: "thinking", thinking: "", signature: "sig" },
    { type: "text", text: "Reading the file." },
    { type: "tool_use", id: "toolu_9", name: "read", input: { path: "README.md" } },
  ],
  stop_reason: "tool_use",
  usage: { input_tokens: 812, output_tokens: 41 },
};
const PI_BODY = {
  model: "scripted-model",
  max_tokens: 1024,
  stream: true,
  system: [{ type: "text", text: "You are a coding agent." }],
  tools: [{ name: "read", description: "Read a file.", input_schema: { type: "object" } }],
  messages: [{ role: "user", content: "Set up this repo." }],
};
const forwarder = (extra: Record<string, string> = {}, options = {}) =>
  createForwarder(forwarderFromEnv(env({ CONTEXT_LENS_MODEL_URL: address, ...extra })), options);

describe("asking the endpoint", () => {
  beforeEach(() => {
    seen.length = 0;
    answer = { status: 200, body: JSON.stringify(MESSAGE) };
  });

  it("sends Pi's request with the endpoint's model id and streaming off", async () => {
    const result = await forwarder().ask(PI_BODY, {
      headers: {
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "one,two",
        "x-api-key": "scripted",
      },
      path: "/v1/messages?beta=true",
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("/v1/messages?beta=true");
    expect(seen[0]?.body).toEqual({ ...PI_BODY, model: "model-x", stream: false });
    expect(seen[0]?.headers["x-api-key"]).toBe(KEY);
    expect(seen[0]?.headers["anthropic-version"]).toBe("2023-06-01");
    expect(seen[0]?.headers["anthropic-beta"]).toBe("one,two");
    expect(seen[0]?.headers.authorization).toBeUndefined();
    expect(result).toEqual({
      reply: {
        text: "Reading the file.",
        toolCalls: [{ id: "toolu_0001", name: "read", input: { path: "README.md" } }],
      },
      upstream: {
        status: 200,
        model: "model-x-2026",
        stopReason: "tool_use",
        inputTokens: 812,
        outputTokens: 41,
        dropped: { thinking: 1 },
      },
    });
    // Pi's request is not changed in place: the capture keeps what Pi sent.
    expect(PI_BODY.model).toBe("scripted-model");
    expect(PI_BODY.stream).toBe(true);
  });

  it("counts the input an endpoint reports as written to or read from a cache", async () => {
    const usage = (counts: object) => {
      answer = { status: 200, body: JSON.stringify({ ...MESSAGE, usage: counts }) };
      return forwarder()
        .ask(PI_BODY, { headers: {}, path: "/v1/messages" })
        .then(
          (result: { upstream: { inputTokens: number | null } }) => result.upstream.inputTokens,
        );
    };
    expect(
      await usage({
        input_tokens: 0,
        cache_creation_input_tokens: 300,
        cache_read_input_tokens: 1500,
        output_tokens: 41,
      }),
    ).toBe(1800);
    expect(
      await usage({ input_tokens: 12, cache_read_input_tokens: 1500, output_tokens: 41 }),
    ).toBe(1512);
    // No request is empty: 0 and a missing count are both no count.
    expect(await usage({ input_tokens: 0, output_tokens: 41 })).toBeNull();
    expect(await usage({ output_tokens: 41 })).toBeNull();
  });

  it("numbers tool calls across a run, whatever ids the endpoint gives", async () => {
    const two = (first: string, second: string) =>
      JSON.stringify({
        ...MESSAGE,
        content: [
          { type: "tool_use", id: first, name: "bash", input: { command: "ls" } },
          { type: "tool_use", id: second, name: "read", input: { path: "README.md" } },
        ],
      });
    const run = forwarder({}, { idPrefix: "toolu_cwa_" });
    answer = { status: 200, body: two("call_f3", "call_0a") };
    const first = await run.ask(PI_BODY);
    answer = { status: 200, body: two("call_9c", "call_f3") };
    const second = await run.ask(PI_BODY);
    const ids = [...first.reply.toolCalls, ...second.reply.toolCalls].map(
      (call: { id: string }) => call.id,
    );
    expect(ids).toEqual(["toolu_cwa_0001", "toolu_cwa_0002", "toolu_cwa_0003", "toolu_cwa_0004"]);
    expect([...ids].sort()).toEqual(ids);
  });

  it("names an API version when Pi's request has none, and sends no beta list", async () => {
    await forwarder().ask(PI_BODY);
    expect(seen[0]?.url).toBe("/v1/messages");
    expect(seen[0]?.headers["anthropic-version"]).toBe("2026-10-21");
    expect(seen[0]?.headers["anthropic-beta"]).toBeUndefined();
  });

  it("sends a token as a bearer credential and no key", async () => {
    const source = env({
      CONTEXT_LENS_MODEL_URL: address,
      CONTEXT_LENS_MODEL_TOKEN: "token-abcdefgh",
    });
    delete (source as Record<string, string>).CONTEXT_LENS_MODEL_KEY;
    await createForwarder(forwarderFromEnv(source)).ask(PI_BODY);
    expect(seen[0]?.headers.authorization).toBe("Bearer token-abcdefgh");
    expect(seen[0]?.headers["x-api-key"]).toBeUndefined();
  });

  it("replaces the output limit when one is set", async () => {
    await forwarder({ CONTEXT_LENS_MODEL_MAX_TOKENS: "4096" }).ask(PI_BODY);
    expect(seen[0]?.body.max_tokens).toBe(4096);
  });

  it("stops asking at the request limit and says so in the reply", async () => {
    const limited = forwarder({ CONTEXT_LENS_MODEL_LIMIT: "2" });
    await limited.ask(PI_BODY);
    await limited.ask(PI_BODY);
    const third = await limited.ask(PI_BODY);
    expect(seen).toHaveLength(2);
    expect(limited.asked()).toBe(2);
    expect(third).toEqual({
      reply: { text: "Stopped: this run may send 2 requests to the model." },
      upstream: { limited: true },
    });
  });

  it("reports the endpoint's error with its status and without the credential", async () => {
    answer = {
      status: 401,
      body: JSON.stringify({
        type: "error",
        error: { type: "authentication_error", message: `invalid x-api-key ${KEY}` },
      }),
    };
    const failure = await forwarder()
      .ask(PI_BODY)
      .then(
        () => null,
        (error: Error & { upstream: unknown }) => error,
      );
    expect(failure?.message).toBe(
      "The model's endpoint answered 401 for POST /v1/messages: authentication_error: invalid x-api-key <credential>",
    );
    expect(failure?.upstream).toEqual({ status: 401 });
  });

  it("reports an answer that is not a message", async () => {
    answer = { status: 200, body: "<html>gateway</html>" };
    await expect(forwarder().ask(PI_BODY)).rejects.toThrow(
      "The model's endpoint answered 200 for POST /v1/messages: <html>gateway</html>",
    );
    answer = {
      status: 529,
      body: JSON.stringify({
        type: "error",
        error: { type: "overloaded_error", message: "Overloaded" },
      }),
    };
    await expect(forwarder().ask(PI_BODY)).rejects.toThrow(
      "answered 529 for POST /v1/messages: overloaded_error: Overloaded",
    );
  });

  it("names the path it asked for, without the query", async () => {
    answer = {
      status: 404,
      body: JSON.stringify({
        type: "error",
        error: { type: "not_found_error", message: "Not Found" },
      }),
    };
    const prefixed = forwarder({ CONTEXT_LENS_MODEL_URL: `${address}/gateway` });
    await expect(prefixed.ask(PI_BODY, { path: "/v1/messages?beta=true" })).rejects.toThrow(
      "The model's endpoint answered 404 for POST /gateway/v1/messages: not_found_error: Not Found",
    );
    expect(seen[0]?.url).toBe("/gateway/v1/messages?beta=true");
  });

  it("gives up on an endpoint that does not answer in time", async () => {
    answer = { status: 200, body: JSON.stringify(MESSAGE), delayMs: 400 };
    await expect(forwarder({}, { timeoutMs: 50 }).ask(PI_BODY)).rejects.toThrow(
      "The model's endpoint did not answer in time.",
    );
  });

  it("reports an endpoint that cannot be reached", async () => {
    const nowhere = createForwarder(
      forwarderFromEnv(env({ CONTEXT_LENS_MODEL_URL: "http://127.0.0.1:1" })),
    );
    await expect(nowhere.ask(PI_BODY)).rejects.toThrow("The model's endpoint was not reached.");
  });
});
