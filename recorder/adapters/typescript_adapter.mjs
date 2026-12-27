#!/usr/bin/env node
// Adapter from the TypeScript assembler to the protocol the four assemblers share.
// Usage: node typescript_adapter.mjs <path to the assembler's dist/index.js> < snapshot.json
// Exit 0 with {"payload": base64 or null, "trace": {...}} when assembled or refused; exit 2 when
// the snapshot is rejected before assembly; exit 3 for a tokenizer or renderer it does not provide.
import { pathToFileURL } from "node:url";

const { assemble, SnapshotRejectedError, UnsupportedComponentError } = await import(
  pathToFileURL(process.argv[2]).href
);

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
let value;
try {
  // fatal: an invalid UTF-8 byte is a malformed snapshot.
  value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
} catch (error) {
  console.error(`not a JSON document: ${error.message}`);
  process.exit(2);
}
try {
  const { payload, trace } = assemble(value);
  process.stdout.write(
    JSON.stringify({ payload: payload ? Buffer.from(payload).toString("base64") : null, trace }),
  );
} catch (error) {
  if (error instanceof SnapshotRejectedError) {
    console.error(error.problems.join("; "));
    process.exit(2);
  }
  if (error instanceof UnsupportedComponentError) {
    console.error(error.message);
    process.exit(3);
  }
  throw error;
}
