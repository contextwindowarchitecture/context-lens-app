// Freezes one model call's inputs into a CWA snapshot, and turns an assembled payload back into
// the provider request Pi sends.
import { itemsFromRequest } from "./items.mjs";
import {
  ALLOW_LIST_VERSION,
  MARGIN_PERCENT,
  PRODUCERS,
  PROFILE,
  RENDERER,
  ROUTE_POLICY,
  TOKENIZER,
} from "./registry.mjs";

/**
 * `limits` is the model's `{ contextWindow, maxTokens }`. The input budget is what is left of the
 * window after the output reservation. `profile` is the recordings' profile unless a trial names another.
 */
export function freezeSnapshot(
  body,
  { limits, scope, assemblyTime, firstSeen, profile = PROFILE },
) {
  const { batches, toolIds } = itemsFromRequest(body, firstSeen);
  return {
    assembly_time: assemblyTime,
    scope,
    budget: {
      input: Math.max(0, limits.contextWindow - limits.maxTokens),
      reserved_output: limits.maxTokens,
      margin_percent: MARGIN_PERCENT,
    },
    profile,
    route_policy: ROUTE_POLICY,
    tokenizer: TOKENIZER,
    renderer: RENDERER,
    batches,
    conflicts: [],
    capabilities: {
      policy_producer: PRODUCERS.tools.id,
      allow_list_version: ALLOW_LIST_VERSION,
      allowed_ids: toolIds,
    },
  };
}

/**
 * The Messages request for an assembled payload. The model is handed each entry's text and
 * nothing else: a system entry becomes a system text block, a tools entry is parsed back into the
 * tool definition it holds, and the one message is sent as it is.
 */
export function providerRequest(payloadText, { model, maxTokens }) {
  const payload = JSON.parse(payloadText);
  return {
    model,
    max_tokens: maxTokens,
    stream: true,
    system: payload.system.map((entry) => ({ type: "text", text: entry.text })),
    tools: payload.tools.map((entry) => JSON.parse(entry.text)),
    messages: payload.messages.map((message) => ({
      role: message.role,
      content: [{ type: "text", text: message.content }],
    })),
  };
}
