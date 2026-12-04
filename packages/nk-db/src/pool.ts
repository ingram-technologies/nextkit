import { attachDatabasePool } from "@vercel/functions/db-connections";
import { Pool, type PoolConfig } from "pg";
import { dbEnv, getDatabaseUrl, poolMaxFromEnv } from "./keys.js";

export interface CreatePoolConfig {
	/** Override the resolved connection string (defaults to the env contract). */
	connectionString?: string;
	/** PEM CA cert; when set, the server cert + hostname are verified. */
	caCert?: string;
	/**
	 * Pool size cap. Defaults to env DATABASE_POOL_MAX (applied whether or not
	 * `connectionString` is passed), or 1 for the PGlite socket.
	 */
	max?: number;
	/**
	 * How long an idle client stays open. Defaults to
	 * {@link REMOTE_IDLE_TIMEOUT_MS} on a remote server, pg's 10 s locally.
	 */
	idleTimeoutMillis?: number;
	/**
	 * `application_name` the server sees for this pool's connections, so a
	 * process with several pools can tell them apart in `pg_stat_activity` or
	 * a pooler's `SHOW CLIENTS`. One set in the url wins.
	 */
	applicationName?: string;
}

/**
 * Idle timeout for remote pools. Short, because a serverless instance that
 * goes quiet should hand its connections back to the server rather than pin
 * them until it is reaped.
 */
export const REMOTE_IDLE_TIMEOUT_MS = 5000;

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * The `application_name` that marks a URL as the PGlite socket. The harness
 * puts it on every URL it hands out; a harness that builds its own
 * `PGLiteSocketServer` appends `?application_name=${PGLITE_APPLICATION_NAME}`.
 */
export const PGLITE_APPLICATION_NAME = "nk-pglite";

const parseUrl = (connectionString: string): URL | undefined => {
	try {
		return new URL(connectionString);
	} catch {
		return undefined;
	}
};

// Parse the URL: a substring check would misclassify a remote URL whose
// password or database name happens to contain "localhost".
const isLocal = (url: URL | undefined): boolean =>
	url !== undefined && LOCAL_HOSTS.has(url.hostname);

const isPglite = (url: URL | undefined): boolean =>
	isLocal(url) &&
	url?.searchParams.get("application_name") === PGLITE_APPLICATION_NAME;

/** Whether the process is a test runner (Vitest sets VITEST; others NODE_ENV). */
const isTestRuntime = (): boolean =>
	process.env.VITEST === "true" || process.env.NODE_ENV === "test";

/**
 * Under a test runner, refuse a pool on anything but this machine. Integration
 * tests insert and delete freely, so a stray DATABASE_URL (a pulled production
 * .env) must fail at construction, before a query reaches real rows. A url
 * with no host is a unix socket, which is local too.
 */
const assertLocalInTests = (url: URL | undefined): void => {
	if (!isTestRuntime() || isLocal(url) || url?.hostname === "") return;
	const shown = url ? new URL(url) : undefined;
	if (shown?.password) shown.password = "***";
	throw new Error(
		`@ingram-tech/nk-db: refusing a pool on ${shown?.host ?? "an unparseable url"} under a test runner; tests may only use a local database. Got: ${shown?.toString() ?? "(not shown)"}`,
	);
};

/**
 * Un-escape a PEM CA cert that arrived with literal `\n` instead of real
 * newlines. A multiline secret survives intact in the app's runtime env (e.g.
 * Vercel hands `process.env.DATABASE_CA_CERT` back with real newlines), but
 * `vercel env pull` — and most `.env` serializers — collapse it to a single
 * quoted line with `\n` escapes. A caller that then sources that file (the
 * `nk-pg-migrate` runner, a CI job) gets the literal-`\n` form, which OpenSSL
 * rejects with "self-signed certificate in certificate chain" even though the
 * deployed app verifies the very same cert fine. Normalise here, the one place
 * the cert reaches `pg`, so every caller gets verify-full regardless of how the
 * env was loaded. A correctly-newlined PEM contains no literal `\n`, so this is
 * a no-op there — idempotent and safe (base64 + the BEGIN/END lines never
 * contain a backslash).
 */
export const normalizeCaCert = (caCert: string | undefined): string | undefined =>
	caCert?.includes("\\n") ? caCert.replace(/\\n/g, "\n") : caCert;

