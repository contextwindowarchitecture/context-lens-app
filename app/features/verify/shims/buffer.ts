// The three `Buffer` functions the assembler calls, over `Uint8Array`. Importing this module
// defines `globalThis.Buffer` when the host has none.

const encoder = new TextEncoder();

export const BufferShim = {
  /** The UTF-8 bytes of `text`. A lone surrogate becomes U+FFFD, as in Node. */
  from(text: string, _encoding: "utf8"): Uint8Array {
    return encoder.encode(text);
  },
  byteLength(text: string, _encoding: "utf8"): number {
    return encoder.encode(text).length;
  },
  /** Orders two byte sequences as unsigned bytes, a shorter prefix first: -1, 0 or 1. */
  compare(a: Uint8Array, b: Uint8Array): -1 | 0 | 1 {
    const shared = Math.min(a.length, b.length);
    for (let i = 0; i < shared; i++) {
      const difference = (a[i] as number) - (b[i] as number);
      if (difference !== 0) return difference < 0 ? -1 : 1;
    }
    return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
  },
};

const host = globalThis as { Buffer?: unknown };
host.Buffer ??= BufferShim;
