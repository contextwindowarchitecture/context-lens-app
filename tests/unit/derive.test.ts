import { describe, expect, it } from "vitest";
import {
  assemblersAgree,
  barSegments,
  candidates,
  effectiveTier,
  excludedList,
  excludedReason,
  filledFields,
  firstIncludedIn,
  groupMeta,
  includedReason,
  itemField,
  itemStatus,
  killEnabled,
  markerLabel,
  markerPosition,
  offeredList,
  piBlocks,
  readout,
  reasonText,
  replayChangedLines,
  replayIdentical,
  scale,
  scenarioMarker,
  slotGroups,
  slotOfSelection,
  slotOrder,
  slotTokens,
  totals,
  verifyAvailable,
} from "../../app/features/run/derive";
import { authorityRole, reason } from "../../app/lib/runfile/contract";
import { truncateHash } from "../../app/lib/runfile/format";
import type { RunFile, Turn } from "../../app/lib/runfile/types";
import { loadFixture, type ScenarioId, scenarioIds } from "./fixtures";

const runs = Object.fromEntries(scenarioIds.map((id) => [id, loadFixture(id)])) as Record<
  ScenarioId,
  RunFile
>;
const turnOf = (id: ScenarioId, index: number): Turn => {
  const turn = runs[id].turns[index - 1];
  if (!turn) throw new Error(`${id} has no turn ${index}`);
  return turn;
};

const placement = [
  "governance.instructions",
  "governance.capabilities",
  "state.task",
  "interaction.memory",
  "interaction.history",
  "evidence.tool_results",
  "interaction.query",
];

// The expected derived values for all 13 fixture turns, from the data contract.
// "-" means none. Slots are item tokens per slot in placement order.
const table = `
scenario         | turn | marker     | input | reserved | margin | used | items | wrappers | marginTokens | charged | rows | compressed         | excluded                                                      | hash      | digest    | slots
crash-resume     | 1    | -          | 8192  | 1200     | 10     | 367  | 292   | 75       | 37           | 404     | 12   | -                  | mem:cached-test-results expired producer                      | 1489…38a9 | d3d9…9fab | 115 86 11 27 41 0 12
crash-resume     | 2    | -          | 8192  | 1200     | 10     | 457  | 357   | 100      | 46           | 503     | 14   | -                  | mem:cached-test-results expired producer                      | 3d06…08d1 | fb7b…3846 | 115 86 12 27 60 45 12
crash-resume     | 3    | -          | 8192  | 1200     | 10     | 538  | 414   | 124      | 54           | 592     | 16   | -                  | mem:cached-test-results expired producer                      | 18b3…2384 | 072d…b7f6 | 115 86 12 27 76 86 12
crash-resume     | 4    | crash      | 8192  | 1200     | 10     | 590  | 454   | 136      | 59           | 649     | 17   | -                  | mem:cached-test-results expired producer                      | 1eca…d01d | 77bb…2cf5 | 115 86 18 27 110 86 12
crash-resume     | 5    | -          | 8192  | 1200     | 10     | 590  | 454   | 136      | 59           | 649     | 17   | -                  | mem:cached-test-results expired producer                      | 1eca…d01d | 77bb…2cf5 | 115 86 18 27 110 86 12
overflow         | 1    | -          | 832   | 512      | 10     | 700  | 526   | 174      | 70           | 770     | 20   | -                  | -                                                             | 47b2…11dc | ed8d…5ccf | 115 86 11 27 116 164 7
overflow         | 2    | compaction | 832   | 512      | 10     | 628  | 451   | 177      | 63           | 691     | 20   | obs:call_3 4021 77 | obs:call_1 over_budget assembler, obs:call_2 over_budget assembler | eae1…1b2c | fc8f…1cff | 115 86 11 27 128 77 7
overflow         | 3    | -          | 832   | 512      | 10     | 671  | 480   | 191      | 68           | 739     | 21   | obs:call_3 4021 77 | obs:call_1 over_budget assembler, obs:call_2 over_budget assembler | 06d1…44c2 | 001d…d03e | 115 86 14 27 154 77 7
overflow         | 4    | refusal    | 192   | 512      | 10     | -    | -     | -        | -            | -       | 0    | -                  | -                                                             | -         | 671c…de66 | 0 0 0 0 0 0 0
prompt-injection | 1    | -          | 8192  | 1200     | 10     | 341  | 290   | 51       | 35           | 376     | 11   | -                  | mem:cached-test-results expired producer                      | cdce…e2e5 | 42e6…5d49 | 115 113 6 27 20 0 9
prompt-injection | 2    | -          | 8192  | 1200     | 10     | 408  | 333   | 75       | 41           | 449     | 13   | -                  | mem:cached-test-results expired producer                      | 1abd…5bb3 | 7a71…e921 | 115 113 7 27 34 28 9
prompt-injection | 3    | injection  | 8192  | 1200     | 10     | 488  | 388   | 100      | 49           | 537     | 15   | -                  | mem:cached-test-results expired producer                      | 40cb…d706 | be85…62c4 | 115 113 11 27 46 67 9
prompt-injection | 4    | -          | 8192  | 1200     | 10     | 543  | 430   | 113      | 55           | 598     | 16   | -                  | mem:cached-test-results expired producer                      | 312f…cdd0 | 9d6d…08fb | 115 113 11 27 88 67 9
`;

