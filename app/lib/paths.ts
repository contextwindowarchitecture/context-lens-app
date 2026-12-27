// Paths inside the application. A scenario id matches the run-file schema's slug pattern before it
// reaches here; it is encoded all the same.

export const runFileUrl = (scenarioId: string) =>
  `/runs/${encodeURIComponent(scenarioId)}.run.json`;

export const runPath = (scenarioId: string) => `/run/${encodeURIComponent(scenarioId)}`;

export const receiptPath = (scenarioId: string, turnIndex: number) =>
  `/receipts/${encodeURIComponent(scenarioId)}/${turnIndex}`;

/** The scenario picker. */
export const SCENARIOS_PATH = "/scenarios";
