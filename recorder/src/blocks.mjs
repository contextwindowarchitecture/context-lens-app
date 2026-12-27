// Turns a captured Anthropic Messages request into the blocks the Pi pane shows, and compares
// two captures of the same call.
import { splitSystemPrompt } from "./cwa/items.mjs";

/** The opening of the user message Pi writes in place of the messages it summarized. */
export const COMPACTION_PREFIX =
  "The conversation history before this point was compacted into the following summary:";

function textOf(content) {
  if (typeof content === "string") return content;
  return (content ?? [])
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n");
}

function toolSource(call) {
  const first = Object.values(call?.input ?? {}).find((value) => typeof value === "string") ?? "";
  const summary = first.replace(/\s+/g, " ").trim().slice(0, 80);
  return summary ? `${call.name}:${summary}` : (call?.name ?? "tool");
}

/**
 * Blocks in display order: system sections, then messages, then tool results. The grouping loses
 * the true interleaving of messages and results; the captured request keeps it.
 *
 * `summarizedMessages` is the number of messages Pi's last compaction summarized, when known.
 */
export function blocksFromRequest(body, { summarizedMessages } = {}) {
  const system = splitSystemPrompt(textOf(body.system)).map((part) => ({
    group: "system",
    kind: "block",
    role: part.name === "preamble" ? "system" : `system · ${part.name}`,
    text: part.text,
  }));

  const messages = [];
  const results = [];
  const calls = new Map();
  for (const message of body.messages ?? []) {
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
      if (lines.length) {
        messages.push({
          group: "messages",
          kind: "block",
          role: "assistant",
          text: lines.join("\n"),
        });
      }
      continue;
    }
    for (const block of blocks) {
      if (block.type !== "tool_result") continue;
      results.push({
        group: "tool_results",
        kind: "block",
        role: `tool_result · ${toolSource(calls.get(block.tool_use_id))}`,
        text: textOf(block.content),
      });
    }
    const text = textOf(message.content);
    if (!text.trim()) continue;
    if (text.startsWith(COMPACTION_PREFIX)) {
      messages.push({
        group: "messages",
        kind: "compaction",
        text: "Earlier messages were summarized.",
        ...(summarizedMessages ? { summarizedMessages } : {}),
      });
      messages.push({ group: "messages", kind: "block", role: "summary", text });
    } else {
      messages.push({ group: "messages", kind: "block", role: "user", text });
    }
  }
  return [...system, ...messages, ...results];
}

/** A line diff by longest common subsequence: `context`, `remove` and `add` entries. */
export function lineDiff(before, after) {
  const a = before.split("\n");
  const b = after.split("\n");
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ op: "context", text: a[i] });
      i += 1;
      j += 1;
    } else if (j < b.length && (i === a.length || lcs[i][j + 1] >= lcs[i + 1][j])) {
      out.push({ op: "add", text: b[j] });
      j += 1;
    } else {
      out.push({ op: "remove", text: a[i] });
      i += 1;
    }
  }
  return out;
}

/**
 * Compares the request of a resumed call with the request captured before the process stopped.
 * Returns the replay record and marks each block of `blocks` that differs.
 */
export function replayAgainst(earlierBlocks, blocks, against) {
  const render = (list) =>
    list.map((block) => `[${block.role ?? block.kind}]\n${block.text}`).join("\n");
  const earlier = new Set(earlierBlocks.map((block) => `${block.role}\n${block.text}`));
  const marked = blocks.map((block) =>
    earlier.has(`${block.role}\n${block.text}`)
      ? block
      : { ...block, changedOnReplay: true, note: "Differs from before the crash" },
  );
  const full = lineDiff(render(earlierBlocks), render(blocks));
  const identical = full.every((line) => line.op === "context");
  // Keep each change with one line of context on either side.
  const keep = new Set();
  full.forEach((line, index) => {
    if (line.op === "context") return;
    for (const near of [index - 1, index, index + 1]) keep.add(near);
  });
  const diff = [];
  let skipped = false;
  full.forEach((line, index) => {
    if (keep.has(index)) {
      diff.push(line);
      skipped = false;
    } else if (!skipped) {
      diff.push({ op: "context", text: "…" });
      skipped = true;
    }
  });
  return { blocks: marked, replay: { against, identical, diff: identical ? [] : diff } };
}
