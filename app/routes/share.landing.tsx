import { landingData } from "../features/pages/landing.server";
import styles from "../features/pages/pages.module.css";
import { ShareCard, ShareProof } from "../features/pages/ShareCard";
import type { RouteHandle } from "../route-handle";
import type { Route } from "./+types/share.landing";

export const handle = { staticPage: true } satisfies RouteHandle;

// Runs at build time.
export function loader() {
  return { hero: landingData().hero };
}

// No data: the page was removed after its picture was taken. The error page sets the title.
export const meta: Route.MetaFunction = ({ loaderData }) =>
  loaderData
    ? [{ title: "Share image · Context Lens" }, { name: "robots", content: "noindex" }]
    : [];

/** The landing page's share image, as a page. The build captures it and removes the page. */
export default function ShareLanding({ loaderData }: Route.ComponentProps) {
  const { hero } = loaderData;
  return (
    <ShareCard meta="Flight recorder for AI agent context" title="See exactly what your agent saw.">
      {hero ? (
        <ShareProof
          assemblers={hero.assemblers}
          turn={hero.turn}
          agreement={hero.agreement}
          allAgree={hero.allAgree}
        />
      ) : (
        <p className={styles.shareMeta}>Deterministic · Explainable · Safe by default</p>
      )}
    </ShareCard>
  );
}
