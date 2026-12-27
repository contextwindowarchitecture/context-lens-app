import { createHash as nodeCreateHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ASSEMBLER_PACKAGE, ASSEMBLER_VERSION } from "../../app/features/verify/assembler-version";
import { BufferShim } from "../../app/features/verify/shims/buffer";
import { createHash } from "../../app/features/verify/shims/node-crypto";
import { sha256Hex } from "../../app/features/verify/shims/sha256";

// A small deterministic generator, so a failure names a reproducible input.
function bytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let state = seed >>> 0 || 1;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

const nodeHex = (data: Uint8Array) => nodeCreateHash("sha256").update(data).digest("hex");

describe("synchronous SHA-256", () => {
  it("matches the published test vectors", () => {
    const text = (value: string) => new TextEncoder().encode(value);
    expect(sha256Hex(text(""))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Hex(text("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex(text("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"))).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });

  it("matches Node for every length across three blocks", () => {
    for (let length = 0; length <= 193; length++) {
      const data = bytes(length, length + 7);
      expect(sha256Hex(data), `length ${length}`).toBe(nodeHex(data));
    }
  });

  it("matches Node for large inputs", () => {
    for (const length of [1000, 65_535, 65_536, 300_001]) {
      const data = bytes(length, length);
      expect(sha256Hex(data), `length ${length}`).toBe(nodeHex(data));
    }
  });

  it("matches Web Crypto on a fixture payload", async () => {
    const run = JSON.parse(readFileSync("fixtures/prompt-injection.run.json", "utf8"));
    const payload = run.turns[2].cwa.payload;
    const data = new TextEncoder().encode(payload.text);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
    const webCrypto = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    expect(sha256Hex(data)).toBe(webCrypto);
    expect(sha256Hex(data)).toBe(payload.sha256);
  });
});

describe("the node:crypto stand-in", () => {
  it("hashes strings as UTF-8 and joins chained updates", () => {
    const parts = ["snapshot ", "é ✓ 𝄞", " end"];
    const expected = nodeCreateHash("sha256").update(parts.join(""), "utf8").digest("hex");
    expect(createHash("sha256").update(parts.join(""), "utf8").digest("hex")).toBe(expected);
    const chained = createHash("sha256");
    for (const part of parts) chained.update(part, "utf8");
    expect(chained.digest("hex")).toBe(expected);
    expect(
      createHash("sha256")
        .update(new TextEncoder().encode(parts.join("")))
        .digest("hex"),
    ).toBe(expected);
  });

  it("refuses an algorithm it does not provide", () => {
    expect(() => createHash("md5")).toThrow("md5 is not provided");
  });
});

describe("the Buffer stand-in", () => {
  const samples = [
    "",
    "a",
    "ab",
    "b",
    "é",
    "z",
    "\u{10000}",
    "\uffff",
    "\ud800",
    "abc\u0000",
    "abc",
  ];

  it("orders strings by their UTF-8 bytes as Node does", () => {
    for (const a of samples) {
      for (const b of samples) {
        const expected = Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
        const actual = BufferShim.compare(BufferShim.from(a, "utf8"), BufferShim.from(b, "utf8"));
        expect(actual, JSON.stringify([a, b])).toBe(expected);
      }
    }
  });

  it("encodes and measures strings as Node does, a lone surrogate included", () => {
    for (const sample of samples) {
      expect([...BufferShim.from(sample, "utf8")]).toEqual([...Buffer.from(sample, "utf8")]);
      expect(BufferShim.byteLength(sample, "utf8")).toBe(Buffer.byteLength(sample, "utf8"));
    }
  });

  it("leaves a host's own Buffer in place", () => {
    expect(globalThis.Buffer).not.toBe(BufferShim);
  });
});

describe("the assembler version", () => {
  it("equals the pinned dependency and the installed package", () => {
    const project = JSON.parse(readFileSync("package.json", "utf8"));
    expect(project.dependencies[ASSEMBLER_PACKAGE]).toBe(ASSEMBLER_VERSION);
    const installed = JSON.parse(
      readFileSync(`node_modules/${ASSEMBLER_PACKAGE}/package.json`, "utf8"),
    );
    expect(installed.version).toBe(ASSEMBLER_VERSION);
  });

  it("is the version every fixture records for that package", () => {
    for (const id of ["crash-resume", "overflow", "prompt-injection"]) {
      const run = JSON.parse(readFileSync(`fixtures/${id}.run.json`, "utf8"));
      const local = run.assemblers.find(
        (assembler: { package?: string }) => assembler.package === ASSEMBLER_PACKAGE,
      );
      expect(local.version, id).toBe(ASSEMBLER_VERSION);
    }
  });
});
