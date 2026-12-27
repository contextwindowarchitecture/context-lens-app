// Loads a run file: fetch, decode, parse, check the version, validate the wrapper, then validate each
// turn's snapshot and trace against CWA's schemas. This module is the only one that parses JSON.
import {
  type SchemaIssue,
  type Validator,
  validateRunFile,
  validateSnapshot,
  validateTrace,
} from "./generated/validators.js";
import type { Payload, RunFile } from "./types";

export const RUN_FILE_FORMAT = "context-lens.run";
/** The major.minor this build reads. */
export const SUPPORTED_VERSION = "0.2";
/** Largest file the loader accepts, in bytes. */
export const MAX_RUN_FILE_BYTES = 2 * 1024 * 1024;

export type LoadErrorKind =
  | "fetch" // the file could not be fetched
  | "size" // larger than MAX_RUN_FILE_BYTES
  | "encoding" // not UTF-8
  | "json" // not JSON
  | "format" // not a Context Lens run file
  | "version" // a major.minor this build does not read
  | "wrapper" // fails schema/run-file.schema.json
  | "snapshot" // a turn's snapshot fails CWA's snapshot schema
  | "trace"; // a turn's trace fails CWA's trace schema

export interface LoadError {
  readonly kind: LoadErrorKind;
  /** JSON Pointer to the field inside the run file. Empty for the file as a whole. */
  readonly path: string;
  /** Starts with the field in dotted form: "turns[0].cwa.payload.sha256: ...". */
  readonly message: string;
  /** HTTP status, for kind "fetch" when a response arrived. */
  readonly status?: number;
  /** For kinds "snapshot" and "trace": what CWA's schema reported, relative to the CWA object. */
  readonly cwa?: { readonly instancePath: string; readonly schemaPath: string };
}

export type LoadResult =
  { readonly ok: true; readonly run: RunFile } | { readonly ok: false; readonly error: LoadError };

const fail = (error: LoadError): LoadResult => ({ ok: false, error });

/** "/turns/0/cwa/payload/sha256" becomes "turns[0].cwa.payload.sha256". */
export function fieldName(pointer: string): string {
  let name = "";
  for (const raw of pointer.split("/").slice(1)) {
    const token = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    if (/^\d+$/.test(token)) name += `[${token}]`;
    else if (/^[A-Za-z_$][\w$]*$/.test(token)) name += name ? `.${token}` : token;
    else name += `[${JSON.stringify(token)}]`;
  }
  return name || "file";
}

const escapeToken = (token: string) => token.replaceAll("~", "~0").replaceAll("/", "~1");
const quote = (value: unknown) => JSON.stringify(value) ?? String(value);
// Keywords that only report that a subschema failed; the subschema's own issue names the field.
const applicators = new Set(["anyOf", "oneOf", "allOf", "if", "not", "$ref"]);

/** The pointer an issue is about: for a missing or unexpected property, the property itself. */
function issuePointer(issue: SchemaIssue): string {
  const { missingProperty, additionalProperty, propertyName } = issue.params;
  const property = missingProperty ?? additionalProperty ?? propertyName;
  return typeof property === "string"
    ? `${issue.instancePath}/${escapeToken(property)}`
    : issue.instancePath;
}

function issueText(issue: SchemaIssue): string {
  switch (issue.keyword) {
    case "required":
      return "is missing";
    case "additionalProperties":
      return "is not a field this format defines";
    case "enum":
      return `must be one of ${(issue.params.allowedValues as unknown[]).map(quote).join(", ")}`;
    case "const":
      return `must be ${quote(issue.params.allowedValue)}`;
    default:
      return issue.message ?? `fails "${issue.keyword}"`;
  }
}

/** The most specific issue: the deepest pointer, preferring keywords that name a field. First wins a tie. */
function primaryIssue(issues: readonly SchemaIssue[]): { issue: SchemaIssue; pointer: string } {
  let best: { issue: SchemaIssue; pointer: string; rank: number } | undefined;
  for (const issue of issues) {
    const pointer = issuePointer(issue);
    const rank = pointer.split("/").length * 2 + (applicators.has(issue.keyword) ? 0 : 1);
    if (!best || rank > best.rank) best = { issue, pointer, rank };
  }
  if (!best) throw new Error("A validator failed without reporting an issue");
  return best;
}

