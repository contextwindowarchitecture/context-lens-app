// Reads a payload's text into labelled sections for display. The payload itself is never changed:
// hashing and the Raw view use the exact text.

export interface PayloadEntry {
  /** The CWA item id, when the entry has one. */
  readonly id: string | undefined;
  /** The message role, when the entry has one. */
  readonly role: string | undefined;
  readonly text: string;
}

export interface PayloadSection {
  readonly name: "system" | "tools" | "messages";
  readonly entries: readonly PayloadEntry[];
}

/** Renderers whose payload is JSON with `system`, `tools` and `messages`. */
const STRUCTURED_RENDERERS = new Set(["cwa-messages/v1", "cwa-message-blocks/v1"]);

const SECTION_NAMES = ["system", "tools", "messages"] as const;

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

function entry(value: unknown): PayloadEntry | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { id, role, text: body, content } = value as Record<string, unknown>;
  const shown = text(body) ?? text(content);
  return shown === undefined ? undefined : { id: text(id), role: text(role), text: shown };
}

/**
 * The payload's sections, or null when the renderer is not a structured one or the text does not
 * have the expected shape. Null means: show the text as one block.
 */
export function payloadSections(payloadText: string, renderer: string): PayloadSection[] | null {
  if (!STRUCTURED_RENDERERS.has(renderer)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(payloadText);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const sections: PayloadSection[] = [];
  for (const name of SECTION_NAMES) {
    const list: unknown = (parsed as Record<string, unknown>)[name];
    if (list === undefined) continue;
    if (!Array.isArray(list)) return null;
    const entries = list.map(entry);
    if (entries.some((item) => item === undefined)) return null;
    sections.push({ name, entries: entries as PayloadEntry[] });
  }
  return sections.length > 0 ? sections : null;
}
