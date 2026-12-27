import { describe, expect, it } from "vitest";
import { changedRanges, markChanges } from "../../app/features/run/diff";
import { payloadSections } from "../../app/lib/runfile/payload";
import { loadFixture } from "./fixtures";

describe("word-level diff", () => {
  it("marks the words between the shared start and the shared end", () => {
    const before = "Current time: 2026-11-18T14:02:11Z";
    const after = "Current time: 2026-11-18T14:07:48Z";
    const [removed, added] = changedRanges(before, after);
    expect(removed && before.slice(...removed)).toBe("02:11");
    expect(added && after.slice(...added)).toBe("07:48");
  });

  it("marks to the end of the line when the lines share no ending", () => {
    const before = "branch fix/parser, 2 files modified";
    const after = "branch fix/parser, 3 files modified, 1 untracked";
    const [removed, added] = changedRanges(before, after);
    expect(removed && before.slice(...removed)).toBe("2 files modified");
    expect(added && after.slice(...added)).toBe("3 files modified, 1 untracked");
  });

  it("marks nothing in a line that only lost or gained nothing", () => {
    expect(changedRanges("same", "same")).toEqual([undefined, undefined]);
    const [removed, added] = changedRanges("a b", "a b c");
    expect(removed).toBeUndefined();
    expect(added).toEqual([3, 5]);
  });

  it("pairs a removed line only with the added line that follows it", () => {
    const replay = loadFixture("crash-resume").turns.at(-1)?.pi.replay;
    if (!replay) throw new Error("fixture changed");
    const marked = markChanges(replay.diff);
    expect(marked.map((line) => line.op)).toEqual(replay.diff.map((line) => line.op));
    expect(marked.filter((line) => line.changed).map((line) => line.op)).toEqual(["remove", "add"]);
    expect(
      markChanges([
        { op: "add", text: "x" },
        { op: "remove", text: "y" },
      ]),
    ).toEqual([
      { op: "add", text: "x" },
      { op: "remove", text: "y" },
    ]);
  });
});

describe("payload sections", () => {
  const turn = loadFixture("prompt-injection").turns[2];
  const text = turn?.cwa.payload?.text;
  if (text === undefined) throw new Error("fixture changed");

  it("reads system, tools and messages from a structured renderer's payload", () => {
    const sections = payloadSections(text, "cwa-messages/v1");
    expect(sections?.map((section) => section.name)).toEqual(["system", "tools", "messages"]);
    expect(sections?.[0]?.entries[0]?.id).toBe("policy:repo-conventions");
    expect(sections?.[2]?.entries[0]).toMatchObject({ id: undefined, role: "user" });
  });

  it("returns null for another renderer, for text that is not JSON, and for another shape", () => {
    expect(payloadSections(text, "plain/v1")).toBeNull();
    expect(payloadSections("not json", "cwa-messages/v1")).toBeNull();
    expect(payloadSections('{"system":"x"}', "cwa-messages/v1")).toBeNull();
    expect(payloadSections('{"system":[{"id":"a"}]}', "cwa-messages/v1")).toBeNull();
    expect(payloadSections("[]", "cwa-message-blocks/v1")).toBeNull();
  });
});
