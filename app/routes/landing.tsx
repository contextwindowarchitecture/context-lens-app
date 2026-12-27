import type { Route } from "./+types/landing";

export const meta: Route.MetaFunction = () => [{ title: "Context Lens" }];

// Placeholder until the landing page is built.
export default function Landing() {
  return (
    <main>
      <h1>Context Lens</h1>
    </main>
  );
}
