import { describe, expect, it } from "vitest";
import {
  authorityRole,
  authorityValues,
  defaultsFor,
  planeOf,
  reason,
  slotIds,
  slotInfo,
} from "../../app/lib/runfile/contract";
import { count, formatNumber, slotLabel, truncateHash } from "../../app/lib/runfile/format";
import { loadFixture, scenarioIds } from "./fixtures";

describe("contract lookups", () => {
  it("has CWA's fixed vocabulary: eleven slots in four planes, seven authority values", () => {
    expect(slotIds).toHaveLength(11);
    expect(new Set(slotIds.map((slot) => planeOf(slot)?.id)).size).toBe(4);
    expect(authorityValues).toEqual([
      "governing",
      "user",
      "state",
      "reference_only",
      "observation",
      "generated",
      "untrusted",
    ]);
  });

  it("gives a reason code its published text, kind and requirement", () => {
    expect(reason("protected_content_over_budget")).toMatchObject({
      kind: "refusal",
      rule: "R-17",
    });
    expect(reason("expired")).toMatchObject({ kind: "exclusion" });
    expect(reason("expired")?.text.length).toBeGreaterThan(20);
  });

  it("resolves a parameterized code to its entry", () => {
    expect(reason("missing_field:expires")).toMatchObject({
      code: "missing_field:<name>",
      rule: "R-2",
    });
  });

  it("returns undefined for a value the contract does not list", () => {
    expect(reason("not_a_code")).toBeUndefined();
    expect(reason("other:thing")).toBeUndefined();
    expect(authorityRole("capability")).toBeUndefined();
    expect(planeOf("nowhere.slot")).toBeUndefined();
    expect(slotInfo("evidence.unknown")).toBeUndefined();
    expect(defaultsFor("evidence.unknown")).toBeUndefined();
  });

  it("gives an authority value its role name and meaning", () => {
    expect(authorityRole("observation")).toMatchObject({ name: "Tool observation" });
    expect(authorityRole("observation")?.text).toContain("not permission to act");
  });

  it("gives a slot its plane, description and defaults", () => {
    expect(planeOf("evidence.tool_results")).toMatchObject({ id: "evidence", name: "Evidence" });
    expect(slotInfo("evidence.tool_results")?.holds).toContain("Observations");
    expect(defaultsFor("evidence.tool_results")).toMatchObject({
      authority: "observation",
      tier: "compressible",
      injection_risk: "untrusted_content",
    });
    for (const slot of slotIds) expect(defaultsFor(slot), slot).toBeDefined();
  });

  it("covers every reason, slot and authority value the fixtures use", () => {
    for (const id of scenarioIds) {
      for (const turn of loadFixture(id).turns) {
        const { snapshot, trace } = turn.cwa;
        for (const row of trace.excluded) expect(reason(row.reason), row.reason).toBeDefined();
        if (trace.refused.reason !== null) expect(reason(trace.refused.reason)).toBeDefined();
        for (const row of trace.included) expect(slotInfo(row.slot), row.slot).toBeDefined();
        for (const item of snapshot.batches.flatMap((batch) => batch.items)) {
          expect(authorityRole(String(item.authority)), String(item.authority)).toBeDefined();
        }
      }
    }
  });
});

describe("formatting", () => {
  it("groups numbers in en-US", () => {
    expect(formatNumber(77)).toBe("77");
    expect(formatNumber(8192)).toBe("8,192");
    expect(formatNumber(1234567)).toBe("1,234,567");
  });

  it("truncates a hash to its first and last four characters", () => {
    expect(truncateHash("eae17305bba5e2c41c1ea7d869fbdf254b187cec124f0ea069dcd357a6311b2c")).toBe(
      "eae1…1b2c",
    );
    expect(truncateHash("abcd1234")).toBe("abcd1234");
  });

  it("labels a slot by the part after its plane", () => {
    expect(slotLabel("evidence.tool_results")).toBe("Tool results");
    expect(slotLabel("governance.output_contract")).toBe("Output contract");
    expect(slotLabel("interaction.query")).toBe("Query");
  });

  it("writes grammatical counts", () => {
    expect(count(1, "item")).toBe("1 item");
    expect(count(2, "item")).toBe("2 items");
    expect(count(0, "line")).toBe("0 lines");
    expect(count(1204, "entry", "entries")).toBe("1,204 entries");
  });
});