/**
 * The one shared `pg.Pool`. Reuse this for everything — app queries (via
 * `createQueries` / Drizzle) AND Better Auth's adapter — so there's exactly one
 * pool per process (the playbook's rule).
 *
 * TLS handling matches the fleet standard (lifted from nk-auth's
 * `createAuthPool`):
 *
 *   - `caCert` set  -> verify the server cert + hostname (`sslmode=verify-full`).
 *   - local host    -> no TLS. The PGlite socket (its URL carries
 *                      `application_name=nk-pglite`) is also capped at `max: 1`:
 *                      it serves every connection from one session, so more
 *                      buys nothing. A real local Postgres keeps a normal pool.
 *   - otherwise     -> TLS **without** chain verification. Managed certs (e.g.
 *                      DigitalOcean) aren't in Node's trust store, so full
 *                      verification fails with "self-signed certificate in
 *                      certificate chain"; the link is still encrypted. `sslmode`
 *                      is stripped from the URL because `pg` ignores the `ssl`
 *                      object when the URL carries SSL settings.
 *
 * On Vercel Fluid / serverless, hold the pool on `globalThis` so warm
 * invocations reuse it instead of opening a connection per request (see the
 * app-side `src/lib/db.ts` pattern in docs/db-package.md). Remote pools register
 * with Vercel's `attachDatabasePool` so idle clients close before an instance
 * suspends (see the README). Under a test runner, a remote url throws.
 */
export const createPool = (config: CreatePoolConfig = {}): Pool => {
	// Resolve the connection string WITHOUT throwing when it is simply absent.
	// createPool runs at module load in every app's `lib/db`, so importing that
	// module — and therefore `next build` collecting page data, a unit test, or
	// a CLI tool that never queries — must stay side-effect-free. Validate the
	// full env (which *does* throw fast on a present-but-invalid value) only once
	// a URL is known to exist; when nothing is configured, defer the error to
	// first use via `unconfiguredPool`.
	const env =
		config.connectionString !== undefined
			? undefined
			: getDatabaseUrl() !== undefined
				? dbEnv()
				: undefined;
	const connectionString = config.connectionString ?? env?.connectionString;
	if (!connectionString) {
		return unconfiguredPool();
	}
	const caCert = normalizeCaCert(config.caCert ?? env?.caCert);
	const url = parseUrl(connectionString);
	assertLocalInTests(url);
	const local = isLocal(url);
	// Local wins over the env: a pulled .env (e.g. `vercel env pull`) carries the
	// production DATABASE_CA_CERT, and a local server speaks no TLS. The PGlite
	// socket also ignores DATABASE_POOL_MAX: it serves one session. An explicit
	// `config.max` in code still applies.
	const max = config.max ?? (isPglite(url) ? 1 : poolMaxFromEnv());
	const pool = new Pool({
		max,
		application_name: config.applicationName,
		idleTimeoutMillis:
			config.idleTimeoutMillis ?? (local ? undefined : REMOTE_IDLE_TIMEOUT_MS),
		...(local
			? { connectionString }
			: caCert
				? { connectionString, ssl: { ca: caCert, rejectUnauthorized: true } }
				: {
						connectionString: withoutSslmode(connectionString),
						ssl: { rejectUnauthorized: false },
					}),
	});
	if (!local) attachDatabasePool(pool);
	return pool;
};

const withoutSslmode = (connectionString: string): string => {
	const url = new URL(connectionString);
	url.searchParams.delete("sslmode");
	return url.toString();
};

/**
 * A pool that constructs cleanly but rejects any real operation with the clear
 * "set DATABASE_URL" error. Returned by {@link createPool} when no connection
 * string is configured.
 *
 * Constructing the pool — which happens at module load in every app's `lib/db`,
 * and therefore during `next build`'s page-data collection and in unit tests —
 * must not throw just because a database isn't wired up. A process that then
 * runs a real query without a URL is genuinely misconfigured and fails fast and
 * legibly here; the env is fixed at process start, so this is never a transient
 * miss. `query` and `connect` are the only entry points that reach the wire
 * (Drizzle and `createQueries` go through them), so guarding both is sufficient.
 *
 * The rejection is deferred to a macrotask, not returned already-rejected, so it
 * mimics real connection I/O: an async framework that inspects the in-flight
 * promise before it settles — e.g. Next.js partial prerendering deciding a
 * segment is dynamic — sees a pending promise and postpones it, exactly as it
 * would for a real (reachable or not) pool. An already-rejected promise would
 * instead surface as a synchronous render error at build.
 */
const unconfiguredPool = (): Pool => {
	const pool = new Pool();
	const reject = (): Promise<never> =>
		new Promise((_resolve, rej) => {
			setTimeout(
				() =>
					rej(
						new Error(
							"@ingram-tech/nk-db: no database connection string — set DATABASE_URL.",
						),
					),
				0,
			);
		});
	pool.query = reject as typeof pool.query;
	pool.connect = reject as typeof pool.connect;
	return pool;
};
