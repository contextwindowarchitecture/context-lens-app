// Helpers shared by the two Pi runners.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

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
