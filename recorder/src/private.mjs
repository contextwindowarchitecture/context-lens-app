// The check that keeps a machine's own details out of a run file and out of a request to a model.
import { hostname, userInfo } from "node:os";

/**
 * Fails when a text holds anything that identifies the machine it was made on: the user's name,
 * the home folder, the host name, or the value of an environment variable whose name says it is
 * a secret. `what` names the text in the error.
 */
export function assertNothingPrivate(text, extra = [], what = "The recording") {
  const user = userInfo();
  const host = hostname();
  const needles = [user.username, user.homedir, host, host.split(".")[0], ...extra].filter(
    (needle) => typeof needle === "string" && needle.length >= 3,
  );
  for (const [name, value] of Object.entries(process.env)) {
    if (/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(name) && value && value.length >= 8)
      needles.push(value);
  }
  for (const needle of needles) {
    if (text.includes(needle)) {
      throw new Error(
        `${what} contains a private value (${needle.length} characters, starting "${needle.slice(0, 2)}…").`,
      );
    }
  }
}
