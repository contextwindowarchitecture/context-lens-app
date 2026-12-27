// The run view's effects: loading the file, the address, the playback timer, verification and
// keyboard shortcuts. Each hook connects the reducer to one part of the browser.
import {
  type Dispatch,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import { tokenMs, tokenPx } from "../../components/token-value";
import { runFileUrl } from "../../lib/paths";
import { type LoadError, loadPayloadBytes, loadRunFile } from "../../lib/runfile/load";
import type { RunFile, Turn } from "../../lib/runfile/types";
import { type Assembler, createAssembler } from "../verify/assemble-client";
import { type VerifyDependencies, verifyTurn } from "../verify/verify";
import type { RunViewAction, RunViewState } from "./reducer";
import { parseUrlState, urlSearch } from "./url-state";

export type RunFileState =
  /** `progress` is the fraction downloaded, or null while the total is unknown. */
  | { status: "loading"; progress: number | null }
  | { status: "ready"; run: RunFile; url: string }
  | { status: "invalid"; error: LoadError }
  | { status: "not-found" };

/**
 * True while the window is narrower than `--cl-size-breakpoint-narrow`. The run view is not shown
 * below that width. Follows the window as it is resized or turned.
 */
export function useNarrowScreen(): boolean {
  const query = useMemo(
    () => window.matchMedia(`(width < ${tokenPx("--cl-size-breakpoint-narrow", 768)}px)`),
    [],
  );
  const subscribe = useCallback(
    (notify: () => void) => {
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => query.matches);
}

/** A scenario id as the run-file schema defines it. Anything else names no run file. */
const SCENARIO_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Loads the run file of a scenario. `reload` fetches it again. */
export function useRunFile(scenarioId: string): [RunFileState, () => void] {
  const [state, setState] = useState<RunFileState>({ status: "loading", progress: null });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the load on reload
  useEffect(() => {
    if (!SCENARIO_ID.test(scenarioId)) {
      setState({ status: "not-found" });
      return;
    }
    const controller = new AbortController();
    const url = new URL(runFileUrl(scenarioId), window.location.href).href;
    setState({ status: "loading", progress: null });
    loadRunFile(url, {
      signal: controller.signal,
      onProgress: (progress) => setState({ status: "loading", progress }),
    })
      .then((result) => {
        if (result.ok) setState({ status: "ready", run: result.run, url });
        else if (result.error.kind === "fetch" && result.error.status === 404) {
          setState({ status: "not-found" });
        } else setState({ status: "invalid", error: result.error });
      })
      // The only rejection is the abort below.
      .catch(() => {});
    return () => controller.abort();
  }, [scenarioId, attempt]);

  return [state, useCallback(() => setAttempt((now) => now + 1), [])];
}

/**
 * Keeps the address and the state in step. A change of state writes the address; Back and Forward
 * write the state. The initial state is read from the address by the caller.
 */
export function useUrlState(run: RunFile, state: RunViewState, dispatch: Dispatch<RunViewAction>) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  // The search the address has, or will have once the navigations already requested arrive. The
  // router reports a navigation a render later, so `location.search` alone can be one step behind.
  const address = useRef(location.search);
  // The last location read into the state. The first one was read by the caller.
  const read = useRef(location);
  // True after Back or Forward: the next write corrects the entry in place and adds none.
  const correcting = useRef(false);

  const wanted = urlSearch(state, run);
  const { history } = state;
  useEffect(() => {
    // Back or Forward: the address leads. The state follows on the next render.
    if (navigationType === "POP" && read.current !== location) {
      read.current = location;
      address.current = location.search;
      correcting.current = true;
      dispatch({ type: "url/sync", ...parseUrlState(new URLSearchParams(location.search), run) });
      return;
    }
    if (wanted === address.current) return;
    address.current = wanted;
    const replace = history === "replace" || correcting.current;
    correcting.current = false;
    navigate({ search: wanted }, { replace, preventScrollReset: true });
  }, [location, navigationType, wanted, history, run, dispatch, navigate]);
}

/** Sends one tick per playback interval while playing. A change of speed keeps playing. */
export function usePlayer(playing: boolean, speed: number, dispatch: Dispatch<RunViewAction>) {
  useEffect(() => {
    if (!playing) return;
    const interval = tokenMs("--cl-motion-playback-tick", 1800) / speed;
    const timer = window.setInterval(() => dispatch({ type: "tick" }), interval);
    return () => window.clearInterval(timer);
  }, [playing, speed, dispatch]);
}

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * Runs a verification each time the state asks for one, and stops it when the turn changes.
 * The worker is created on the first verification and reused; a failed worker is replaced.
 */
export function useVerification(
  run: RunFile,
  runUrl: string,
  turn: Turn,
  state: RunViewState,
  dispatch: Dispatch<RunViewAction>,
) {
  const assembler = useRef<Assembler | null>(null);
  useEffect(() => () => assembler.current?.dispose(), []);

  const request = state.verifyRequest;
  const running = state.verify.phase === "running";
  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    const dependencies: VerifyDependencies = {
      payloadBytes: async ({ cwa }) => {
        if (cwa.payload === null) throw new Error("no payload");
        const result = await loadPayloadBytes(cwa.payload, runUrl, { signal: controller.signal });
        if (!result.ok) throw new Error(result.message);
        return result.bytes;
      },
      hash: async (bytes) => hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource)),
      assemble: async (snapshot, traceId) => {
        assembler.current ??= createAssembler();
        try {
          return await assembler.current.assemble(snapshot, traceId);
        } catch (error) {
          // The next verification starts a new worker.
          assembler.current = null;
          throw error;
        }
      },
      sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
      // Zero under reduced motion: the token is 0ms there.
      minStepMs: tokenMs("--cl-motion-verify-step", 380),
    };
    verifyTurn(
      run,
      turn,
      dependencies,
      (next) => dispatch({ type: "verify/state", request, state: next }),
      controller.signal,
    )
      // Every failure of a check is reported through the state. What is left is the abort.
      .catch(() => {});
    return () => controller.abort();
  }, [request, running, run, runUrl, turn, dispatch]);
}

