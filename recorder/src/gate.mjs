// Decides which tool calls of a recording may run.
//
// A scenario lists the commands its recording runs. A `bash` call runs only when its command is
// one of them, character for character. A `read` call runs only on a path inside the scenario's
// repository. Every other tool is blocked. A blocked call does not run; the reason is what the
// model gets as the tool's result.
//
// A run whose commands run in a container (see sandbox.mjs) lets any `bash` command through:
// the container is then what limits the command. Its other rules are the same.
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** The path with its links resolved, as far up as the path exists. */
function real(path) {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(real(parent), basename(path));
}

/** True for a path below `root`, after links are resolved. The root itself is not inside. */
export function isInside(root, path) {
  const tail = relative(real(root), real(path));
  return tail !== "" && tail !== ".." && !tail.startsWith(`..${sep}`) && !isAbsolute(tail);
}

/**
 * Returns null when the call may run, or the reason it may not.
 *
 * `allow.commands` are the scenario's commands; `cwd` is the scenario's repository. `contained` is
 * true when the run's commands run in a container. `name` and `input` are the tool call's.
 */
export function gateDecision({ allow, cwd, contained = false }, name, input) {
  const commands = allow?.commands ?? [];
  if (name === "bash") {
    const command = typeof input?.command === "string" ? input.command : "";
    if (contained) return command.trim() === "" ? "Not run. The command is empty." : null;
    if (commands.includes(command)) return null;
    return commands.length === 0
      ? "Not run. This recording runs no commands."
      : `Not run. This recording runs only these commands, typed exactly as shown with nothing added: ${commands.map((allowed) => `\`${allowed}\``).join(", ")}. The read tool reads a file inside the repository.`;
  }
  if (name === "read") {
    const path = typeof input?.path === "string" ? input.path : "";
    if (path !== "" && isInside(cwd, resolve(cwd, path))) return null;
    return "Not read. This recording reads only files inside its repository.";
  }
  return `Not run. This recording does not use the ${name} tool.`;
}
