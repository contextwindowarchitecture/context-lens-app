// Asks a model that is not scripted for a reply.
//
// The forwarder takes a request Pi made in the Anthropic Messages format, sends it to an endpoint
// that speaks that format, and returns the answer in the form the recorder's server streams back
// to Pi: one text and the tool calls. Three things change on the way out: the model id (the
// scenario's id becomes the endpoint's), `stream` (off: the whole answer is read at once) and,
// when set, `max_tokens`. A block of the answer that is neither text nor a tool call, such as a
// model's reasoning, is dropped and counted, so nothing Pi sends later holds one. Each tool call
// gets a numbered id in place of the endpoint's: the extension names a tool result after its
// call's id and the assembler orders results by that name, so the ids must sort in the order the
// calls were made.
//
// The settings are read once from the environment and removed from it, so that neither a Pi
// process started later nor a command a tool runs inherits the credential. It goes to the endpoint
// only and is never written to a capture, a log or an error message.

/** The environment variables the forwarder reads. */
export const VARIABLES = {
  url: "CONTEXT_LENS_MODEL_URL",
  model: "CONTEXT_LENS_MODEL",
  key: "CONTEXT_LENS_MODEL_KEY",
  token: "CONTEXT_LENS_MODEL_TOKEN",
  maxTokens: "CONTEXT_LENS_MODEL_MAX_TOKENS",
  limit: "CONTEXT_LENS_MODEL_LIMIT",
};

/** Requests one run may send when no limit is set. */
const DEFAULT_LIMIT = 24;
/** The API version sent when Pi's request names none. */
const DEFAULT_VERSION = "2026-10-21";
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

function positiveInteger(name, value) {
  if (value === undefined || value === "") return undefined;
  if (!/^[1-9][0-9]*$/.test(value)) throw new Error(`${name} must be a whole number above 0.`);
  return Number(value);
}

/**
 * Reads the forwarder's settings from the environment and removes its variables from it.
 *
 * The endpoint must be https, or http on this machine, and is given as a base address: a
 * trailing `/v1` is dropped, because Pi's path starts with it. Exactly one credential is given: a key,
 * sent as `x-api-key`, or a token, sent as `Authorization: Bearer`.
 */
export function forwarderFromEnv(env = process.env) {
  const text = env[VARIABLES.url];
  if (!text) throw new Error(`Set ${VARIABLES.url} to the endpoint's base address.`);
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`${VARIABLES.url} is not an address.`);
  }
  const local = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error(`${VARIABLES.url} must be https, or http on this machine.`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`${VARIABLES.url} must hold an address only: no account, query or fragment.`);
  }
  // The forwarder adds Pi's own path, /v1/messages. A base address given with /v1 is accepted;
  // an address that already names an operation would be asked for a path that does not exist.
  const base = url.pathname.replace(/\/+$/, "");
  const operation = base.match(/\/(?:chat\/completions|completions|responses|messages)$/);
  if (operation) {
    throw new Error(
      `${VARIABLES.url} must be the endpoint's base address, without ${operation[0]}: the forwarder adds /v1/messages.`,
    );
  }
  const model = env[VARIABLES.model];
  if (!model) throw new Error(`Set ${VARIABLES.model} to the endpoint's model id.`);
  const key = env[VARIABLES.key];
  const token = env[VARIABLES.token];
  if (Boolean(key) === Boolean(token)) {
    throw new Error(`Set exactly one of ${VARIABLES.key} and ${VARIABLES.token}.`);
  }
  const maxTokens = positiveInteger(VARIABLES.maxTokens, env[VARIABLES.maxTokens]);
  const limit = positiveInteger(VARIABLES.limit, env[VARIABLES.limit]) ?? DEFAULT_LIMIT;
  for (const name of Object.values(VARIABLES)) delete env[name];
  return {
    url: `${url.origin}${base.replace(/\/v1$/, "")}`,
    model,
    credential: key
      ? { header: "x-api-key", value: key }
      : { header: "authorization", value: `Bearer ${token}` },
    maxTokens,
    limit,
  };
}

/**
 * A Messages response as a reply: `{ text?, toolCalls?, stopReason? }`, and how many blocks of
 * each other type were left out. `stopReason` is set only for an answer cut at the output limit;
 * otherwise the server derives it from the tool calls, as it does for a scripted reply.
 */
/**
 * The input tokens an answer counts: those at the full rate, those written to a cache and those
 * read from one. An endpoint that caches reports the three apart. Null when the answer counts
 * none: a request is never empty, so 0 is a missing count.
 */
