// Pure functions over one turn of a run file. Nothing here is stored in the file: every value is
// computed from the turn's CWA snapshot and trace. No React, no I/O.
import { type AuthorityRole, authorityRole, defaultsFor, reason } from "../../lib/runfile/contract";
import { count, formatNumber } from "../../lib/runfile/format";
import type {
  Annotation,
  CandidateItem,
  CompressedRow,
  ExcludedRow,
  IncludedRow,
  PiBlock,
  PiReplay,
  PolicyField,
  Producer,
  RunFile,
  SlotId,
  Snapshot,
  Trace,
  Turn,
} from "../../lib/runfile/types";

export type ItemStatus = "included" | "compressed" | "excluded" | "not rendered";

/** A candidate item with the producer that sent it. */
export interface Candidate {
  readonly id: string;
  readonly item: CandidateItem;
  readonly producer: Producer;
}

/** Every item in `snapshot.batches[].items[]`, keyed by `id`. The first item wins a repeated id. */
export function candidates(snapshot: Snapshot): Map<string, Candidate> {
  const byId = new Map<string, Candidate>();
  for (const batch of snapshot.batches) {
    for (const item of batch.items) {
      const { id } = item;
      if (typeof id === "string" && !byId.has(id))
        byId.set(id, { id, item, producer: batch.producer });
    }
  }
  return byId;
}

/** Compressed, else included, else excluded, else not rendered (a candidate on a refused turn). */
export function itemStatus(trace: Trace, id: string): ItemStatus {
  if (trace.compressed.some((row) => row.item_id === id)) return "compressed";
  if (trace.included.some((row) => row.item_id === id)) return "included";
  if (trace.excluded.some((row) => row.item_id === id)) return "excluded";
  return "not rendered";
}

/** `snapshot.profile.placement[].slot`, first occurrence of each. */
export function slotOrder(snapshot: Snapshot): SlotId[] {
  return [...new Set(snapshot.profile.placement.map((placement) => placement.slot))];
}

/** Tokens per slot: the sum over `trace.included[]`, every occurrence counted. */
export function slotTokens(trace: Trace): Map<SlotId, number> {
  const bySlot = new Map<SlotId, number>();
  for (const row of trace.included) bySlot.set(row.slot, (bySlot.get(row.slot) ?? 0) + row.tokens);
  return bySlot;
}

export interface Totals {
  /** `trace.result.input_tokens`. */
  readonly used: number;
  /** Sum of the included rows' tokens. */
  readonly itemTokens: number;
  /** `used - itemTokens`: wrappers and separators the renderer added. */
  readonly wrappers: number;
  /** `ceil(used × (100 + margin_percent) / 100)`. */
  readonly charged: number;
  /** `charged - used`. */
  readonly marginTokens: number;
}

/** Token totals of an assembled turn. Null when the turn was refused: there is no payload to count. */
export function totals(trace: Trace): Totals | null {
  if (trace.result === null) return null;
  const used = trace.result.input_tokens;
  let itemTokens = 0;
  for (const row of trace.included) itemTokens += row.tokens;
  // Integer arithmetic: margin_percent is an integer from 0 to 100.
  const charged = Math.ceil((used * (100 + (trace.budget.margin_percent ?? 0))) / 100);
  return { used, itemTokens, wrappers: used - itemTokens, charged, marginTokens: charged - used };
}

/** The bar's full width in tokens: `budget.input + budget.reserved_output`. */
export function scale(trace: Trace): number {
  return trace.budget.input + trace.budget.reserved_output;
}

export type Segment =
  | {
      readonly kind: "slot";
      readonly slot: SlotId;
      readonly tokens: number;
      readonly fraction: number;
    }
  | {
      readonly kind: "wrappers" | "margin" | "free" | "reserved";
      readonly tokens: number;
      readonly fraction: number;
    };

/**
 * Bar segments, left to right: one per placed slot with tokens, Wrappers, Margin, free space,
 * Reserved output. A part with no tokens has no segment. `fraction` is `tokens / scale`.
 * A refused turn has the Reserved output segment only: no payload exists to count.
 */
