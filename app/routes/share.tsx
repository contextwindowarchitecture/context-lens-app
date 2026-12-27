import { ShareCard, ShareProof } from "../features/pages/ShareCard";
import { turnView } from "../features/pages/turn-view.server";
import type { RouteHandle } from "../route-handle";
import type { Route } from "./+types/share";

export const handle = { staticPage: true } satisfies RouteHandle;

// Runs at build time, once per prerendered turn.
export function loader({ params }: Route.LoaderArgs) {
  return turnView(params.scenarioId, params.turn);
}

// No data: the page was removed after its picture was taken. The error page sets the title.
export const meta: Route.MetaFunction = ({ loaderData }) =>
  loaderData
    ? [{ title: "Share image · Context Lens" }, { name: "robots", content: "noindex" }]
    : [];

/** The share image of one receipt, as a page. The build captures it and removes the page. */
export default function Share({ loaderData }: Route.ComponentProps) {
  const { scenario, turn, turnCount, tokens } = loaderData;
  return (
    <ShareCard
      label="Receipt"
      meta={`Turn ${turn.index} of ${turnCount} · ${tokens}`}
      title={scenario.title}
    >
      <ShareProof
        assemblers={loaderData.assemblers}
        turn={turn}
        agreement={loaderData.agreement}
        allAgree={loaderData.allAgree}
      />
    </ShareCard>
  );
}