const FIELDS = "input, textarea, select, [contenteditable]";
/** Where the arrow keys already mean something. */
const ARROW_OWNERS = `${FIELDS}, [role="tablist"], [role="separator"]`;
/** Where Space already activates the element in focus. */
const SPACE_OWNERS = `${FIELDS}, button, a[href], summary, [role="tab"], [role="separator"]`;

/**
 * Left and Right step through turns, Space plays or pauses, V verifies, Escape clears the
 * selection. A shortcut is ignored while a modifier key is held or a field has the focus.
 *
 * The listener is attached in a layout effect, in the same task that puts the view on screen. A
 * passive effect runs about a frame later, and a key pressed in between was lost.
 */
export function useShortcuts(dispatch: Dispatch<RunViewAction>) {
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const inside = (selector: string) => target?.closest(selector) != null;
      if (inside(FIELDS) && event.key !== "Escape") return;

      switch (event.key) {
        case "ArrowLeft":
        case "ArrowRight":
          if (inside(ARROW_OWNERS)) return;
          dispatch({ type: "turn/step", delta: event.key === "ArrowLeft" ? -1 : 1 });
          break;
        case " ":
          if (inside(SPACE_OWNERS)) return;
          dispatch({ type: "play/toggle" });
          break;
        case "v":
        case "V":
          if (event.shiftKey) return;
          dispatch({ type: "verify/start" });
          break;
        case "Escape":
          dispatch({ type: "item/select", id: null });
          return;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatch]);
}

export type PayloadText =
  { status: "ready"; text: string } | { status: "loading" } | { status: "failed"; message: string };

/** The payload as text for display: `payload.text`, or the file `payload.href` names, fetched once. */
export function usePayloadText(turn: Turn, runUrl: string): PayloadText | null {
  const { payload } = turn.cwa;
  const [fetched, setFetched] = useState<PayloadText>({ status: "loading" });
  const linked = payload !== null && payload.text === undefined;

  useEffect(() => {
    if (!linked || payload === null) return;
    const controller = new AbortController();
    setFetched({ status: "loading" });
    loadPayloadBytes(payload, runUrl, { signal: controller.signal })
      .then((result) => {
        if (!result.ok) return setFetched({ status: "failed", message: result.message });
        try {
          const text = new TextDecoder("utf-8", { fatal: true }).decode(result.bytes);
          setFetched({ status: "ready", text });
        } catch {
          setFetched({ status: "failed", message: "payload.href: the file is not valid UTF-8" });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [linked, payload, runUrl]);

  if (payload === null) return null;
  return payload.text === undefined ? fetched : { status: "ready", text: payload.text };
}
