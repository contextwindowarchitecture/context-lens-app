// The versioned route policy and placement profile the extension freezes into every snapshot.
// A change to either one needs a new version string here.

export const SPEC = "cwa/draft";
export const TOKENIZER = "estimate-utf8/v1";
export const RENDERER = "cwa-messages/v1";
/** Covers the estimate's error and the request's JSON punctuation, which the renderer does not count. */
export const MARGIN_PERCENT = 10;

export const TOOL_RESULTS_MAX_TOKENS = 2048;

export const PRODUCERS = {
  systemPrompt: { id: "pi-system-prompt", kind: "policy" },
  tools: { id: "pi-tools", kind: "capability_policy" },
  transcript: { id: "pi-transcript", kind: "interaction" },
  toolResults: { id: "pi-tool-results", kind: "retrieval" },
};

export const ROUTE_POLICY = {
  route: "coding-agent",
  version: "context-lens-pi/v1",
  clock_skew_seconds: 0,
  producers: {
    [PRODUCERS.systemPrompt.id]: { kind: "policy", slots: ["governance.instructions"] },
    [PRODUCERS.tools.id]: { kind: "capability_policy", slots: ["governance.capabilities"] },
    [PRODUCERS.transcript.id]: {
      kind: "interaction",
      slots: ["interaction.history", "interaction.query"],
    },
    [PRODUCERS.toolResults.id]: { kind: "retrieval", slots: ["evidence.tool_results"] },
  },
  // Tool results take at most this many tokens of any payload, whatever the model's window.
  slots: { "evidence.tool_results": { max_tokens: TOOL_RESULTS_MAX_TOKENS } },
};

/**
 * Version 1: the query is the last part of the message. A trial can select it, to compare the two
 * orders on one model.
 */
const PROFILE_1 = {
  spec: SPEC,
  id: "pi-system-first",
  version: 1,
  route: ROUTE_POLICY.route,
  model_family: null,
  route_policy_version: ROUTE_POLICY.version,
  placement: [
    { slot: "governance.instructions", wrap: "system" },
    { slot: "governance.capabilities", wrap: "tools" },
    { slot: "interaction.history", wrap: "xml:history" },
    { slot: "evidence.tool_results", wrap: "xml:observation" },
    { slot: "interaction.query", wrap: "xml:query" },
  ],
  evaluation: { status: "unevaluated", suite: null, date: null, result: null, artifact: null },
};

/** Version 2: the query comes before the tool results, so a request ends with the newest result. */
const PROFILE_2 = {
  ...PROFILE_1,
  version: 2,
  placement: [
    { slot: "governance.instructions", wrap: "system" },
    { slot: "governance.capabilities", wrap: "tools" },
    { slot: "interaction.history", wrap: "xml:history" },
    { slot: "interaction.query", wrap: "xml:query" },
    { slot: "evidence.tool_results", wrap: "xml:observation" },
  ],
};

/** The profile of every recording. Only a trial can name another version. */
export const PROFILE = PROFILE_2;

const PROFILES = new Map(
  [PROFILE_1, PROFILE_2].map((profile) => [String(profile.version), profile]),
);

/** The profile with this version, given as a number or as an option's text. */
export function profileOf(version) {
  const profile = PROFILES.get(String(version));
  if (!profile) {
    throw new Error(
      `Unknown profile version ${version}. The versions are ${[...PROFILES.keys()].join(" and ")}.`,
    );
  }
  return profile;
}

export const ALLOW_LIST_VERSION = "v1";