export function barSegments(snapshot: Snapshot, trace: Trace): Segment[] {
  const sums = totals(trace);
  const width = scale(trace);
  if (!sums) {
    const tokens = trace.budget.reserved_output;
    return tokens > 0 ? [{ kind: "reserved", tokens, fraction: tokens / width }] : [];
  }
  const bySlot = slotTokens(trace);
  const segments: Segment[] = [];
  for (const slot of slotOrder(snapshot)) {
    const tokens = bySlot.get(slot) ?? 0;
    if (tokens > 0) segments.push({ kind: "slot", slot, tokens, fraction: tokens / width });
  }
  const rest = [
    ["wrappers", sums.wrappers],
    ["margin", sums.marginTokens],
    ["free", Math.max(0, trace.budget.input - sums.charged)],
    ["reserved", trace.budget.reserved_output],
  ] as const;
  for (const [kind, tokens] of rest) {
    if (tokens > 0) segments.push({ kind, tokens, fraction: tokens / width });
  }
  return segments;
}

/** Where the input-budget marker sits, as a fraction of the bar: `budget.input / scale`. */
export function markerPosition(trace: Trace): number {
  return trace.budget.input / scale(trace);
}

/** "Input budget 8,192". */
export function markerLabel(trace: Trace): string {
  return `Input budget ${formatNumber(trace.budget.input)}`;
}

/** "488 of 8,192 input tokens", or "No payload: refused". */
export function tokensReadout(trace: Trace): string {
  if (trace.result === null) return "No payload: refused";
  return `${formatNumber(trace.result.input_tokens)} of ${formatNumber(trace.budget.input)} input tokens`;
}

/** "488 of 8,192 input tokens · 10% margin", or "No payload: refused". */
export function readout(trace: Trace): string {
  const margin = trace.budget.margin_percent;
  const text = tokensReadout(trace);
  return trace.result === null || margin === undefined ? text : `${text} · ${margin}% margin`;
}

/** An item can direct the model's behavior only with authority `governing` or `user`. */
export function canDirectBehavior(authority: unknown): boolean {
  return authority === "governing" || authority === "user";
}

/**
 * A policy field of an item: its own value, or, when `trace.defaults_filled[]` lists the field for
 * this item, the route's `default_overrides` for the slot, else the slot default from the contract.
 */
export function itemField(
  snapshot: Snapshot,
  trace: Trace,
  candidate: Candidate,
  field: PolicyField,
): { readonly value: unknown; readonly filledByDefault: boolean } {
  const filled = trace.defaults_filled.some(
    (row) => row.item_id === candidate.id && row.field === field,
  );
  if (!filled) return { value: candidate.item[field], filledByDefault: false };
  const slot = candidate.item.slot;
  if (typeof slot !== "string") return { value: undefined, filledByDefault: true };
  const override = snapshot.route_policy.default_overrides?.[slot];
  const value = override && field in override ? override[field] : defaultsFor(slot)?.[field];
  return { value, filledByDefault: true };
}

/** The policy fields the assembler filled for an item, in trace order. */
export function filledFields(trace: Trace, id: string): PolicyField[] {
  return trace.defaults_filled.filter((row) => row.item_id === id).map((row) => row.field);
}

/** An excluded row with its candidate. A producer exclusion has no candidate in the snapshot. */
export interface ExcludedEntry {
  readonly row: ExcludedRow;
  readonly candidate: Candidate | undefined;
}

/** `trace.excluded[]` in trace order, joined to a candidate when one exists. */
export function excludedList(snapshot: Snapshot, trace: Trace): ExcludedEntry[] {
  const byId = candidates(snapshot);
  return trace.excluded.map((row) => ({ row, candidate: byId.get(row.item_id) }));
}

/** One rendered occurrence of an item. */
export interface ItemEntry {
  readonly row: IncludedRow;
  readonly candidate: Candidate | undefined;
  /** The compressed row for this item, when the assembler chose a variant. */
  readonly compressed: CompressedRow | undefined;
  readonly annotations: readonly Annotation[];
  /** Selected, or compressed, or named by an annotation. */
  readonly notable: boolean;
}

