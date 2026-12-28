// Helpers shared by the two Pi runners.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createReplySource } from "../ledger.mjs";
import { createForwarder, forwarderFromEnv } from "../model-forwarder.mjs";
import { assertNothingPrivate } from "../private.mjs";

/**
 * Where a run's replies come from.
 *
 * `replies` answers main requests (see ledger.mjs) and `summary(body, call, request)` answers a
 * request to summarize older messages. With `mode` `--model` both ask the endpoint the
 * environment names (see model-forwarder.mjs), and each request's record gets an `upstream` entry
 * with what the endpoint answered. A request that holds the user's name, the home folder, the host
 * name or a secret from the environment is not sent. Otherwise the scenario's scripted replies
 * are used.
 */
export function replySources({ scenario, side, work, mode }) {
  const path = join(work, "replies.json");
  if (mode !== "--model") {
    return {
      replies: createReplySource({ scenario, side, path }),
      summary: () => ({ text: scenario.compactionSummary }),
    };
  }
  // The prefix names the run, so an id this run's own answers get never equals one from the ledger.
  const forwarder = createForwarder(forwarderFromEnv(), { idPrefix: `toolu_${side}_` });
  const ask = async (body, call, request) => {
    try {
      assertNothingPrivate(JSON.stringify(body), [], "A request to the model");
      const { reply, upstream } = await forwarder.ask(body, request);
      call.upstream = upstream;
      return reply;
    } catch (error) {
      call.upstream = error.upstream ?? { sent: false };
      throw error;
    }
  };
  return {
    replies: createReplySource({
      scenario,
      side,
      path,
      scripted: false,
      model: (_index, _side, body, { call, request }) => ask(body, call, request),
    }),
    summary: ask,
  };
}

/** Writes the scenario's repository: a map of relative path to file text. */
export function writeRepo(root, files) {
  for (const [path, text] of Object.entries(files)) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
    if (text.startsWith("#!")) chmodSync(target, 0o755);
  }
}

/**
 * True for a request Pi makes to summarize older messages. Such a request carries no tools and
 * its one message opens with the conversation to summarize.
 */
export function isSummaryRequest(body) {
  if ((body.tools ?? []).length > 0) return false;
  const first = body.messages?.[0]?.content;
  const text = typeof first === "string" ? first : (first?.[0]?.text ?? "");
  return text.startsWith("<conversation>") || text.startsWith("# Conversation");
}

/** The `{ package, version }` of a package installed in the folder the runner was started from. */
export function installedPackage(name) {
  const manifest = JSON.parse(
    readFileSync(join(process.cwd(), "node_modules", name, "package.json"), "utf8"),
  );
  return { package: manifest.name, version: manifest.version };
}
