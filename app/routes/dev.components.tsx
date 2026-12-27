import { useEffect, useState } from "react";
import type { MetaFunction } from "react-router";
import { ProgressBar, Skeleton } from "../components/cards";
import { ErrorPanel } from "../components/panels";
import { Gallery } from "../features/dev/Gallery";
import styles from "../features/dev/gallery.module.css";
import { FIXTURE_IDS, type Fixtures } from "../features/dev/samples";
import { runFileUrl } from "../lib/paths";
import { type LoadError, loadRunFile } from "../lib/runfile/load";
import type { RunFile } from "../lib/runfile/types";

// Typed from the package: route types are generated only for routes that every build registers.
export const meta: MetaFunction = () => [{ title: "Components · Context Lens" }];

type State =
  | { status: "loading"; loaded: number }
  | { status: "invalid"; error: LoadError }
  | { status: "ready"; fixtures: Fixtures };

/** The component gallery. Registered only in a fixture build; rendered in the browser. */
export default function DevComponents() {
  const [state, setState] = useState<State>({ status: "loading", loaded: 0 });

  useEffect(() => {
    const abort = new AbortController();
    const runs: Partial<Record<string, RunFile>> = {};
    Promise.all(
      FIXTURE_IDS.map(async (id) => {
        const result = await loadRunFile(runFileUrl(id), { signal: abort.signal });
        if (!result.ok) throw result.error;
        runs[id] = result.run;
        setState((now) =>
          now.status === "loading" ? { status: "loading", loaded: now.loaded + 1 } : now,
        );
      }),
    ).then(
      () => setState({ status: "ready", fixtures: runs as Fixtures }),
      (error: LoadError | DOMException) => {
        // An aborted load belongs to an unmounted page.
        if (!abort.signal.aborted) setState({ status: "invalid", error: error as LoadError });
      },
    );
    return () => abort.abort();
  }, []);

  if (state.status === "ready") return <Gallery fixtures={state.fixtures} />;
  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Components</h1>
      {state.status === "invalid" ? (
        <ErrorPanel error={state.error} />
      ) : (
        <>
          <ProgressBar label="Loading run files" value={state.loaded / FIXTURE_IDS.length} />
          <Skeleton />
        </>
      )}
    </main>
  );
}