export interface SlotGroup {
  readonly slot: SlotId;
  readonly entries: readonly ItemEntry[];
  /** Distinct item ids among the entries. */
  readonly itemCount: number;
  readonly tokens: number;
  /** True when no entry is compressed and no excluded row names the slot. */
  readonly allIncluded: boolean;
  readonly defaultOpen: boolean;
}

/**
 * The CWA pane's groups, in placement order. A slot with no included rows has no group.
 * Default open: every group when the turn has no notable item and no excluded row that names a slot;
 * otherwise the groups that hold a notable item or that an excluded row names.
 */
export function slotGroups(turn: Turn, selectedId: string | null = null): SlotGroup[] {
  const { snapshot, trace } = turn.cwa;
  const byId = candidates(snapshot);
  const compressedById = new Map(trace.compressed.map((row) => [row.item_id, row]));
  const annotationsById = new Map<string, Annotation[]>();
  for (const annotation of turn.annotations) {
    if (annotation.cwaItemId === undefined) continue;
    const list = annotationsById.get(annotation.cwaItemId);
    if (list) list.push(annotation);
    else annotationsById.set(annotation.cwaItemId, [annotation]);
  }
  const excludedSlots = new Set(
    trace.excluded.map((row) => row.slot).filter((slot) => slot !== undefined),
  );

  const entriesBySlot = new Map<SlotId, ItemEntry[]>();
  let anyNotable = false;
  for (const row of trace.included) {
    const compressed = compressedById.get(row.item_id);
    const annotations = annotationsById.get(row.item_id) ?? [];
    const notable =
      row.item_id === selectedId || compressed !== undefined || annotations.length > 0;
    anyNotable ||= notable;
    const entry = { row, candidate: byId.get(row.item_id), compressed, annotations, notable };
    const list = entriesBySlot.get(row.slot);
    if (list) list.push(entry);
    else entriesBySlot.set(row.slot, [entry]);
  }

  const allOpen = !anyNotable && excludedSlots.size === 0;
  // Placement order first; a slot the trace rendered without a placement keeps trace order after it.
  const order = new Set([...slotOrder(snapshot), ...entriesBySlot.keys()]);
  const groups: SlotGroup[] = [];
  for (const slot of order) {
    const entries = entriesBySlot.get(slot);
    if (!entries) continue;
    const named = excludedSlots.has(slot);
    groups.push({
      slot,
      entries,
      itemCount: new Set(entries.map((entry) => entry.row.item_id)).size,
      tokens: entries.reduce((sum, entry) => sum + entry.row.tokens, 0),
      allIncluded: !named && entries.every((entry) => entry.compressed === undefined),
      defaultOpen: allOpen || named || entries.some((entry) => entry.notable),
    });
  }
  return groups;
}

/** "2 items · 67", plus " · all included" when the group is closed and that is true of it. */
export function groupMeta(group: SlotGroup, open: boolean): string {
  const meta = `${count(group.itemCount, "item")} · ${formatNumber(group.tokens)}`;
  return !open && group.allIncluded ? `${meta} · all included` : meta;
}

/** The sentence under a row, in parts so each can be styled. */
export type ReasonLine =
  | {
      readonly kind: "excluded";
      readonly code: string;
      /** The code's published text and owning requirement; undefined for a code the contract does not list. */
      readonly text: string | undefined;
      readonly rule: string | undefined;
    }
  | { readonly kind: "compressed"; readonly text: string }
  | {
      readonly kind: "annotated";
      /** The published name and meaning of the item's authority value. */
      readonly authority: AuthorityRole | undefined;
      readonly text: string;
    }
  | { readonly kind: "eligibility"; readonly text: string };

export function excludedReason(row: ExcludedRow): ReasonLine {
  const published = reason(row.reason);
  return { kind: "excluded", code: row.reason, text: published?.text, rule: published?.rule };
}

