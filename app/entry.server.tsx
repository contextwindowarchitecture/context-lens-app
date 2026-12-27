import { renderToReadableStream } from "react-dom/server";
import type { EntryContext } from "react-router";
import { ServerRouter } from "react-router";
import { FallbackPageContext } from "./fallback-page";

// Runs only at build time, while prerendering. There is no runtime server,
// so every document waits for all content before it is written to disk.
export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
) {
  let status = responseStatusCode;
  const body = await renderToReadableStream(
    <FallbackPageContext value={routerContext.isSpaMode}>
      <ServerRouter context={routerContext} url={request.url} />
    </FallbackPageContext>,
    {
      onError(error: unknown) {
        status = 500;
        console.error(error);
      },
    },
  );
  await body.allReady;

  responseHeaders.set("Content-Type", "text/html");
  return new Response(body, { headers: responseHeaders, status });
}
