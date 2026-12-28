// Checks that an account can push to an image repository, without pushing anything: it starts
// a blob upload, which is the first request of a push, and cancels it. The release workflow
// runs this before the image build, so an account that can only read stops the release in
// seconds. No dependencies.
//
// Usage: node scripts/check-registry-write.mjs <registry>/<repository> [--plain-http]
//
// REGISTRY_USERNAME and REGISTRY_PASSWORD hold the account. --plain-http talks to the registry
// without TLS, for a registry on the local machine.

const TIMEOUT_MS = 15_000;

function fail(message) {
  console.error(`check-registry-write: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const plainHttp = args.includes("--plain-http");
const positional = args.filter((arg) => arg !== "--plain-http");
const match = /^([a-z0-9.-]+(?::\d+)?)\/([a-z0-9._-]+(?:\/[a-z0-9._-]+)*)$/.exec(
  positional[0] ?? "",
);
if (positional.length !== 1 || !match) {
  fail("usage: node scripts/check-registry-write.mjs <registry>/<repository> [--plain-http]");
}
const [, host, repository] = match;
const origin = `${plainHttp ? "http" : "https"}://${host}`;
const username = process.env.REGISTRY_USERNAME ?? "";
const password = process.env.REGISTRY_PASSWORD ?? "";
if (username === "" || password === "") {
  fail("REGISTRY_USERNAME and REGISTRY_PASSWORD must both be set");
}
const basic = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;

/** A request that fails with a message naming the address, never the account. */
async function request(url, options) {
  try {
    return await fetch(url, {
      ...options,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    return fail(`cannot reach ${new URL(url).origin}: ${error.cause?.code ?? error.name}`);
  }
}

/** The parameters of a WWW-Authenticate header, such as realm and service. */
function challenge(header) {
  const [scheme = "", rest = ""] = header.split(/\s+(.*)/s);
  const parameters = Object.fromEntries(
    [...rest.matchAll(/(\w+)="([^"]*)"/g)].map(([, name, value]) => [name, value]),
  );
  return { scheme: scheme.toLowerCase(), ...parameters };
}

/** The Authorization header the registry asks for: a token from its token service, or the account itself. */
async function authorization(response) {
  const asked = challenge(response.headers.get("www-authenticate") ?? "");
  if (asked.scheme === "basic") return basic;
  if (asked.scheme !== "bearer" || !asked.realm) {
    fail(`${host} asks for a sign-in this check does not know: "${asked.scheme}"`);
  }
  const realm = new URL(asked.realm);
  // The account is sent to the address the registry names, so that address must be protected too.
  if (realm.protocol !== "https:" && !plainHttp) {
    fail(`${host} names a token service without TLS, ${realm.origin}; the account was not sent`);
  }
  if (asked.service) realm.searchParams.set("service", asked.service);
  realm.searchParams.set("scope", `repository:${repository}:pull,push`);
  const answer = await request(realm, { headers: { authorization: basic } });
  if (answer.status === 401 || answer.status === 403) {
    fail(`${host} refused the account's name or password`);
  }
  if (!answer.ok) fail(`the token service of ${host} answered ${answer.status}`);
  const body = await answer.json().catch(() => ({}));
  const token = body.token ?? body.access_token;
  if (typeof token !== "string" || token === "") fail(`the token service of ${host} sent no token`);
  return `Bearer ${token}`;
}

const uploads = `${origin}/v2/${repository}/blobs/uploads/`;
// The first attempt carries no account: the registry's answer says how to sign in.
let headers = {};
let started = await request(uploads, { method: "POST" });
if (started.status === 401) {
  headers = { authorization: await authorization(started) };
  started = await request(uploads, { method: "POST", headers });
}

if (started.status === 401 || started.status === 403) {
  fail(
    `the account cannot write to ${host}/${repository}: the registry answered ${started.status} to the start of an upload.\n` +
      "Give the account write permission on the repository, or set the secrets to an account that has it.",
  );
}
if (started.status !== 202) {
  fail(`${host} answered ${started.status} to the start of an upload; 202 was expected`);
}

// Cancel the upload. A registry that does not cancel drops an unfinished upload by itself.
// The token goes only to the registry itself, so an upload address elsewhere is left alone.
const location = started.headers.get("location");
const upload = location ? new URL(location, origin) : null;
if (upload?.origin === origin) await request(upload, { method: "DELETE", headers });

console.log(`The account can write to ${host}/${repository}.`);
