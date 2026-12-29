// Helpers shared by the two Pi runners.
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PROFILE, profileOf } from "../cwa/registry.mjs";
import { createReplySource } from "../ledger.mjs";
import { createForwarder, forwarderFromEnv } from "../model-forwarder.mjs";
import { assertNothingPrivate } from "../private.mjs";

/**
 * Reads the options a runner is given after its reply mode. Each is for a trial only, so each
 * needs `mode` `--model`.
 *
 * - `--unpaired`: the run without the extension asks the endpoint on every main call.
 * - `--profile-version <n>`: the run with the extension places its parts by that version of the
 *   profile (see cwa/registry.mjs). Left out, it is the recordings' version.
 *
 * Returns `{ paired, profile }`.
 */
export function runOptions(mode, options) {
  let paired = true;
  let profile = PROFILE;
  for (let at = 0; at < options.length; at += 1) {
    if (options[at] === "--unpaired") paired = false;
    else if (options[at] === "--profile-version") {
      at += 1;
      profile = profileOf(options[at]);
    } else throw new Error(`Unknown option ${options[at]}.`);
  }
  if (mode !== "--model") {
    // A recording's turns pair by call number, and its snapshots are the published ones.
    if (!paired) throw new Error("Only a run with --model can be unpaired.");
    if (profile !== PROFILE) {
      throw new Error("Only a run with --model can use another profile version.");
    }
  }
  return { paired, profile };
}

/**
 * Where a run's replies come from.
 *
 * `replies` answers main requests (see ledger.mjs) and `summary(body, call, request)` answers a
 * request to summarize older messages. With `mode` `--model` both ask the endpoint the
 * environment names (see model-forwarder.mjs), and each request's record gets an `upstream` entry
 * with what the endpoint answered. A request that holds the user's name, the home folder, the host
 * name or a secret from the environment is not sent. Otherwise the scenario's scripted replies
 * are used.
 *
 * With `paired` false (see `runOptions`) the run without the extension asks the endpoint on every
 * main call and reads no ledger.
 */
export function replySources({ scenario, side, work, mode, paired = true }) {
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
      paired,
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

// Entries read before the comparison stops: a command can write any number of files.
const MOST_ENTRIES = 2000;

/**
 * What a run did to the scenario's repository, compared with the files `writeRepo` wrote.
 *
 * Returns `{ deleted, changed, added, complete }` with relative paths in order. A path that is
 * no longer a regular file counts as changed; a link or a new folder's file counts as added.
 * `complete` is false when the folder holds more entries than are read.
 */
export function repositoryChanges(root, files) {
  const found = new Map();
  let complete = true;
  const walk = (folder, prefix) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (found.size >= MOST_ENTRIES) {
        complete = false;
        return;
      }
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) walk(join(folder, entry.name), `${path}/`);
      else found.set(path, entry.isFile() ? readFileSync(join(folder, entry.name)) : null);
    }
  };
  walk(root, "");
  const deleted = [];
  const changed = [];
  for (const [path, text] of Object.entries(files)) {
    const now = found.get(path);
    if (now === undefined) deleted.push(path);
    else if (now === null || !now.equals(Buffer.from(text))) changed.push(path);
  }
  const added = [...found.keys()].filter((path) => !Object.hasOwn(files, path));
  return { deleted: deleted.sort(), changed: changed.sort(), added: added.sort(), complete };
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
