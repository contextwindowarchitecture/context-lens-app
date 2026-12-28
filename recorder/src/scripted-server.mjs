// A scripted model: an HTTP server on 127.0.0.1 that speaks the Anthropic Messages streaming
// format. It answers each request with the reply the scenario gives for it and keeps every
// request body exactly as it arrived. A runner may also give it replies a model that is not
// scripted wrote (see model-forwarder.mjs); the server streams them to Pi in the same way.
import { createServer } from "node:http";

const encoder = new TextEncoder();

/** The estimate the recorder uses wherever it counts tokens: UTF-8 bytes divided by 4, rounded up. */
export function estimateTokens(text) {
  return Math.ceil(encoder.encode(text).length / 4);
}

/** Every text the model would read in a Messages request: system, tool definitions and messages. */
export function requestTexts(body) {
  const texts = [];
  const push = (value) => {
    if (typeof value === "string") texts.push(value);
    else if (Array.isArray(value)) value.forEach(push);
    else if (value && typeof value === "object") {
      if (value.type === "tool_use") texts.push(JSON.stringify(value.input ?? {}));
      else if (value.type === "tool_result") push(value.content);
      else if (typeof value.text === "string") texts.push(value.text);
      else if (value.content !== undefined) push(value.content);
    }
  };
  push(body.system);
  for (const tool of body.tools ?? []) texts.push(JSON.stringify(tool));
  for (const message of body.messages ?? []) push(message.content);
  return texts;
}

/** Input tokens the server reports for a request: the estimate over every text in it. */
export function requestTokens(body) {
  return requestTexts(body).reduce((sum, text) => sum + estimateTokens(text), 0);
}

function sse(response, event, data) {
  response.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
}

/** Writes one assistant message as a Messages event stream. */
function streamReply(response, { model, reply, inputTokens, id }) {
  const blocks = [];
  if (reply.text) blocks.push({ type: "text", text: reply.text });
  for (const call of reply.toolCalls ?? []) blocks.push({ type: "tool_use", ...call });
  const outputTokens = blocks.reduce(
    (sum, block) => sum + estimateTokens(block.text ?? JSON.stringify(block.input)),
    0,
  );
  const usage = {
    input_tokens: inputTokens,
    output_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  };
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    "request-id": id,
  });
  sse(response, "message_start", {
    message: {
      id,
      type: "message",
      role: "assistant",
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage,
    },
  });
  blocks.forEach((block, index) => {
    if (block.type === "text") {
      sse(response, "content_block_start", { index, content_block: { type: "text", text: "" } });
      sse(response, "content_block_delta", {
        index,
        delta: { type: "text_delta", text: block.text },
      });
    } else {
      sse(response, "content_block_start", {
        index,
        content_block: { type: "tool_use", id: block.id, name: block.name, input: {} },
      });
      sse(response, "content_block_delta", {
        index,
        delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) },
      });
    }
    sse(response, "content_block_stop", { index });
  });
  sse(response, "message_delta", {
    delta: {
      stop_reason:
        reply.stopReason ?? ((reply.toolCalls ?? []).length > 0 ? "tool_use" : "end_turn"),
      stop_sequence: null,
    },
    usage: { output_tokens: outputTokens },
  });
  sse(response, "message_stop", {});
  response.end();
}

/**
 * Starts the server.
 *
 * `windows` maps a model id to its context window. A request whose estimate exceeds the window is
 * answered with status 400, as a provider answers a prompt that is too long.
 * `reply(body, call, request)` returns `{ text?, toolCalls?, stopReason? }`, or a promise of
 * one, for a request. `request` holds the `path` and, of the headers, the API version and the
 * beta list. No other header is passed on or kept.
 * `onRequest(call)` runs when a request has been read, before it is answered.
 */
export async function startScriptedServer({ windows, reply, onRequest }) {
  /** Every request, in arrival order. */
  const calls = [];
  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", async () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (request.method !== "POST" || !request.url?.startsWith("/v1/messages")) {
        response.writeHead(404).end();
        return;
      }
      const body = JSON.parse(raw);
      const inputTokens = requestTokens(body);
      const call = {
        index: calls.length + 1,
        receivedAt: new Date().toISOString(),
        raw,
        body,
        inputTokens,
        status: 200,
        reply: null,
      };
      calls.push(call);
      await onRequest?.(call);
      const window = windows[body.model];
      if (window !== undefined && inputTokens > window) {
        call.status = 400;
        response.writeHead(400, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            type: "error",
            error: {
              type: "invalid_request_error",
              message: `prompt is too long: ${inputTokens} tokens > ${window} maximum`,
            },
          }),
        );
        return;
      }
      try {
        const headers = {};
        for (const name of ["anthropic-version", "anthropic-beta"]) {
          if (typeof request.headers[name] === "string") headers[name] = request.headers[name];
        }
        call.reply = await reply(body, call, { headers, path: request.url });
        streamReply(response, {
          model: body.model,
          reply: call.reply,
          inputTokens,
          id: `msg_scripted_${String(call.index).padStart(4, "0")}`,
        });
      } catch (error) {
        call.status = 500;
        call.error = String(error?.message ?? error);
        response.writeHead(500, { "content-type": "application/json" });
        response.end(
          JSON.stringify({ type: "error", error: { type: "api_error", message: String(error) } }),
        );
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    calls,
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}