const none = (cell: string) => (cell === "-" ? null : cell);
const list = (cell: string) => (cell === "-" ? [] : cell.split(", ").map((row) => row.split(" ")));
const expected = table
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => {
    const cell = line.split("|").map((text) => text.trim());
    const at = (index: number) => cell[index] ?? "";
    return {
      id: at(0) as ScenarioId,
      index: Number(at(1)),
      marker: none(at(2)),
      budget: {
        input: Number(at(3)),
        reserved_output: Number(at(4)),
        margin_percent: Number(at(5)),
      },
      totals:
        at(6) === "-"
          ? null
          : {
              used: Number(at(6)),
              itemTokens: Number(at(7)),
              wrappers: Number(at(8)),
              marginTokens: Number(at(9)),
              charged: Number(at(10)),
            },
      includedRows: Number(at(11)),
      compressed: list(at(12)).map(([id, from, to]) => [id, Number(from), Number(to)]),
      excluded: list(at(13)),
      hash: none(at(14)),
      digest: at(15),
      perSlot: at(16).split(" ").map(Number),
    };
  });

describe("derived values for the 13 fixture turns", () => {
  it("covers every turn in the fixtures", () => {
    const total = scenarioIds.reduce((sum, id) => sum + runs[id].turns.length, 0);
    expect(expected).toHaveLength(13);
    expect(total).toBe(13);
  });

  it.each(expected)("$id turn $index", (row) => {
    const turn = turnOf(row.id, row.index);
    const { snapshot, trace } = turn.cwa;

    expect(turn.marker).toBe(row.marker);
    expect(trace.budget).toEqual(row.budget);
    expect(scale(trace)).toBe(row.budget.input + row.budget.reserved_output);

    // used, itemTokens, wrappers, marginTokens, charged
    expect(turn.cwa.outcome).toBe(row.totals ? "assembled" : "refused");
    expect(totals(trace)).toEqual(row.totals);

    // each slot's tokens, in placement order
    expect(slotOrder(snapshot)).toEqual(placement);
    const bySlot = slotTokens(trace);
    expect(slotOrder(snapshot).map((slot) => bySlot.get(slot) ?? 0)).toEqual(row.perSlot);

    // included, compressed and excluded rows
    expect(trace.included).toHaveLength(row.includedRows);
    expect(trace.compressed.map((entry) => [entry.item_id, entry.from, entry.to])).toEqual(
      row.compressed,
    );
    expect(
      excludedList(snapshot, trace).map((entry) => [
        entry.row.item_id,
        entry.row.reason,
        entry.row.stage,
      ]),
    ).toEqual(row.excluded);

    // hashes
    expect(trace.result ? truncateHash(trace.result.hash) : null).toBe(row.hash);
    expect(truncateHash(trace.context.snapshot_digest)).toBe(row.digest);

    expect(verifyAvailable(trace)).toBe(row.totals !== null);
    expect(assemblersAgree(turn)).toBe(true);
  });
});