/** Compressed, else annotated, else the row's eligibility text (shown when the row is selected). */
export function includedReason(entry: ItemEntry): ReasonLine {
  const { compressed, row } = entry;
  if (compressed) {
    return {
      kind: "compressed",
      text: `Shortened from ${formatNumber(compressed.from)} to ${formatNumber(compressed.to)} tokens by the producer's variant ${compressed.variant_id}, method ${compressed.method}`,
    };
  }
  if (entry.annotations.length > 0) {
    const authority = entry.candidate?.item.authority;
    return {
      kind: "annotated",
      authority: typeof authority === "string" ? authorityRole(authority) : undefined,
      text: "Wording gives no authority (R-7)",
    };
  }
  return { kind: "eligibility", text: row.eligibility };
}

/**
 * The reason line as one string. Excluded: code, published text and requirement joined by " · ".
 * Annotated: the role's published name, its published text, then the fixed sentence.
 */
export function reasonText(line: ReasonLine): string {
  if (line.kind === "excluded")
    return [line.code, line.text, line.rule].filter((part) => part !== undefined).join(" · ");
  if (line.kind === "annotated" && line.authority)
    return `${line.authority.name}. ${line.authority.text} ${line.text}.`;
  return line.kind === "annotated" ? `${line.text}.` : line.text;
}

const TIER_RANK = { droppable: 0, compressible: 1, protected: 2 } as const;
export type Tier = keyof typeof TIER_RANK;

const isTier = (value: unknown): value is Tier =>
  typeof value === "string" && Object.hasOwn(TIER_RANK, value);

/**
 * An item's effective tier: its own, else the higher of the route's upgrade for the slot and the
 * slot default. Undefined when the item names no known slot.
 */
export function effectiveTier(snapshot: Snapshot, candidate: Candidate): Tier | undefined {
  const { tier, slot } = candidate.item;
  if (isTier(tier)) return tier;
  if (typeof slot !== "string") return undefined;
  const upgrade: unknown = snapshot.route_policy.tier_upgrades?.[slot];
  const base = defaultsFor(slot)?.tier;
  if (!isTier(base)) return isTier(upgrade) ? upgrade : undefined;
  return isTier(upgrade) && TIER_RANK[upgrade] > TIER_RANK[base] ? upgrade : base;
}

/** Candidates that no included or excluded row names, in snapshot order: offered on a refused turn, not rendered. */
export function offeredList(snapshot: Snapshot, trace: Trace): Candidate[] {
  const named = new Set([...trace.included, ...trace.excluded].map((row) => row.item_id));
  return [...candidates(snapshot).values()].filter((candidate) => !named.has(candidate.id));
}

const SCENARIO_MARKERS = ["crash", "refusal", "injection"] as const;

/**
 * The marker a scenario card shows: the first of crash, refusal and injection that any turn
 * carries. Null when no turn carries one of them.
 */
export function scenarioMarker(run: RunFile): (typeof SCENARIO_MARKERS)[number] | null {
  const present = new Set(run.turns.map((turn) => turn.marker));
  return SCENARIO_MARKERS.find((marker) => present.has(marker)) ?? null;
}

/** Kill is offered on the turn a kill fault follows, while the overlay is closed. */
export function killEnabled(run: RunFile, turnIndex: number, overlayOpen: boolean): boolean {
  return (
    !overlayOpen &&
    run.faults.some((fault) => fault.kind === "kill" && fault.afterTurn === turnIndex)
  );
}

/** Verification needs a payload: it is unavailable on a refused turn. */
export function verifyAvailable(trace: Trace): boolean {
  return !trace.refused.bool;
}

/**
 * Every assembler's recorded hash equals `trace.result.hash`, or on a refused turn every recorded
 * refusal reason equals `trace.refused.reason`. This compares recorded values; it recomputes nothing.
 */
export function assemblersAgree(turn: Turn): boolean {
  const { trace, assemblerResults } = turn.cwa;
  const results = Object.values(assemblerResults);
  if (trace.result === null)
    return results.every((result) => result.refusedReason === trace.refused.reason);
  const { hash } = trace.result;
  return results.every((result) => result.hash === hash);
}

