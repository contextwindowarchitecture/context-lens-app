import { createContext } from "react";

// True when the document being rendered is the client-rendered fallback page.
// The build sets it for each document it writes. In the browser it is always
// true, because the fallback page is the only document that runs the app.
export const FallbackPageContext = createContext(true);
