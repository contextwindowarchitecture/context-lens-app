// Producers: turn one Anthropic Messages request, as Pi built it, into CWA context items.
// Nothing here calls a model or reads a clock. `firstSeen(key)` supplies each item's freshness.
import { createHash } from "node:crypto";
import { PRODUCERS } from "./registry.mjs";

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const pad = (n, width) => String(n).padStart(width, "0");

/**
 * Splits Pi's system prompt into its top-level sections. A section is `<name>` on its own line
 * through the matching `</name>` line. Text outside any section is a section of its own.
 */
export function splitSystemPrompt(text) {
  const parts = [];
  const section = /^<([a-z_]+)>\n[\s\S]*?\n<\/\1>$/gm;
  let from = 0;
  const outside = (chunk) => {
    const trimmed = chunk.trim();
    if (trimmed) parts.push({ name: "preamble", text: trimmed });
  };
  for (const match of text.matchAll(section)) {
    outside(text.slice(from, match.index));
    parts.push({ name: match[1], text: match[0] });
    from = match.index + match[0].length;
  }
  outside(text.slice(from));
  return parts;
}

/** The text of a content value: a string, or the text blocks of an array, joined. */
function textOf(content) {
  if (typeof content === "string") return content;
  return (content ?? [])
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n");
}

/** A tool definition as the model reads it, without the provider's request options. */
export function toolDefinition(tool) {
  return JSON.stringify({
    name: tool.name,
    description: tool.description,
    input_schema: tool.input_schema,
  });
}

/** `bash:ls -la`, `read:README.md`: the tool and the first string among its arguments. */
function toolSource(call) {
  const first = Object.values(call.input ?? {}).find((value) => typeof value === "string") ?? "";
  const summary = first.replace(/\s+/g, " ").trim().slice(0, 80);
  return summary ? `${call.name}:${summary}` : call.name;
}

const FAILURE_LINE = /^(FAIL|ERROR|FAILED|AssertionError|[A-Za-z.]*Error:|Ran \d+ tests?|OK\b)/;
/** A tool result at or under this many estimated tokens gets no variant. */
const VARIANT_MIN_TOKENS = 256;

/**
 * The shorter form of a test log, computed before assembly: its failure, error and summary lines.
 * Returns null when the log is short or the lines found are not at most half its size.
 */
export function failuresVariant(id, body) {
  if (Buffer.byteLength(body) / 4 <= VARIANT_MIN_TOKENS) return null;
  const lines = body.split("\n").filter((line) => FAILURE_LINE.test(line));
  const short = lines.join("\n");
  if (!short.trim() || Buffer.byteLength(short) * 2 > Buffer.byteLength(body)) return null;
  return { id: `${id}#failures`, body: short, method: "failure-lines-only", lineage: "extracted" };
}

/**
 * Maps a request to producer batches.
 *
 * - Each section of the system prompt: `governance.instructions`.
 * - Each tool definition: `governance.capabilities`.
 * - The last user message with text: `interaction.query`. Earlier user and assistant messages:
 *   `interaction.history`. An assistant message is model output, so it carries `untrusted`.
 * - Each tool result: `evidence.tool_results`.
 */
export function itemsFromRequest(body, firstSeen) {
  const systemText = textOf(body.system);
  const instructions = splitSystemPrompt(systemText).map((part, index) => {
    const id = `policy:${pad(index + 1, 2)}-${part.name}`;
    const version = `sha256:${sha256(part.text)}`;
    return {
      id,
      slot: "governance.instructions",
      source: "pi:system-prompt",
      source_version: version,
      authority: "governing",
      trust: "verified",
      freshness: firstSeen(`${id}@${version}`),
      body: part.text,
      injection_risk: "none",
    };
  });

  const tools = (body.tools ?? []).map((tool) => {
    const id = `tool:${tool.name}`;
    const definition = toolDefinition(tool);
    const version = `sha256:${sha256(definition)}`;
    return {
      id,
      slot: "governance.capabilities",
      source: "pi:tools",
      source_version: version,
      authority: "governing",
      trust: "verified",
      freshness: firstSeen(`${id}@${version}`),
      body: definition,
      injection_risk: "none",
    };
  });

  const messages = body.messages ?? [];
  let queryIndex = -1;
  messages.forEach((message, index) => {
    if (message.role === "user" && textOf(message.content).trim()) queryIndex = index;
  });

  const transcript = [];
  const results = [];
  const calls = new Map();
  let turn = 0;
  messages.forEach((message, index) => {
    const blocks = typeof message.content === "string" ? [] : message.content;
    if (message.role === "assistant") {
      const lines = [];
      const text = textOf(message.content).trim();
      if (text) lines.push(text);
      for (const block of blocks) {
        if (block.type !== "tool_use") continue;
        calls.set(block.id, block);
        lines.push(`Calling ${block.name}(${JSON.stringify(block.input ?? {})}).`);
      }
      if (lines.length === 0) return;
      turn += 1;
      const id = `turn:${pad(turn, 3)}`;
      transcript.push({
        id,
        slot: "interaction.history",
        source: id,
        source_version: "1",
        authority: "untrusted",
        trust: "unverified",
        freshness: firstSeen(id),
        body: lines.join("\n"),
        lineage: "generated",
        injection_risk: "untrusted_content",
      });
      return;
    }
    for (const block of blocks) {
      if (block.type !== "tool_result") continue;
      const id = `obs:${block.tool_use_id}`;
      const text = textOf(block.content);
      if (!text.trim()) throw new Error(`Tool result ${block.tool_use_id} has no text.`);
      const call = calls.get(block.tool_use_id);
      const variant = failuresVariant(id, text);
      results.push({
        id,
        slot: "evidence.tool_results",
        source: call ? toolSource(call) : "tool",
        source_version: `sha256:${sha256(text)}`,
        authority: "observation",
        trust: "unverified",
        freshness: firstSeen(id),
        body: text,
        lineage: "verbatim",
        injection_risk: "untrusted_content",
        ...(variant ? { variants: [variant] } : {}),
      });
    }
    const text = textOf(message.content);
    if (!text.trim()) return;
    turn += 1;
    const id = `turn:${pad(turn, 3)}`;
    transcript.push({
      id,
      slot: index === queryIndex ? "interaction.query" : "interaction.history",
      source: id,
      source_version: "1",
      authority: "user",
      trust: "unverified",
      freshness: firstSeen(id),
      body: text,
      lineage: "verbatim",
      injection_risk: "untrusted_content",
    });
  });

  return {
    toolIds: tools.map((tool) => tool.id),
    batches: [
      { producer: PRODUCERS.systemPrompt, items: instructions, excluded: [] },
      { producer: PRODUCERS.tools, items: tools, excluded: [] },
      { producer: PRODUCERS.transcript, items: transcript, excluded: [] },
      { producer: PRODUCERS.toolResults, items: results, excluded: [] },
    ],
  };
}
