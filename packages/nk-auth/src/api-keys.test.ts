import { fileURLToPath } from "node:url";
import { createTestDb, type TestDb } from "@ingram-tech/nk-db/pglite";
import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins/bearer";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiKeys, readApiKey } from "./api-keys.js";

// The preset against the shipped chain (0006), through Better Auth itself: if
// the table and the plugin disagree, the first call here fails.

const MIGRATIONS = fileURLToPath(new URL("../migrations", import.meta.url));
const BASE = "http://localhost:3000";
const PREFIX = "fin_";

const makeAuth = (database: TestDb["pool"]) =>
	betterAuth({
		database,
		secret: "s".repeat(32),
		baseURL: BASE,
		basePath: "/auth",
		emailAndPassword: { enabled: true },
		advanced: { database: { generateId: "uuid" } },
		plugins: [bearer({ requireSignature: true }), ...apiKeys({ prefix: PREFIX })],
	});

/** The pool, recording every statement Kysely sends through a checked-out client. */
const countingPool = (pool: TestDb["pool"], statements: string[]): TestDb["pool"] =>
	new Proxy(pool, {
		get(target, prop) {
			if (prop !== "connect") return Reflect.get(target, prop, target);
			return async () => {
				const client = await target.connect();
				return new Proxy(client, {
					get(inner, key) {
						const value = Reflect.get(inner, key, inner);
						if (key !== "query" || typeof value !== "function")
							return value;
						return (...args: unknown[]) => {
							const [query] = args;
							statements.push(
								typeof query === "string"
									? query
									: String(Reflect.get(Object(query), "text")),
							);
							return Reflect.apply(value, inner, args);
						};
					},
				});
			};
		},
	});

let db: TestDb;
let auth: ReturnType<typeof makeAuth>;
let userId: string;
let sessionToken: string;

const bearerHeaders = (token: string) =>
	new Headers({ authorization: `Bearer ${token}` });

const create = (body: Record<string, unknown> = {}) =>
	auth.api.createApiKey({ body: { userId, name: "integrator", ...body } });

const rowOf = async (id: string) => {
	const { rows } = await db.pool.query<{
		updatedAt: Date;
		lastRequest: Date | null;
		requestCount: number | null;
		key: string;
		start: string | null;
	}>(
		`select "updatedAt", "lastRequest", "requestCount", "key", "start" from "apikey" where id = $1`,
		[id],
	);
	return rows[0];
};

beforeAll(async () => {
	db = await createTestDb({
		migrate: async () => {},
		dependencyMigrations: [{ folder: MIGRATIONS, table: "__nkauth_migrations" }],
	});
	auth = makeAuth(db.pool);
	const signUp = await auth.api.signUpEmail({
		body: {
			name: "Ada",
			email: "ada@acme.test",
			password: "correct-horse-battery",
		},
		returnHeaders: true,
	});
	userId = signUp.response.user.id;
	// bearer() hands out the signed token; requireSignature takes only that.
	sessionToken = signUp.headers.get("set-auth-token") ?? "";
	expect(sessionToken).toContain(".");
});

afterAll(async () => {
	await db?.close();
});

describe("apiKeys", () => {
	it("rejects a prefix a bearer could misread", () => {
		expect(() => apiKeys({ prefix: "fin." })).toThrow(/prefix/);
		expect(() => apiKeys({ prefix: "" })).toThrow(/prefix/);
	});

	it("stores a hash, a prefixed start for display, and the user as uuid", async () => {
		const created = await create();
		expect(created.key.startsWith(PREFIX)).toBe(true);
		const row = await rowOf(created.id);
		expect(row?.key).not.toBe(created.key);
		expect(row?.start).toBe(created.key.slice(0, PREFIX.length + 6));
		const { rows } = await db.pool.query<{ t: string }>(
			`select pg_typeof("referenceId")::text as t from "apikey" where id = $1`,
			[created.id],
		);
		expect(rows[0]?.t).toBe("uuid");
	});
});

