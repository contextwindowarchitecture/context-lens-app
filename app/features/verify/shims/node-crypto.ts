// Stands in for `node:crypto` where the assembler is bundled for a browser worker.
// It provides the two functions the assembler imports and nothing else.
import { sha256Hex } from "./sha256";

const encoder = new TextEncoder();

class Sha256 {
  readonly #chunks: Uint8Array[] = [];

  /** Appends a string as UTF-8, or bytes as given. */
  update(data: string | Uint8Array, _encoding?: "utf8"): this {
    this.#chunks.push(typeof data === "string" ? encoder.encode(data) : data);
    return this;
  }

  digest(_format: "hex"): string {
    const [first, ...rest] = this.#chunks;
    if (first !== undefined && rest.length === 0) return sha256Hex(first);
    const all = new Uint8Array(this.#chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let offset = 0;
    for (const chunk of this.#chunks) {
      all.set(chunk, offset);
      offset += chunk.length;
    }
    return sha256Hex(all);
  }
}

export function createHash(algorithm: string): Sha256 {
  if (algorithm !== "sha256") throw new Error(`createHash: ${algorithm} is not provided`);
  return new Sha256();
}

/** The worker always passes the recorded trace id, so the assembler does not call this. */
export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}
