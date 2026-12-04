import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createPool,
	normalizeCaCert,
	PGLITE_APPLICATION_NAME,
	REMOTE_IDLE_TIMEOUT_MS,
} from "./pool.js";

const ESCAPED =
	"-----BEGIN CERTIFICATE-----\\nMIIAbc\\nDEF==\\n-----END CERTIFICATE-----\\n";
const REAL = "-----BEGIN CERTIFICATE-----\nMIIAbc\nDEF==\n-----END CERTIFICATE-----\n";

// These tests build remote pools on purpose (construction opens no socket), so
// they run as a non-test process; the guard's own tests restore the runner env.
beforeEach(() => {
	vi.stubEnv("VITEST", "");
	vi.stubEnv("NODE_ENV", "production");
});
afterEach(() => {
	vi.unstubAllEnvs();
});

describe("normalizeCaCert", () => {
	it("un-escapes literal \\n (the `vercel env pull` / dotenv form) to real newlines", () => {
		expect(normalizeCaCert(ESCAPED)).toBe(REAL);
	});

	it("leaves an already-newlined PEM untouched (idempotent)", () => {
		expect(normalizeCaCert(REAL)).toBe(REAL);
		expect(normalizeCaCert(normalizeCaCert(ESCAPED))).toBe(REAL);
	});

	it("passes undefined through", () => {
		expect(normalizeCaCert(undefined)).toBeUndefined();
	});
});

describe("createPool ssl wiring", () => {
	it("hands `pg` a verify-full cert with real newlines even from the escaped form", async () => {
		const pool = createPool({
			connectionString: "postgres://u:p@db.example.com:5432/app",
			caCert: ESCAPED,
		});
		// pg stores constructor options; the pool is lazy (no connection yet).
		const ssl = pool.options.ssl as { ca?: string; rejectUnauthorized?: boolean };
		expect(ssl.rejectUnauthorized).toBe(true);
		expect(ssl.ca).toBe(REAL);
		expect(ssl.ca).not.toContain("\\n");
		await pool.end();
	});
});