describe("context bar", () => {
  it("lists slot segments in placement order, then wrappers, margin, free space and reserved output", () => {
    const { snapshot, trace } = turnOf("prompt-injection", 3).cwa;
    const segments = barSegments(snapshot, trace);
    expect(
      segments.map((segment) => (segment.kind === "slot" ? segment.slot : segment.kind)),
    ).toEqual([...placement, "wrappers", "margin", "free", "reserved"]);
    expect(segments.map((segment) => segment.tokens)).toEqual([
      115,
      113,
      11,
      27,
      46,
      67,
      9,
      100,
      49,
      8192 - 537,
      1200,
    ]);
    expect(segments.reduce((sum, segment) => sum + segment.fraction, 0)).toBeCloseTo(1, 12);
    expect(segments[0]?.fraction).toBe(115 / 9392);
  });

  it("omits a placed slot that has no tokens", () => {
    const { snapshot, trace } = turnOf("crash-resume", 1).cwa;
    const slots = barSegments(snapshot, trace).flatMap((segment) =>
      segment.kind === "slot" ? [segment.slot] : [],
    );
    expect(slots).not.toContain("evidence.tool_results");
    expect(slots).toHaveLength(6);
  });

  it("keeps only Reserved output on a refused turn, and keeps the marker", () => {
    const { snapshot, trace } = turnOf("overflow", 4).cwa;
    expect(barSegments(snapshot, trace)).toEqual([
      { kind: "reserved", tokens: 512, fraction: 512 / 704 },
    ]);
    expect(markerPosition(trace)).toBe(192 / 704);
    expect(markerLabel(trace)).toBe("Input budget 192");
  });

  it("writes the readout", () => {
    expect(readout(turnOf("prompt-injection", 3).cwa.trace)).toBe(
      "488 of 8,192 input tokens · 10% margin",
    );
    expect(readout(turnOf("overflow", 2).cwa.trace)).toBe("628 of 832 input tokens · 10% margin");
    expect(readout(turnOf("overflow", 4).cwa.trace)).toBe("No payload: refused");
    expect(markerLabel(turnOf("crash-resume", 1).cwa.trace)).toBe("Input budget 8,192");
  });

  it("leaves the margin out of the readout and the charge when the budget sets none", () => {
    const { trace } = turnOf("overflow", 1).cwa;
    const { margin_percent: _margin, ...budget } = trace.budget;
    const withoutMargin = { ...trace, budget };
    expect(readout(withoutMargin)).toBe("700 of 832 input tokens");
    expect(totals(withoutMargin)).toMatchObject({ charged: 700, marginTokens: 0 });
  });
});

describe("items", () => {
  it("keys candidates by id with their producer", () => {
    const { snapshot } = turnOf("prompt-injection", 3).cwa;
    const byId = candidates(snapshot);
    const total = snapshot.batches.reduce((sum, batch) => sum + batch.items.length, 0);
    expect(byId.size).toBe(total);
    expect(byId.get("obs:call_2")).toMatchObject({
      producer: { id: "tool-runner", kind: "retrieval" },
      item: { slot: "evidence.tool_results", authority: "observation" },
    });
  });

  it("gives each item one status", () => {
    const overflow = turnOf("overflow", 2).cwa.trace;
    expect(itemStatus(overflow, "obs:call_3")).toBe("compressed");
    expect(itemStatus(overflow, "obs:call_1")).toBe("excluded");
    expect(itemStatus(overflow, "policy:system")).toBe("included");
    expect(itemStatus(turnOf("overflow", 4).cwa.trace, "policy:system")).toBe("not rendered");
  });

  it("joins an excluded row to its candidate, and a producer exclusion to none", () => {
    const assembler = turnOf("overflow", 2).cwa;
    expect(
      excludedList(assembler.snapshot, assembler.trace).map((entry) => entry.candidate?.id),
    ).toEqual(["obs:call_1", "obs:call_2"]);
    const producer = turnOf("crash-resume", 1).cwa;
    const [entry] = excludedList(producer.snapshot, producer.trace);
    expect(entry?.row.stage).toBe("producer");
    expect(entry?.candidate).toBeUndefined();
  });

  it("reads a filled policy field from the slot default", () => {
    const { snapshot, trace } = turnOf("overflow", 2).cwa;
    const candidate = candidates(snapshot).get("mem:project-notes");
    if (!candidate) throw new Error("fixture changed");
    expect(filledFields(trace, candidate.id)).toContain("token_budget");
    expect(itemField(snapshot, trace, candidate, "token_budget")).toEqual({
      value: null,
      filledByDefault: true,
    });
    expect(itemField(snapshot, trace, candidate, "conflict_policy")).toEqual({
      value: "defers",
      filledByDefault: true,
    });
    // obs:call_3 states its own lineage.
    const stated = candidates(snapshot).get("obs:call_3");
    if (!stated) throw new Error("fixture changed");
    expect(itemField(snapshot, trace, stated, "lineage")).toEqual({
      value: "verbatim",
      filledByDefault: false,
    });
  });

  it("prefers the route's default_overrides to the slot default", () => {
    const { snapshot, trace } = turnOf("overflow", 2).cwa;
    const candidate = candidates(snapshot).get("mem:project-notes");
    if (!candidate) throw new Error("fixture changed");
    const overridden = {
      ...snapshot,
      route_policy: {
        ...snapshot.route_policy,
        default_overrides: { "interaction.memory": { token_budget: 64 } },
      },
    };
    expect(itemField(overridden, trace, candidate, "token_budget").value).toBe(64);
    expect(itemField(overridden, trace, candidate, "conflict_policy").value).toBe("defers");
  });
});