describe("readApiKey", () => {
	it("resolves a key to its user, metadata and permissions", async () => {
		const created = await create({
			expiresIn: 60 * 60 * 24 * 30,
			metadata: { organizationId: "org_1", readOnly: true },
			permissions: { invoices: ["read"] },
		});
		const read = await readApiKey(auth, bearerHeaders(created.key), {
			prefix: PREFIX,
		});
		expect(read).toEqual({
			status: "valid",
			identity: {
				keyId: created.id,
				userId,
				name: "integrator",
				permissions: { invoices: ["read"] },
				metadata: { organizationId: "org_1", readOnly: true },
				expiresAt: expect.any(Date),
			},
		});
	});

	it("is absent without a bearer carrying the prefix", async () => {
		const created = await create();
		const absent = { status: "absent" };
		for (const headers of [
			new Headers(),
			new Headers({ authorization: `Basic ${created.key}` }),
			bearerHeaders(sessionToken),
		]) {
			expect(await readApiKey(auth, headers, { prefix: PREFIX })).toEqual(absent);
		}
		expect(
			await readApiKey(auth, bearerHeaders(created.key), { prefix: "acme_" }),
		).toEqual(absent);
	});

	it("takes the scheme case-insensitively", async () => {
		const created = await create();
		const read = await readApiKey(
			auth,
			new Headers({ authorization: `bEaReR ${created.key}` }),
			{ prefix: PREFIX },
		);
		expect(read.status).toBe("valid");
	});

	it("is invalid for a tampered, revoked, disabled or expired key", async () => {
		const tampered = await create();
		const revoked = await create();
		const disabled = await create();
		const expired = await create();
		await auth.api.deleteApiKey({
			body: { keyId: revoked.id },
			headers: new Headers({ authorization: `Bearer ${sessionToken}` }),
		});
		await auth.api.updateApiKey({
			body: { keyId: disabled.id, userId, enabled: false },
		});
		await db.pool.query(
			`update "apikey" set "expiresAt" = now() - interval '1 minute' where id = $1`,
			[expired.id],
		);
		const keys = [
			`${tampered.key.slice(0, -1)}${tampered.key.endsWith("a") ? "b" : "a"}`,
			revoked.key,
			disabled.key,
			expired.key,
		];
		const reads = await Promise.all(
			keys.map((key) => readApiKey(auth, bearerHeaders(key), { prefix: PREFIX })),
		);
		expect(reads).toEqual([
			{ status: "invalid", code: "INVALID_API_KEY" },
			{ status: "invalid", code: "INVALID_API_KEY" },
			{ status: "invalid", code: "KEY_DISABLED" },
			{ status: "invalid", code: "KEY_EXPIRED" },
		]);
	});

	it("is invalid once its user is gone: the key row cascades", async () => {
		const other = await auth.api.signUpEmail({
			body: {
				name: "Bo",
				email: "bo@acme.test",
				password: "correct-horse-battery",
			},
		});
		const created = await create({ userId: other.user.id });
		await db.pool.query(`delete from "user" where id = $1`, [other.user.id]);
		expect(
			await readApiKey(auth, bearerHeaders(created.key), { prefix: PREFIX }),
		).toEqual({ status: "invalid", code: "INVALID_API_KEY" });
	});

	it("costs three statements: the key by hash and two row updates, no user read", async () => {
		const created = await create();
		const before = await rowOf(created.id);
		const statements: string[] = [];
		const counted = makeAuth(countingPool(db.pool, statements));
		const verify = () =>
			readApiKey(counted, bearerHeaders(created.key), { prefix: PREFIX });
		await verify(); // a fresh instance introspects the schema once
		statements.length = 0;
		expect((await verify()).status).toBe("valid");
		expect(statements.map((sql) => sql.split(" ")[0])).toEqual([
			"select",
			"update",
			"update",
		]);
		expect(statements.every((sql) => sql.includes('"apikey"'))).toBe(true);
		const after = await rowOf(created.id);
		expect(after?.lastRequest).toBeInstanceOf(Date);
		expect(after?.updatedAt.getTime()).toBeGreaterThan(
			before?.updatedAt.getTime() ?? Infinity,
		);
		expect(after?.requestCount).toBe(before?.requestCount);
	});
});

describe("a key is not a session", () => {
	it("getSession ignores a key bearer, and bearer() does not error on it", async () => {
		const created = await create();
		expect(
			await auth.api.getSession({ headers: bearerHeaders(created.key) }),
		).toBeNull();
		const response = await auth.handler(
			new Request(`${BASE}/auth/get-session`, {
				headers: bearerHeaders(created.key),
			}),
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toBeNull();
	});

	it("cannot reach an account endpoint", async () => {
		const created = await create();
		const response = await auth.handler(
			new Request(`${BASE}/auth/api-key/create`, {
				method: "POST",
				headers: {
					authorization: `Bearer ${created.key}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({ name: "escalated" }),
			}),
		);
		expect(response.status).toBe(401);
	});

	it("still lets a signed session bearer through", async () => {
		const session = await auth.api.getSession({
			headers: bearerHeaders(sessionToken),
		});
		expect(session?.user.id).toBe(userId);
	});
});
