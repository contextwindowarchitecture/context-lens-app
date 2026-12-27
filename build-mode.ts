// Which run files a build reads, chosen by the CONTEXT_LENS_RUNS environment variable.
//
// unset       Production. Run files come from public/runs and must be recorded.
// "fixtures"  Development and tests. Run files come from fixtures/, the output goes to
//             build-fixtures/, and the /dev/components route exists. Never deployed.
export const fixtureMode = process.env.CONTEXT_LENS_RUNS === "fixtures";

/** The directory the build writes to. */
export const buildDirectory = fixtureMode ? "build-fixtures" : "build";