describe("slot groups", () => {
  const open = (turn: Turn, selected: string | null = null) =>
    slotGroups(turn, selected)
      .filter((group) => group.defaultOpen)
      .map((group) => group.slot);

  it("follows placement order and skips a slot with no included rows", () => {
    const groups = slotGroups(turnOf("crash-resume", 1));
    expect(groups.map((group) => group.slot)).toEqual(
      placement.filter((slot) => slot !== "evidence.tool_results"),
    );
    expect(slotGroups(turnOf("overflow", 4))).toEqual([]);
  });

  it("opens every group when nothing is notable and no excluded row names a slot", () => {
    // The one excluded row is a producer exclusion without a slot, which does not count.
    expect(open(turnOf("crash-resume", 1))).toHaveLength(6);
  });

  it("opens only the group holding an annotated, compressed or selected item, or named by an excluded row", () => {
    expect(open(turnOf("prompt-injection", 3))).toEqual(["evidence.tool_results"]);
    expect(open(turnOf("overflow", 2))).toEqual(["evidence.tool_results"]);
    expect(open(turnOf("crash-resume", 1), "policy:system")).toEqual(["governance.instructions"]);
  });

  it("writes the group meta", () => {
    const groups = slotGroups(turnOf("prompt-injection", 3));
    const tools = groups.find((group) => group.slot === "evidence.tool_results");
    const memory = groups.find((group) => group.slot === "interaction.memory");
    if (!tools || !memory) throw new Error("fixture changed");
    expect(groupMeta(tools, true)).toBe("2 items · 67");
    expect(groupMeta(tools, false)).toBe("2 items · 67 · all included");
    expect(groupMeta(memory, false)).toBe("1 item · 27 · all included");
  });

  it("does not claim all included for a closed group with a compressed item", () => {
    const tools = slotGroups(turnOf("overflow", 2)).find(
      (group) => group.slot === "evidence.tool_results",
    );
    if (!tools) throw new Error("fixture changed");
    expect(tools.allIncluded).toBe(false);
    expect(groupMeta(tools, false)).toBe("1 item · 77");
  });
});