describe("createPool local-socket precedence", () => {
	it("caps the PGlite socket at max 1 even when DATABASE_POOL_MAX says otherwise", async () => {
		process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:5432/postgres?application_name=${PGLITE_APPLICATION_NAME}`;
		process.env.DATABASE_POOL_MAX = "5";
		try {
			const pool = createPool();
			expect(pool.options.max).toBe(1);
			await pool.end();
		} finally {
			delete process.env.DATABASE_URL;
			delete process.env.DATABASE_POOL_MAX;
		}
	});

	it("does not enable TLS against a local socket even when a CA cert is set", async () => {
		const pool = createPool({
			connectionString: "postgresql://postgres:postgres@localhost:5432/postgres",
			caCert: REAL,
		});
		expect(pool.options.ssl).toBeUndefined();
		await pool.end();
	});

	it("leaves a real local Postgres uncapped", async () => {
		const pool = createPool({
			connectionString: "postgresql://postgres:postgres@localhost:5432/postgres",
		});
		expect(pool.options.ssl).toBeUndefined();
		expect(pool.options.max).toBe(10);
		await pool.end();
	});

	it("does not misclassify a remote URL whose password mentions localhost", async () => {
		const pool = createPool({
			connectionString: "postgres://u:localhost@db.example.com:5432/app",
		});
		// Classified remote: TLS on (a local socket gets none).
		expect(pool.options.ssl).toEqual({ rejectUnauthorized: false });
		await pool.end();
	});
});

describe("createPool remote without a CA cert", () => {
	it("encrypts without chain verification and strips sslmode so pg honors that", async () => {
		const pool = createPool({
			connectionString:
				"postgres://u:p@db.example.com:5432/app?sslmode=require&application_name=web",
		});
		expect(pool.options.ssl).toEqual({ rejectUnauthorized: false });
		const url = new URL(pool.options.connectionString ?? "");
		expect(url.searchParams.has("sslmode")).toBe(false);
		expect(url.searchParams.get("application_name")).toBe("web");
		expect(url.hostname).toBe("db.example.com");
		await pool.end();
	});
});

describe("createPool without a connection string", () => {
	it("constructs a pool instead of throwing, and defers the error to first use", async () => {
		const saved = process.env.DATABASE_URL;
		delete process.env.DATABASE_URL;
		try {
			// Must not throw at construction — this is what keeps importing an
			// app's db module (and `next build`) side-effect-free.
			const pool = createPool();
			// A real operation fails fast and legibly.
			await expect(pool.query("select 1")).rejects.toThrow(/set DATABASE_URL/);
			await expect(pool.connect()).rejects.toThrow(/set DATABASE_URL/);
			await pool.end();
		} finally {
			if (saved !== undefined) process.env.DATABASE_URL = saved;
		}
	});
});

describe("createPool sizing", () => {
	const REMOTE = "postgres://u:p@db.example.com:5432/app";
	const LOCAL = "postgresql://postgres:postgres@localhost:5432/postgres";

	it("applies DATABASE_POOL_MAX to an explicit connection string", async () => {
		vi.stubEnv("DATABASE_POOL_MAX", "4");
		const pool = createPool({ connectionString: REMOTE });
		expect(pool.options.max).toBe(4);
		await pool.end();
	});

	it("lets an explicit max win over DATABASE_POOL_MAX", async () => {
		vi.stubEnv("DATABASE_POOL_MAX", "4");
		const pool = createPool({ connectionString: REMOTE, max: 2 });
		expect(pool.options.max).toBe(2);
		await pool.end();
	});

	it("rejects an invalid DATABASE_POOL_MAX instead of ignoring it", () => {
		vi.stubEnv("DATABASE_POOL_MAX", "lots");
		expect(() => createPool({ connectionString: REMOTE })).toThrow(
			/DATABASE_POOL_MAX/,
		);
	});

	it("closes idle remote clients quickly, keeps pg's default locally", async () => {
		const remote = createPool({ connectionString: REMOTE });
		const local = createPool({ connectionString: LOCAL });
		const tuned = createPool({ connectionString: REMOTE, idleTimeoutMillis: 1000 });
		expect(remote.options.idleTimeoutMillis).toBe(REMOTE_IDLE_TIMEOUT_MS);
		expect(local.options.idleTimeoutMillis).toBe(10000);
		expect(tuned.options.idleTimeoutMillis).toBe(1000);
		await Promise.all([remote.end(), local.end(), tuned.end()]);
	});

	it("registers remote pools with Vercel's idle-release hook, not local ones", async () => {
		const remote = createPool({ connectionString: REMOTE });
		const local = createPool({ connectionString: LOCAL });
		expect(remote.listenerCount("release")).toBe(1);
		expect(local.listenerCount("release")).toBe(0);
		await Promise.all([remote.end(), local.end()]);
	});

	it("passes applicationName through", async () => {
		const named = createPool({ connectionString: REMOTE, applicationName: "auth" });
		expect(named.options.application_name).toBe("auth");
		await named.end();
	});
});

describe("createPool under a test runner", () => {
	beforeEach(() => {
		vi.stubEnv("VITEST", "true");
	});

	it("refuses a remote url, without echoing its password", () => {
		expect(() =>
			createPool({
				connectionString: "postgres://u:hunter2@db.example.com:5432/app",
			}),
		).toThrow(/refusing a pool on db\.example\.com:5432(?!.*hunter2)/);
	});

	it("refuses a remote url under NODE_ENV=test alone", () => {
		vi.stubEnv("VITEST", "");
		vi.stubEnv("NODE_ENV", "test");
		expect(() =>
			createPool({ connectionString: "postgres://u:p@db.example.com:5432/app" }),
		).toThrow(/refusing a pool/);
	});

	it.each([
		"postgresql://postgres:postgres@127.0.0.1:5432/postgres",
		"postgresql://postgres:postgres@localhost:5432/postgres",
		"postgresql://postgres:postgres@[::1]:5432/postgres",
		"postgresql:///postgres?host=/var/run/postgresql",
	])("accepts the local url %s", async (connectionString) => {
		const pool = createPool({ connectionString });
		await pool.end();
	});
});
