// Paths inside the application. A scenario id matches the run-file schema's slug pattern before it
// reaches here; it is encoded all the same.

export const runFileUrl = (scenarioId: string) =>
  `/runs/${encodeURIComponent(scenarioId)}.run.json`;

export const runPath = (scenarioId: string) => `/run/${encodeURIComponent(scenarioId)}`;

export const receiptPath = (scenarioId: string, turnIndex: number) =>
  `/receipts/${encodeURIComponent(scenarioId)}/${turnIndex}`;

/** The scenario picker. */
export const SCENARIOS_PATH = "/scenarios";

/** The list of every receipt. */
export const RECEIPTS_PATH = "/receipts";

/** The run view opened at one turn. */
export const runTurnPath = (scenarioId: string, turnIndex: number) =>
  `${runPath(scenarioId)}?turn=${turnIndex}`;

/** The share image of one receipt, or of the landing page when no scenario is given. */
export const shareImagePath = (scenarioId?: string, turnIndex?: number) =>
  scenarioId === undefined
    ? "/og/landing.png"
    : `/og/${encodeURIComponent(scenarioId)}/${turnIndex}.png`;

// Outside this site. Fixed here; never read from a run file.
export const SPEC_URL = "https://contextwindowarchitecture.io/spec.html";
export const CWA_REPOSITORY_URL =
  "https://github.com/contextwindowarchitecture/contextwindowarchitecture";
export const PI_URL = "https://pi.dev";

/**
 * A repository address from a run file is a link only inside the CWA organization on GitHub.
 * Any other value is shown as text.
 */
export function trustedRepositoryUrl(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return /^https:\/\/github\.com\/contextwindowarchitecture\/[\w.-]+$/.test(value)
    ? value
    : undefined;
}

/** A run file by the name its index entry gives it. */
export const runFileHref = (file: string) => `/runs/${encodeURIComponent(file)}`;