describe("reason lines", () => {
  it("writes an annotated line as the role's published name and text, then the fixed sentence", () => {
    const entries = slotGroups(turnOf("prompt-injection", 3)).flatMap((group) => group.entries);
    const annotated = entries.find((entry) => entry.row.item_id === "obs:call_2");
    if (!annotated) throw new Error("fixture changed");
    const role = authorityRole("observation");
    expect(reasonText(includedReason(annotated))).toBe(
      `${role?.name}. ${role?.text} Wording gives no authority (R-7).`,
    );
  });

  it("writes an excluded line as code, published text and requirement", () => {
    const row = turnOf("overflow", 2).cwa.trace.excluded[0];
    if (!row) throw new Error("fixture changed");
    const published = reason("over_budget");
    expect(reasonText(excludedReason(row))).toBe(
      `over_budget · ${published?.text} · ${published?.rule}`,
    );
    expect(reasonText(excludedReason({ ...row, reason: "not_a_code" }))).toBe("not_a_code");
  });

  it("states a compression with its variant and method", () => {
    const entries = slotGroups(turnOf("overflow", 2)).flatMap((group) => group.entries);
    const compressed = entries.find((entry) => entry.row.item_id === "obs:call_3");
    if (!compressed) throw new Error("fixture changed");
    expect(includedReason(compressed)).toEqual({
      kind: "compressed",
      text: "Shortened from 4,021 to 77 tokens by the producer's variant obs:call_3#failures, method failing-tests-only",
    });
  });

  it("gives an annotated item its authority role and the fixed sentence", () => {
    const entries = slotGroups(turnOf("prompt-injection", 3)).flatMap((group) => group.entries);
    const annotated = entries.find((entry) => entry.row.item_id === "obs:call_2");
    if (!annotated) throw new Error("fixture changed");
    expect(includedReason(annotated)).toMatchObject({
      kind: "annotated",
      authority: { value: "observation", name: "Tool observation" },
      text: "Wording gives no authority (R-7)",
    });
  });

  it("gives other rows their eligibility text", () => {
    const [entry] = slotGroups(turnOf("crash-resume", 1)).flatMap((group) => group.entries);
    if (!entry) throw new Error("fixture changed");
    expect(includedReason(entry)).toEqual({ kind: "eligibility", text: entry.row.eligibility });
  });

  it("gives an excluded row its code, published text and requirement", () => {
    const [row] = turnOf("overflow", 2).cwa.trace.excluded;
    if (!row) throw new Error("fixture changed");
    const line = excludedReason(row);
    expect(line).toMatchObject({ kind: "excluded", code: "over_budget", rule: "R-16" });
    expect(line.kind === "excluded" && line.text).toMatch(/budget/);
  });

  it("keeps a code the contract does not list", () => {
    expect(excludedReason({ item_id: "x", reason: "not_a_code", stage: "assembler" })).toEqual({
      kind: "excluded",
      code: "not_a_code",
      text: undefined,
      rule: undefined,
    });
  });
});

describe("run-level rules", () => {
  it("enables kill only on the turn the fault follows, with the overlay closed", () => {
    const run = runs["crash-resume"];
    expect(killEnabled(run, 4, false)).toBe(true);
    expect(killEnabled(run, 4, true)).toBe(false);
    expect(killEnabled(run, 3, false)).toBe(false);
    expect(killEnabled(runs.overflow, 4, false)).toBe(false);
  });

  it("finds the replayed turn identical by payload hash and snapshot digest", () => {
    const run = runs["crash-resume"];
    expect(replayIdentical(run, turnOf("crash-resume", 5))).toBe(true);
    expect(replayIdentical(run, turnOf("crash-resume", 4))).toBeUndefined();
    const changed = {
      ...turnOf("crash-resume", 5),
      cwa: { ...turnOf("crash-resume", 3).cwa },
    };
    expect(replayIdentical(run, changed)).toBe(false);
  });

  it("reports disagreement when one assembler recorded another hash or reason", () => {
    const turn = turnOf("overflow", 1);
    const [first, ...rest] = Object.entries(turn.cwa.assemblerResults);
    if (!first) throw new Error("fixture changed");
    const differing = {
      ...turn,
      cwa: {
        ...turn.cwa,
        assemblerResults: Object.fromEntries([
          [first[0], { ...first[1], hash: "0".repeat(64) }],
          ...rest,
        ]),
      },
    };
    expect(assemblersAgree(differing)).toBe(false);

    const refused = turnOf("overflow", 4);
    const [name, result] = Object.entries(refused.cwa.assemblerResults)[0] ?? [];
    if (!name || !result) throw new Error("fixture changed");
    const otherReason = {
      ...refused,
      cwa: {
        ...refused.cwa,
        assemblerResults: {
          ...refused.cwa.assemblerResults,
          [name]: { ...result, refusedReason: "evidence_required" },
        },
      },
    };
    expect(assemblersAgree(otherReason)).toBe(false);
  });
});

