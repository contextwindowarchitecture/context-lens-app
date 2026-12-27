import { type ReactNode, useContext, useSyncExternalStore } from "react";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useMatches,
} from "react-router";
import tokensHref from "../tokens/tokens.css?url";
import type { Route } from "./+types/root";
import faviconHref from "./assets/favicon.svg?url&no-inline";
import { FallbackPageContext } from "./fallback-page";
import { ErrorPage } from "./features/pages/ErrorPage";
import geistHref from "./fonts/Geist-Variable.woff2?url";
import type { RouteHandle } from "./route-handle";
import baseHref from "./styles/base.css?url";
import fontsHref from "./styles/fonts.css?url";

// Every stylesheet and font is served from this origin.
export const links: Route.LinksFunction = () => [
  {
    rel: "preload",
    href: geistHref,
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  },
  { rel: "icon", href: faviconHref, type: "image/svg+xml" },
  { rel: "stylesheet", href: fontsHref },
  { rel: "stylesheet", href: tokensHref },
  { rel: "stylesheet", href: baseHref },
];

export function Layout({ children }: { children: ReactNode }) {
  const staticPage = useMatches().some(
    (match) => (match.handle as RouteHandle | undefined)?.staticPage === true,
  );
  const fallbackPage = useContext(FallbackPageContext);
  // A static page ships without the router's scripts. The development server
  // keeps them so that edits reload; the browser tests check the built files.
  const withScripts = import.meta.env.DEV || fallbackPage || !staticPage;

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        {withScripts ? (
          <>
            <ScrollRestoration />
            <Scripts />
          </>
        ) : null}
      </body>
    </html>
  );
}

// Shown by the client-rendered fallback page while a route that is not
// prerendered loads.
export function HydrateFallback() {
  return <p>Loading…</p>;
}

export default function App() {
  return <Outlet />;
}

const subscribeToNothing = () => () => {};

/**
 * Shown when no route matches the address or a route fails. A prerendered page never gets here:
 * this renders in the browser, from the fallback page. An address under /receipts/ that was not
 * built matches the receipt route, whose data file the server answers with status 404.
 */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const { pathname } = useLocation();
  // An address no route matches is in error from the first render. The fallback page's HTML holds
  // the loading text, so the first render repeats it and the error page follows.
  const hydrated = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  if (!hydrated) return <HydrateFallback />;
  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <ErrorPage kind={pathname.startsWith("/receipts/") ? "receipt-not-found" : "not-found"} />
    );
  }
  const detail = import.meta.env.DEV && error instanceof Error ? error.message : undefined;
  return <ErrorPage kind="failed" detail={detail} />;
}
