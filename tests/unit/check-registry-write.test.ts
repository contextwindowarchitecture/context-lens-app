import { execFile } from "node:child_process";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = resolve("scripts/check-registry-write.mjs");
const PASSWORD = "s3cret-pass";
// The stand-in registry's accounts and the token each one is given.
const TOKENS: Record<string, string> = { writer: "token-writer", reader: "token-reader" };

interface Registry {
  host: string;
  requests: string[];
  tokenQueries: URLSearchParams[];
  close: () => Promise<void>;
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const basicUser = (request: IncomingMessage) => {
  const [scheme, value] = (request.headers.authorization ?? "").split(" ");
  if (scheme !== "Basic" || !value) return null;
  const [user, password] = Buffer.from(value, "base64").toString().split(":");
  return password === PASSWORD ? (user ?? null) : null;
};

/**
 * A registry that follows the token protocol: an upload without a token gets a challenge, the
 * token service gives each account its token, and only the writer's token may start an upload.
 * With `open`, uploads need no sign-in. With `basic`, the registry asks for the account itself.
 */
async function registry(mode: "token" | "open" | "basic" = "token"): Promise<Registry> {
  const requests: string[] = [];
  const tokenQueries: URLSearchParams[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://stand-in");
    const { port } = server.address() as AddressInfo;
    requests.push(`${request.method} ${url.pathname}`);
    const send = (status: number, headers: Record<string, string> = {}, body = "") =>
      response.writeHead(status, headers).end(body);

    if (url.pathname === "/token") {
      tokenQueries.push(url.searchParams);
      const user = basicUser(request);
      const token = user === null ? undefined : TOKENS[user];
      return token ? send(200, {}, JSON.stringify({ token })) : send(401);
    }
    if (request.method === "POST" && url.pathname === "/v2/org/app/blobs/uploads/") {
      const authorization = request.headers.authorization ?? "";
      const allowed =
        mode === "open" ||
        (mode === "basic" && basicUser(request) === "writer") ||
        (mode === "token" && authorization === `Bearer ${TOKENS.writer}`);
      if (allowed) return send(202, { location: "/v2/org/app/blobs/uploads/upload-1" });
      if (mode === "token" && authorization.startsWith("Bearer ")) return send(401);
      if (mode === "basic" && authorization !== "") return send(401);
      return send(401, {
        "www-authenticate":
          mode === "basic"
            ? 'Basic realm="stand-in"'
            : `Bearer realm="http://127.0.0.1:${port}/token",service="stand-in"`,
      });
    }
    if (request.method === "DELETE" && url.pathname === "/v2/org/app/blobs/uploads/upload-1") {
      return send(204);
    }
    return send(404);
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    host: `127.0.0.1:${port}`,
    requests,
    tokenQueries,
    close: () => new Promise((done) => server.close(() => done())),
  };
}

/** Runs the script without blocking, so the stand-in registry in this process can answer. */
function check(args: string[], account: { user?: string; password?: string } = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.REGISTRY_USERNAME;
  delete env.REGISTRY_PASSWORD;
  if (account.user !== undefined) env.REGISTRY_USERNAME = account.user;
  if (account.password !== undefined) env.REGISTRY_PASSWORD = account.password;
  return new Promise<{ status: number; stdout: string; stderr: string }>((done) => {
    execFile("node", [SCRIPT, ...args], { env }, (error, stdout, stderr) => {
      done({
        status: typeof error?.code === "number" ? error.code : error ? 1 : 0,
        stdout,
        stderr,
      });
    });
  });
}

describe("scripts/check-registry-write.mjs", () => {
  it("passes for an account that can write, and cancels the upload it started", async () => {
    const stand = await registry();
    const result = await check([`${stand.host}/org/app`, "--plain-http"], {
      user: "writer",
      password: PASSWORD,
    });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`The account can write to ${stand.host}/org/app.`);
    expect(stand.requests).toEqual([
      "POST /v2/org/app/blobs/uploads/",
      "GET /token",
      "POST /v2/org/app/blobs/uploads/",
      "DELETE /v2/org/app/blobs/uploads/upload-1",
    ]);
    expect(stand.tokenQueries[0]?.get("scope")).toBe("repository:org/app:pull,push");
    expect(stand.tokenQueries[0]?.get("service")).toBe("stand-in");
  });

  it("fails for an account that can only read, before anything is uploaded", async () => {
    const stand = await registry();
    const result = await check([`${stand.host}/org/app`, "--plain-http"], {
      user: "reader",
      password: PASSWORD,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`the account cannot write to ${stand.host}/org/app`);
    expect(result.stderr).toContain("Give the account write permission");
    expect(stand.requests).not.toContain("DELETE /v2/org/app/blobs/uploads/upload-1");
  });

  it("fails for a wrong password and never prints the password", async () => {
    const stand = await registry();
    const result = await check([`${stand.host}/org/app`, "--plain-http"], {
      user: "writer",
      password: "wrong-pass",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("refused the account's name or password");
    expect(result.stdout + result.stderr).not.toContain("wrong-pass");
    expect(result.stdout + result.stderr).not.toContain("writer");
  });

  it("handles a registry that asks for the account itself", async () => {
    const stand = await registry("basic");
    const account = { password: PASSWORD };
    expect(
      (await check([`${stand.host}/org/app`, "--plain-http"], { user: "writer", ...account }))
        .status,
    ).toBe(0);
    const reader = await check([`${stand.host}/org/app`, "--plain-http"], {
      user: "reader",
      ...account,
    });
    expect(reader.status).toBe(1);
    expect(reader.stderr).toContain("the account cannot write");
  });

  it("passes when the registry asks for no sign-in", async () => {
    const stand = await registry("open");
    const result = await check([`${stand.host}/org/app`, "--plain-http"], {
      user: "anyone",
      password: PASSWORD,
    });
    expect(result.status).toBe(0);
    expect(stand.requests).not.toContain("GET /token");
  });

  it("does not send the account to a token service without TLS", async () => {
    // Without --plain-http the script speaks TLS, which the stand-in does not: it cannot connect.
    const stand = await registry();
    const result = await check([`${stand.host}/org/app`], { user: "writer", password: PASSWORD });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`cannot reach https://${stand.host}`);
    expect(stand.requests).not.toContain("GET /token");
  });

  it("fails with a message when the registry cannot be reached", async () => {
    const stand = await registry();
    await stand.close();
    const result = await check([`${stand.host}/org/app`, "--plain-http"], {
      user: "writer",
      password: PASSWORD,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`cannot reach http://${stand.host}`);
  });

  it.each([
    ["no argument", []],
    ["a name without a repository", ["quay.io"]],
    ["a name with a tag", ["quay.io/org/app:v1.0.0"]],
    ["a name with a scheme", ["https://quay.io/org/app"]],
    ["two names", ["quay.io/org/app", "quay.io/org/other"]],
  ])("refuses %s", async (_name, args) => {
    const result = await check(args, { user: "writer", password: PASSWORD });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("usage:");
  });

  it.each([
    ["no account", {}],
    ["no password", { user: "writer" }],
    ["an empty name", { user: "", password: PASSWORD }],
  ])("refuses %s", async (_name, account) => {
    const result = await check(["quay.io/org/app"], account);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("REGISTRY_USERNAME and REGISTRY_PASSWORD must both be set");
  });
});