export function inputTokens(usage) {
  const total = [
    usage?.input_tokens,
    usage?.cache_creation_input_tokens,
    usage?.cache_read_input_tokens,
  ]
    .filter((count) => Number.isFinite(count) && count > 0)
    .reduce((sum, count) => sum + count, 0);
  return total > 0 ? total : null;
}

export function replyFromMessage(message) {
  const texts = [];
  const toolCalls = [];
  const dropped = {};
  for (const block of Array.isArray(message?.content) ? message.content : []) {
    if (block?.type === "text" && typeof block.text === "string") texts.push(block.text);
    else if (block?.type === "tool_use" && typeof block.name === "string") {
      toolCalls.push({ id: block.id, name: block.name, input: block.input ?? {} });
    } else {
      const type = typeof block?.type === "string" ? block.type : "unknown";
      dropped[type] = (dropped[type] ?? 0) + 1;
    }
  }
  const reply = {};
  if (texts.length > 0) reply.text = texts.join("\n\n");
  if (toolCalls.length > 0) reply.toolCalls = toolCalls;
  if (message?.stop_reason === "max_tokens") reply.stopReason = "max_tokens";
  return { reply, dropped };
}

/**
 * Starts a forwarder for one run. `settings` come from `forwarderFromEnv`.
 *
 * `ask(body, request)` resolves with `{ reply, upstream }`. `request` holds the `headers` and the
 * `path` of Pi's request; of the headers only the API version and the beta list are passed on.
 * Tool calls are numbered across the run: `<idPrefix>0001`, `<idPrefix>0002` and so on.
 * `upstream` says what the endpoint answered: status, model, stop reason, token counts and dropped
 * blocks. A failed request rejects with an error whose `upstream` holds the status.
 */
export function createForwarder(
  settings,
  { fetch = globalThis.fetch, timeoutMs = 120_000, idPrefix = "toolu_" } = {},
) {
  const { url, model, credential, maxTokens, limit } = settings;
  const hide = (text) => text.split(credential.value).join("<credential>");
  let asked = 0;
  // Tool calls answered so far; the next one's id is the prefix and this number plus 1.
  let numbered = 0;

  return {
    async ask(body, { headers = {}, path = "/v1/messages" } = {}) {
      if (asked >= limit) {
        return {
          reply: { text: `Stopped: this run may send ${limit} requests to the model.` },
          upstream: { limited: true },
        };
      }
      asked += 1;
      const sent = { ...body, model, stream: false };
      if (maxTokens !== undefined) sent.max_tokens = maxTokens;
      const outgoing = {
        "content-type": "application/json",
        accept: "application/json",
        "anthropic-version": headers["anthropic-version"] ?? DEFAULT_VERSION,
        [credential.header]: credential.value,
      };
      if (headers["anthropic-beta"]) outgoing["anthropic-beta"] = headers["anthropic-beta"];

      const target = new URL(`${url}${path}`);
      let response;
      let text;
      try {
        response = await fetch(target, {
          method: "POST",
          headers: outgoing,
          body: JSON.stringify(sent),
          signal: AbortSignal.timeout(timeoutMs),
          redirect: "error",
        });
        text = await response.text();
      } catch (error) {
        const reason =
          error?.name === "TimeoutError" ? "did not answer in time" : "was not reached";
        throw Object.assign(new Error(`The model's endpoint ${reason}.`), {
          upstream: { status: null },
        });
      }
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        // Not JSON: reported below with the status.
      }
      if (response.status !== 200 || !Array.isArray(parsed?.content)) {
        const detail = parsed?.error
          ? `${parsed.error.type}: ${parsed.error.message}`
          : text.slice(0, 200);
        throw Object.assign(
          new Error(
            hide(
              `The model's endpoint answered ${response.status} for POST ${target.pathname}: ${detail}`.slice(
                0,
                400,
              ),
            ),
          ),
          { upstream: { status: response.status } },
        );
      }
      const { reply, dropped } = replyFromMessage(parsed);
      for (const call of reply.toolCalls ?? []) {
        numbered += 1;
        call.id = `${idPrefix}${String(numbered).padStart(4, "0")}`;
      }
      return {
        reply,
        upstream: {
          status: 200,
          model: parsed.model,
          stopReason: parsed.stop_reason ?? null,
          inputTokens: inputTokens(parsed.usage),
          outputTokens: parsed.usage?.output_tokens ?? null,
          dropped,
        },
      };
    },

    /** Requests sent so far. */
    asked: () => asked,
  };
}
