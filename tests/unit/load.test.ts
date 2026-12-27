import { describe, expect, it } from "vitest";
import {
  fieldName,
  loadPayloadBytes,
  loadRunFile,
  MAX_RUN_FILE_BYTES,
  parseRunFile,
} from "../../app/lib/runfile/load";
import { brokenFixture, fixtureText, scenarioIds } from "./fixtures";

/** Parses text that must be rejected and returns the error. */
function rejection(text: string) {
  const result = parseRunFile(text);
  if (result.ok) throw new Error("the file was accepted");
  return result.error;
}

describe("valid files", () => {
  it.each(scenarioIds)("loads %s and freezes it", (id) => {
    const result = parseRunFile(fixtureText(id));
    if (!result.ok) throw new Error(result.error.message);
    const { run } = result;
    expect(run.scenario.id).toBe(id);
    expect(Object.isFrozen(run)).toBe(true);
    expect(Object.isFrozen(run.turns[0]?.cwa.snapshot.batches[0]?.items[0])).toBe(true);
    expect(Object.isFrozen(run.turns[0]?.cwa.trace.included)).toBe(true);
  });

  it("keeps CWA's field names", () => {
    const result = parseRunFile(fixtureText("overflow"));
    if (!result.ok) throw new Error(result.error.message);
    const { trace, snapshot } = result.run.turns[1]?.cwa ?? {};
    expect(trace?.compressed[0]).toHaveProperty("variant_id");
    expect(trace?.context).toHaveProperty("snapshot_digest");
    expect(snapshot?.budget).toHaveProperty("reserved_output");
  });
});

describe("six broken files, each rejected with a message that names the field", () => {
  it("an old version", () => {
    const error = rejection(brokenFixture("overflow", (run) => (run.version = "0.1.0")));
    expect(error).toMatchObject({ kind: "version", path: "/version" });
    expect(error.message).toBe('version: "0.1.0" is not supported. This build reads 0.2.x.');
  });

  it("a missing snapshot", () => {
    const error = rejection(brokenFixture("overflow", (run) => delete run.turns[2].cwa.snapshot));
    expect(error).toMatchObject({ kind: "wrapper", path: "/turns/2/cwa/snapshot" });
    expect(error.message).toBe("turns[2].cwa.snapshot: is missing");
  });

  it("a malformed payload hash", () => {
    const error = rejection(
      brokenFixture("overflow", (run) => (run.turns[0].cwa.payload.sha256 = "not-a-hash")),
    );
    expect(error).toMatchObject({ kind: "wrapper", path: "/turns/0/cwa/payload/sha256" });
    expect(error.message).toBe('turns[0].cwa.payload.sha256: must match pattern "^[0-9a-f]{64}$"');
  });

  it("an unknown Pi provenance", () => {
    const error = rejection(
      brokenFixture("overflow", (run) => (run.provenance.pi.kind = "imagined")),
    );
    expect(error).toMatchObject({ kind: "wrapper", path: "/provenance/pi/kind" });
    expect(error.message).toBe('provenance.pi.kind: must be one of "authored", "recorded"');
  });

  it("a compaction block without a count", () => {
    const text = brokenFixture("overflow", (run) => {
      const block = run.turns[1].pi.blocks[2];
      if (block.kind !== "compaction") throw new Error("fixture changed");
      delete block.summarizedMessages;
    });
    const error = rejection(text);
    expect(error).toMatchObject({
      kind: "wrapper",
      path: "/turns/1/pi/blocks/2/summarizedMessages",
    });
    expect(error.message).toBe("turns[1].pi.blocks[2].summarizedMessages: is missing");
  });

  it("an assembler without a commit", () => {
    const error = rejection(brokenFixture("overflow", (run) => delete run.assemblers[1].commit));
    expect(error).toMatchObject({ kind: "wrapper", path: "/assemblers/1/commit" });
    expect(error.message).toBe("assemblers[1].commit: is missing");
  });
});