/** Runs one validator. Returns the failure as a LoadError, with `prefix` as the object's place in the run file. */
function check(
  validate: Validator,
  data: unknown,
  kind: "wrapper" | "snapshot" | "trace",
  prefix: string,
): LoadError | undefined {
  if (validate(data)) return undefined;
  const { issue, pointer } = primaryIssue(validate.errors ?? []);
  const path = prefix + pointer;
  if (kind === "wrapper") return { kind, path, message: `${fieldName(path)}: ${issueText(issue)}` };
  return {
    kind,
    path,
    message: `${fieldName(path)}: ${issueText(issue)} (CWA ${kind} schema, ${issue.schemaPath})`,
    cwa: { instancePath: issue.instancePath, schemaPath: issue.schemaPath },
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Parses and validates the text of a run file. The returned run is frozen. */
export function parseRunFile(text: string): LoadResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return fail({
      kind: "json",
      path: "",
      message: `file: is not JSON (${(error as Error).message})`,
    });
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return fail({ kind: "format", path: "", message: "file: must be a JSON object" });
  }
  const { format, version } = data as Record<string, unknown>;
  if (format !== RUN_FILE_FORMAT) {
    return fail({
      kind: "format",
      path: "/format",
      message: `format: must be ${quote(RUN_FILE_FORMAT)}`,
    });
  }
  // The version is checked before the schema, so an old file is reported as old.
  const parts = typeof version === "string" ? /^(\d+)\.(\d+)\.\d+$/.exec(version) : null;
  if (!parts || `${parts[1]}.${parts[2]}` !== SUPPORTED_VERSION) {
    const found =
      version === undefined ? "is missing" : `${quote(version).slice(0, 40)} is not supported`;
    return fail({
      kind: "version",
      path: "/version",
      message: `version: ${found}. This build reads ${SUPPORTED_VERSION}.x.`,
    });
  }
  const wrapperError = check(validateRunFile, data, "wrapper", "");
  if (wrapperError) return fail(wrapperError);

  const run = data as RunFile;
  for (const [index, turn] of run.turns.entries()) {
    const error =
      check(validateSnapshot, turn.cwa.snapshot, "snapshot", `/turns/${index}/cwa/snapshot`) ??
      check(validateTrace, turn.cwa.trace, "trace", `/turns/${index}/cwa/trace`);
    if (error) return fail(error);
  }
  return { ok: true, run: deepFreeze(run) };
}

export interface LoadOptions {
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
  /**
   * Called as the file downloads with the fraction received, 0 to 1. Called with null once when
   * the server states no usable length, so the caller can show progress without a fraction.
   */
  readonly onProgress?: (fraction: number | null) => void;
}

/**
 * The response body, read in chunks so progress can be reported. Stops reading once more than
 * `limit` bytes arrived and returns what it has; the caller rejects the oversized result.
 */
async function readBody(
  response: Response,
  limit: number,
  onProgress?: (fraction: number | null) => void,
): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(await response.arrayBuffer());

  // Content-Length counts encoded bytes, so it measures the body only when nothing is encoded.
  const declared = Number(response.headers.get("content-length"));
  const total =
    !response.headers.get("content-encoding") && Number.isFinite(declared) && declared > 0
      ? declared
      : null;
  onProgress?.(total === null ? null : 0);

  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    if (total !== null) onProgress?.(Math.min(received / total, 1));
    if (received > limit) {
      await reader.cancel();
      break;
    }
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Fetches a run file and parses it. Rejects only when `signal` aborts; every other failure is a result. */
export async function loadRunFile(url: string, options: LoadOptions = {}): Promise<LoadResult> {
  const { fetch: fetchFile = fetch, signal, onProgress } = options;
  let response: Response;
  let bytes: Uint8Array;
  try {
    response = await fetchFile(url, signal ? { signal } : {});
    if (!response.ok) {
      return fail({
        kind: "fetch",
        path: "",
        status: response.status,
        message: `file: the server answered ${response.status}`,
      });
    }
    bytes = await readBody(response, MAX_RUN_FILE_BYTES, onProgress);
  } catch (error) {
    if (signal?.aborted) throw error;
    return fail({ kind: "fetch", path: "", message: "file: could not be fetched" });
  }
  if (bytes.byteLength > MAX_RUN_FILE_BYTES) {
    return fail({
      kind: "size",
      path: "",
      message: `file: is larger than the limit of ${MAX_RUN_FILE_BYTES} bytes`,
    });
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail({ kind: "encoding", path: "", message: "file: is not valid UTF-8" });
  }
  return parseRunFile(text);
}

export type PayloadBytesResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly message: string };

/**
 * The stored payload's bytes: `payload.text` as UTF-8, or the file `payload.href` names.
 * `href` must be a relative URL that resolves to the origin of `base`, the run file's own URL,
 * and the file must be exactly `payload.bytes` long. Rejects only when `signal` aborts.
 */
export async function loadPayloadBytes(
  payload: Payload,
  base: string,
  options: Pick<LoadOptions, "fetch" | "signal"> = {},
): Promise<PayloadBytesResult> {
  if (payload.text !== undefined)
    return { ok: true, bytes: new TextEncoder().encode(payload.text) };
  const { href } = payload;
  if (href === undefined) return { ok: false, message: "payload: has neither text nor href" };

  const baseUrl = new URL(base);
  let target: URL | undefined;
  // A scheme, a leading "//" or a backslash would let the value name another origin.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^\s*[/\\]{2}/.test(href) && !href.includes("\\")) {
    try {
      target = new URL(href, baseUrl);
    } catch {
      target = undefined;
    }
  }
  if (!target || target.origin !== baseUrl.origin) {
    return { ok: false, message: "payload.href: must be a relative URL on this origin" };
  }

  const { fetch: fetchFile = fetch, signal } = options;
  try {
    const response = await fetchFile(target.href, signal ? { signal } : {});
    if (!response.ok) {
      return { ok: false, message: `payload.href: the server answered ${response.status}` };
    }
    const bytes = await readBody(response, payload.bytes);
    if (bytes.byteLength !== payload.bytes) {
      return {
        ok: false,
        message: `payload.href: the file is not ${payload.bytes} bytes long, as payload.bytes states`,
      };
    }
    return { ok: true, bytes };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { ok: false, message: "payload.href: could not be fetched" };
  }
}
