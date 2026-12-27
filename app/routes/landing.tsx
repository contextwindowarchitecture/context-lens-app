import type { Route } from "./+types/landing";

export const meta: Route.MetaFunction = () => [{ title: "Context Lens" }];

// Placeholder until M5 builds the landing page.
export default function Landing() {
  return (
    <main>
      <h1>Context Lens</h1>
    </main>
  );
}