describe("CWA objects are checked against CWA's own schemas", () => {
  it("rejects a snapshot with the path CWA's schema reports", () => {
    const error = rejection(
      brokenFixture("overflow", (run) => delete run.turns[1].cwa.snapshot.budget.input),
    );
    expect(error).toEqual({
      kind: "snapshot",
      path: "/turns/1/cwa/snapshot/budget/input",
      message:
        "turns[1].cwa.snapshot.budget.input: is missing (CWA snapshot schema, #/properties/budget/required)",
      cwa: { instancePath: "/budget", schemaPath: "#/properties/budget/required" },
    });
  });

  it("rejects a snapshot whose route policy breaks a referenced CWA schema", () => {
    const error = rejection(
      brokenFixture("overflow", (run) => {
        run.turns[0].cwa.snapshot.route_policy.producers["tool-runner"].kind = "wizard";
      }),
    );
    expect(error.kind).toBe("snapshot");
    expect(error.path).toBe("/turns/0/cwa/snapshot/route_policy/producers/tool-runner/kind");
    expect(error.message).toMatch(
      /^turns\[0\]\.cwa\.snapshot\.route_policy\.producers\["tool-runner"\]\.kind: must be one of /,
    );
    // The path is relative to the referenced schema, route_policy.schema.json.
    expect(error.cwa?.schemaPath).toBe(
      "#/properties/producers/additionalProperties/properties/kind/enum",
    );
  });

  it("rejects a trace with the path CWA's schema reports", () => {
    const error = rejection(
      brokenFixture("overflow", (run) => (run.turns[1].cwa.trace.excluded[0].stage = "reviewer")),
    );
    expect(error).toMatchObject({
      kind: "trace",
      path: "/turns/1/cwa/trace/excluded/0/stage",
      cwa: { instancePath: "/excluded/0/stage" },
    });
    expect(error.message).toContain('must be one of "producer", "assembler"');
    expect(error.message).toContain("CWA trace schema");
  });
});

describe("files that are not run files", () => {
  it("rejects text that is not JSON", () => {
    expect(rejection("{ not json")).toMatchObject({ kind: "json", path: "" });
  });

  it("rejects JSON that is not an object", () => {
    expect(rejection("[]")).toMatchObject({ kind: "format", path: "" });
  });

  it("rejects another format", () => {
    expect(rejection('{"format":"context-lens.index","version":"0.2.0"}')).toMatchObject({
      kind: "format",
      path: "/format",
    });
  });

  it("rejects a missing or newer version", () => {
    expect(rejection('{"format":"context-lens.run"}').message).toBe(
      "version: is missing. This build reads 0.2.x.",
    );
    expect(rejection('{"format":"context-lens.run","version":"0.3.0"}').kind).toBe("version");
    expect(rejection('{"format":"context-lens.run","version":"1.2.0"}').kind).toBe("version");
  });

  it("rejects a field the format does not define", () => {
    const error = rejection(brokenFixture("overflow", (run) => (run.turns[0].extra = true)));
    expect(error).toMatchObject({ kind: "wrapper", path: "/turns/0/extra" });
  });
});

describe("fetching", () => {
  const serve =
    (body: BodyInit | null, init?: ResponseInit): typeof fetch =>
    async () =>
      new Response(body, init);

  it("loads a file through fetch", async () => {
    const result = await loadRunFile("/runs/overflow.run.json", {
      fetch: serve(fixtureText("overflow")),
    });
    expect(result.ok && result.run.turns).toHaveLength(4);
  });

  it("reports a missing file with its status", async () => {
    const result = await loadRunFile("/runs/none.run.json", {
      fetch: serve("Not found", { status: 404 }),
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "fetch", status: 404 } });
  });

  it("reports a network failure", async () => {
    const result = await loadRunFile("/runs/overflow.run.json", {
      fetch: async () => {
        throw new TypeError("network");
      },
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "fetch" } });
  });

  it("rejects a file over the size limit before parsing it", async () => {
    const result = await loadRunFile("/runs/large.run.json", {
      fetch: serve(new Uint8Array(MAX_RUN_FILE_BYTES + 1)),
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "size" } });
  });

  it("reports the fraction received when the server states a length", async () => {
    const text = fixtureText("overflow");
    const length = String(new TextEncoder().encode(text).byteLength);
    const fractions: (number | null)[] = [];
    const result = await loadRunFile("/runs/overflow.run.json", {
      fetch: serve(text, { headers: { "content-length": length } }),
      onProgress: (fraction) => fractions.push(fraction),
    });
    expect(result.ok).toBe(true);
    expect(fractions[0]).toBe(0);
    expect(fractions.at(-1)).toBe(1);
    expect(fractions.every((f, i) => f !== null && f >= (fractions[i - 1] ?? 0))).toBe(true);
  });

  it("reports progress without a fraction when the length is missing or the body is encoded", async () => {
    for (const headers of [{}, { "content-length": "10", "content-encoding": "gzip" }]) {
      const fractions: (number | null)[] = [];
      const result = await loadRunFile("/runs/overflow.run.json", {
        fetch: serve(fixtureText("overflow"), { headers }),
        onProgress: (fraction) => fractions.push(fraction),
      });
      expect(result.ok).toBe(true);
      expect(fractions).toEqual([null]);
    }
  });

  it("stops reading a body that passes the size limit", async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(256 * 1024));
      },
    });
    const result = await loadRunFile("/runs/endless.run.json", { fetch: serve(endless) });
    expect(result).toMatchObject({ ok: false, error: { kind: "size" } });
    expect(pulled).toBeLessThan(16);
  });

  it("rejects bytes that are not UTF-8", async () => {
    const result = await loadRunFile("/runs/binary.run.json", {
      fetch: serve(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])),
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "encoding" } });
  });

  it("rejects when the caller aborts", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      loadRunFile("/runs/overflow.run.json", {
        signal: controller.signal,
        fetch: async (_url, init) => {
          init?.signal?.throwIfAborted();
          return new Response("{}");
        },
      }),
    ).rejects.toThrow();
  });
});