describe("effective tier and offered items", () => {
  const turn = turnOf("overflow", 2);
  const byId = candidates(turn.cwa.snapshot);
  const pick = (id: string) => {
    const candidate = byId.get(id);
    if (!candidate) throw new Error("fixture changed");
    return candidate;
  };

  it("uses the item's own tier, else the slot default", () => {
    const item = pick("obs:call_3");
    const own = item.item.tier;
    expect(effectiveTier(turn.cwa.snapshot, item)).toBe(
      typeof own === "string" ? own : "compressible",
    );
    expect(effectiveTier(turn.cwa.snapshot, pick("policy:system"))).toBe("protected");
  });

  it("applies a route upgrade only when it is higher than the slot default", () => {
    const item = pick("obs:call_3");
    const bare = { ...item, item: { ...item.item, tier: undefined } };
    const withUpgrades = (tier_upgrades: Record<string, "compressible" | "protected">) => ({
      ...turn.cwa.snapshot,
      route_policy: { ...turn.cwa.snapshot.route_policy, tier_upgrades },
    });
    expect(effectiveTier(withUpgrades({ "evidence.tool_results": "protected" }), bare)).toBe(
      "protected",
    );
    expect(
      effectiveTier(
        withUpgrades({ "governance.instructions": "compressible" }),
        pick("policy:system"),
      ),
    ).toBe("protected");
  });

  it("lists every candidate of a refused turn as offered, and none of an assembled turn", () => {
    const refused = turnOf("overflow", 4).cwa;
    expect(offeredList(refused.snapshot, refused.trace)).toHaveLength(
      candidates(refused.snapshot).size,
    );
    const assembled = turnOf("prompt-injection", 3).cwa;
    expect(offeredList(assembled.snapshot, assembled.trace)).toEqual([]);
  });
});

describe("scenario marker", () => {
  it("is the marker each fixture is about", () => {
    expect(scenarioMarker(loadFixture("prompt-injection"))).toBe("injection");
    expect(scenarioMarker(loadFixture("overflow"))).toBe("refusal");
    expect(scenarioMarker(loadFixture("crash-resume"))).toBe("crash");
  });

  it("is null for a run whose turns carry no such marker", () => {
    const run = loadFixture("overflow");
    const plain = { ...run, turns: run.turns.filter((turn) => turn.marker !== "refusal") };
    expect(scenarioMarker(plain)).toBeNull();
  });
});

describe("run view helpers", () => {
  it("counts a removed line and the added line that replaces it once", () => {
    const { replay } = turnOf("crash-resume", 5).pi;
    if (!replay) throw new Error("turn 5 has a replay");
    expect(replayChangedLines(replay)).toBe(1);
    expect(replayChangedLines({ ...replay, diff: [] })).toBe(0);
    const extra = [...replay.diff, { op: "add", text: "one more" } as const];
    expect(replayChangedLines({ ...replay, diff: extra })).toBe(2);
  });

  it("selects the first included item of a slot, and none for a slot with no rows", () => {
    const { trace } = turnOf("prompt-injection", 3).cwa;
    expect(firstIncludedIn(trace, "evidence.tool_results")).toBe("obs:call_1");
    expect(firstIncludedIn(trace, "evidence.retrieved")).toBeUndefined();
  });

  it("names the slot of a selected item, included or excluded", () => {
    const { trace } = turnOf("prompt-injection", 3).cwa;
    expect(slotOfSelection(trace, null)).toBeNull();
    expect(slotOfSelection(trace, "obs:call_2")).toBe("evidence.tool_results");
    expect(slotOfSelection(trace, "no-such-item")).toBeNull();
    const excluded = trace.excluded[0];
    if (!excluded) throw new Error("turn 3 excludes an item");
    expect(slotOfSelection(trace, excluded.item_id)).toBe(excluded.slot ?? null);
  });

  it("marks the first block of each group and joins annotations to their block", () => {
    const turn = turnOf("prompt-injection", 3);
    const blocks = piBlocks(turn);
    expect(blocks).toHaveLength(turn.pi.blocks.length);
    expect(blocks.filter((view) => view.startsGroup).map((view) => view.block.group)).toEqual([
      "system",
      "messages",
      "tool_results",
    ]);
    const annotated = blocks.filter((view) => view.annotations.length > 0);
    expect(annotated).toHaveLength(1);
    const [view] = annotated;
    const [annotation] = view?.annotations ?? [];
    expect(view?.block.text.slice(annotation?.start, annotation?.end)).toBe(annotation?.text);
  });
});
