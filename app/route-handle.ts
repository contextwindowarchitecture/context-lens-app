// What a route module may export as `handle`.
export type RouteHandle = {
  // The page ships as static HTML with none of the router's scripts, so it
  // never hydrates. Set this on every prerendered route: the site's
  // Content-Security-Policy blocks the inline scripts hydration needs, and
  // only the client-rendered fallback page has its script hashes allowed.
  staticPage?: boolean;
};