describe("fieldName", () => {
  it("writes a JSON Pointer in dotted form", () => {
    expect(fieldName("")).toBe("file");
    expect(fieldName("/turns/0/cwa/payload/sha256")).toBe("turns[0].cwa.payload.sha256");
    expect(fieldName("/route_policy/slots/evidence.tool_results/a~1b")).toBe(
      'route_policy.slots["evidence.tool_results"]["a/b"]',
    );
  });
});

describe("loadPayloadBytes", () => {
  const base = "https://lens.example/runs/big.run.json";
  const stored = new TextEncoder().encode("payload bytes é");
  const linked = (href: string) => ({
    encoding: "utf-8" as const,
    bytes: stored.byteLength,
    sha256: "0".repeat(64),
    href,
  });
  const serveAt =
    (seen: string[], body: BodyInit | null = stored, init?: ResponseInit): typeof fetch =>
    async (input) => {
      seen.push(String(input));
      return new Response(body, init);
    };

  it("encodes payload.text as UTF-8 without fetching", async () => {
    const seen: string[] = [];
    const result = await loadPayloadBytes(
      { encoding: "utf-8", bytes: 3, sha256: "0".repeat(64), text: "é!" },
      base,
      { fetch: serveAt(seen) },
    );
    expect(result).toEqual({ ok: true, bytes: new Uint8Array([0xc3, 0xa9, 0x21]) });
    expect(seen).toEqual([]);
  });

  it("fetches a relative href against the run file's URL", async () => {
    const seen: string[] = [];
    const result = await loadPayloadBytes(linked("payloads/big-3.txt"), base, {
      fetch: serveAt(seen),
    });
    expect(result).toEqual({ ok: true, bytes: stored });
    expect(seen).toEqual(["https://lens.example/runs/payloads/big-3.txt"]);
  });

  it.each([
    "https://other.example/p.txt",
    "//other.example/p.txt",
    "\\\\other.example\\p.txt",
    "/\\other.example/p.txt",
    "javascript:alert(1)",
    "data:text/plain,x",
  ])("refuses %s without fetching", async (href) => {
    const seen: string[] = [];
    const result = await loadPayloadBytes(linked(href), base, { fetch: serveAt(seen) });
    expect(result).toEqual({
      ok: false,
      message: "payload.href: must be a relative URL on this origin",
    });
    expect(seen).toEqual([]);
  });

  it("reports a missing file, a file of another length, and a network failure", async () => {
    const missing = await loadPayloadBytes(linked("p.txt"), base, {
      fetch: serveAt([], "Not found", { status: 404 }),
    });
    expect(missing).toEqual({ ok: false, message: "payload.href: the server answered 404" });

    const longer = await loadPayloadBytes(linked("p.txt"), base, {
      fetch: serveAt([], new Uint8Array(stored.byteLength + 1)),
    });
    expect(longer.ok).toBe(false);
    expect(!longer.ok && longer.message).toContain("is not 16 bytes long");

    const failed = await loadPayloadBytes(linked("p.txt"), base, {
      fetch: async () => {
        throw new TypeError("network");
      },
    });
    expect(failed).toEqual({ ok: false, message: "payload.href: could not be fetched" });
  });
});