/**
 * For a turn with `replaysTurn`: its payload hash and snapshot digest equal that turn's.
 * Undefined when the turn replays nothing or names a turn the file does not have.
 */
export function replayIdentical(run: RunFile, turn: Turn): boolean | undefined {
  if (turn.replaysTurn === undefined) return undefined;
  const original = run.turns.find((other) => other.index === turn.replaysTurn);
  if (!original) return undefined;
  return (
    (turn.cwa.payload?.sha256 ?? null) === (original.cwa.payload?.sha256 ?? null) &&
    turn.cwa.trace.context.snapshot_digest === original.cwa.trace.context.snapshot_digest
  );
}

/** Lines that differ in a replay diff: a removed line and the added line that replaces it count once. */
export function replayChangedLines(replay: PiReplay): number {
  const removed = replay.diff.filter((line) => line.op === "remove").length;
  const added = replay.diff.filter((line) => line.op === "add").length;
  return Math.max(removed, added);
}

/** The first item `trace.included[]` renders in a slot: what a click on that bar segment selects. */
export function firstIncludedIn(trace: Trace, slot: string): string | undefined {
  return trace.included.find((row) => row.slot === slot)?.item_id;
}

/**
 * The slot whose bar segment stays at full opacity for a selected item: an included item's slot,
 * or the slot an excluded row names. Null for no selection and for a row that names no slot.
 */
export function slotOfSelection(trace: Trace, id: string | null): SlotId | null {
  if (id === null) return null;
  return (
    trace.included.find((row) => row.item_id === id)?.slot ??
    trace.excluded.find((row) => row.item_id === id)?.slot ??
    null
  );
}

export interface PiBlockView {
  /** Position in `pi.blocks`. */
  readonly index: number;
  readonly block: PiBlock;
  /** True for the first block of its group: a group heading goes above it. */
  readonly startsGroup: boolean;
  /** Annotations that name this block, with a range when they carry offsets. */
  readonly annotations: readonly Annotation[];
}

/** Pi's blocks in order, each with the annotations that point at it. */
export function piBlocks(turn: Turn): PiBlockView[] {
  return turn.pi.blocks.map((block, index, all) => ({
    index,
    block,
    startsGroup: all[index - 1]?.group !== block.group,
    annotations: turn.annotations.filter((annotation) => annotation.piBlock === index),
  }));
}

/**
 * How many of the run's assemblers recorded the reference result: its payload hash, or on a
 * refused turn its refusal reason. This compares recorded values; it recomputes nothing.
 */
export function agreement(run: RunFile, turn: Turn): { agree: number; of: number } {
  const { trace, assemblerResults } = turn.cwa;
  const agree = run.assemblers.filter(({ id }) => {
    const result = assemblerResults[id];
    if (!result) return false;
    return trace.result === null
      ? result.refusedReason === trace.refused.reason
      : result.hash === trace.result.hash;
  }).length;
  return { agree, of: run.assemblers.length };
}

/** "4 of 4 assemblers produced identical bytes", or on a refused turn "All 4 assemblers refused with the same reason." */
export function agreementText(run: RunFile, turn: Turn): string {
  const { agree, of } = agreement(run, turn);
  if (turn.cwa.trace.result !== null)
    return `${agree} of ${of} assemblers produced identical bytes`;
  return agree === of
    ? `All ${of} assemblers refused with the same reason.`
    : `${agree} of ${of} assemblers refused with the same reason.`;
}

/** "Recorded" when both sides were captured from a running agent; "Fixture" otherwise. */
export function runKind(run: RunFile): "Recorded" | "Fixture" {
  const { cwa, pi } = run.provenance;
  return cwa.kind === "recorded" && pi.kind === "recorded" ? "Recorded" : "Fixture";
}

/** "Recorded run with a scripted model." The wording follows the file's provenance. */
export function runNote(run: RunFile): string {
  return `${runKind(run)} run with a ${run.provenance.model.kind} model.`;
}
