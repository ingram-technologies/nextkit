import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { apiKey } from "@better-auth/api-key";
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { passkey } from "@better-auth/passkey";
import { runMigrations } from "@ingram-tech/nk-db/migrate";
import { createTestDb, type TestDb } from "@ingram-tech/nk-db/pglite";
import { betterAuth } from "better-auth";
import { getAuthTables } from "better-auth/db";
import { jwt } from "better-auth/plugins/jwt";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// nk-auth owns its auth tables as a shipped, journaled migration chain (see
// README § "Apply the schema"). This proves the chain a site actually applies is
// valid against PG18/PGlite and delivers its two hardening guarantees. It guards
// the failure modes that bit us wiring the chain up:
//   - a hand-written statement missing drizzle's breakpoint marker (PGlite parses
//     one statement per command, so an un-split file throws 42601), and
//   - the RLS / UUID-default hardening silently dropping out of a future delta.
// It is also the deploy gate for a better-auth bump: the "no drift" test below
// diffs the applied chain against the schema the pinned better-auth asks for,
// so a version that adds a column fails here, not in production.

const MIGRATIONS = fileURLToPath(new URL("../migrations", import.meta.url));
const JOURNAL_TABLE = "__nkauth_migrations";
const OAUTH_TABLES = [
	"oauthClient",
	"oauthResource",
	"oauthClientResource",
	"oauthRefreshToken",
	"oauthAccessToken",
	"oauthConsent",
	"oauthClientAssertion",
];
const AUTH_TABLES = [
	"user",
	"session",
	"account",
	"verification",
	"jwks",
	"passkey",
	...OAUTH_TABLES,
	"apikey",
];

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The entity ids 0005 moves to uuid, and 0006's. Everything else stays text: provider
 *  subjects, credential ids, identifiers, tokens, client ids. */
const UUID_COLUMNS = [
	"user.id",
	"session.id",
	"session.userId",
	"account.id",
	"account.userId",
	"verification.id",
	"jwks.id",
	"passkey.id",
	"passkey.userId",
	"oauthClient.id",
	"oauthClient.userId",
	"oauthResource.id",
	"oauthClientResource.id",
	"oauthRefreshToken.id",
	"oauthRefreshToken.sessionId",
	"oauthRefreshToken.userId",
	"oauthAccessToken.id",
	"oauthAccessToken.sessionId",
	"oauthAccessToken.userId",
	"oauthAccessToken.refreshId",
	"oauthConsent.id",
	"oauthConsent.userId",
	"oauthClientAssertion.id",
	"apikey.id",
	"apikey.referenceId",
];

/** The plugins whose tables the chain ships. A site adding another plugin with
 *  tables (organization, two-factor, …) owns that schema itself. */
const shippedTables = () =>
	getAuthTables({
		plugins: [
			jwt(),
			passkey(),
			mcp({
				resource: "http://localhost:3000/mcp",
				loginPage: "/login",
				consentPage: "/consent",
			}),
			cimd({
				fetchClientMetadataResource: () => Promise.reject(new Error("unused")),
			}),
			apiKey({ references: "user" }),
		],
	});

/** The tags the shipped journal lists, in chain order. */
const SHIPPED_TAGS = (
	JSON.parse(readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8")) as {
		entries: Array<{ tag: string }>;
	}
).entries.map((entry) => entry.tag);

interface ColumnRow {
	table_name: string;
	column_name: string;
	is_nullable: "YES" | "NO";
}

const columnsOf = async (db: TestDb): Promise<ColumnRow[]> => {
	const { rows } = await db.pool.query<ColumnRow>(
		"select table_name, column_name, is_nullable from information_schema.columns where table_schema = 'public'",
	);
	return rows;
};

let db: TestDb;

beforeAll(async () => {
	// Apply the shipped chain as a dependency chain (its own journal table) — the
	// exact shape `nk dev` / a site's `db:migrate` uses. nk-auth has no app chain
	// of its own, so stub the primary applier out: left at its default it would
	// re-apply this same folder under drizzle's default journal table, which is
	// not the shape under test. (It previously passed a `migrationsTable` option
	// that does not exist on PgliteServerOptions and was silently ignored.)
	db = await createTestDb({
		migrate: async () => {},
		dependencyMigrations: [{ folder: MIGRATIONS, table: JOURNAL_TABLE }],
	});
});

afterAll(async () => {
	await db?.close();
});

describe("nk-auth migration chain", () => {
	it("applies cleanly and creates every Better Auth table", async () => {
		const { rows } = await db.pool.query<{ tablename: string }>(
			"select tablename from pg_tables where schemaname = 'public' order by tablename",
		);
		expect(rows.map((r) => r.tablename).sort()).toEqual([...AUTH_TABLES].sort());
	});

	it("has no drift from the schema the pinned better-auth expects", async () => {
		const expected = shippedTables();
		const columns = await columnsOf(db);
		const missing: string[] = [];
		const nullable: string[] = [];
		for (const table of Object.values(expected)) {
			for (const [name, field] of Object.entries(table.fields)) {
				const column = field.fieldName ?? name;
				const row = columns.find(
					(c) => c.table_name === table.modelName && c.column_name === column,
				);
				if (!row) missing.push(`${table.modelName}.${column}`);
				else if (field.required && row.is_nullable === "YES") {
					nullable.push(`${table.modelName}.${column}`);
				}
			}
		}
		// A hit here means better-auth changed its schema: ship the delta as the
		// next 000N file in migrations/ (never edit a shipped one).
		expect(missing, "columns better-auth expects but the chain lacks").toEqual([]);
		expect(
			nullable,
			"columns better-auth requires but the chain leaves nullable",
		).toEqual([]);
	});

	// Columns the chain carries that the pinned better-auth no longer models.
	// Each one is a relic of a reverted upstream change and is listed with the
	// delta that may drop it, so a relic cannot accumulate unnoticed.
	const RELIC_COLUMNS: Record<string, string> = {
		"account.issuer":
			"1.7.0-1.7.2 keyed accounts on it; 1.7.3 reverted. Nullable since 0003, droppable once no 1.7.2 site remains.",
	};
	it("carries no column the pinned better-auth does not model, beyond the listed relics", async () => {
		const expected = shippedTables();
		const modelled = new Set<string>();
		for (const table of Object.values(expected)) {
			for (const [name, field] of Object.entries(table.fields)) {
				modelled.add(`${table.modelName}.${field.fieldName ?? name}`);
			}
			modelled.add(`${table.modelName}.id`);
		}
		const extras = (await columnsOf(db))
			.filter((c) => AUTH_TABLES.includes(c.table_name))
			.map((c) => `${c.table_name}.${c.column_name}`)
			.filter((column) => !modelled.has(column))
			.sort();
		expect(extras).toEqual(Object.keys(RELIC_COLUMNS).sort());
		for (const [column, why] of Object.entries(RELIC_COLUMNS)) {
			const row = (await columnsOf(db)).find(
				(c) => `${c.table_name}.${c.column_name}` === column,
			);
			expect(row?.is_nullable, `${column}: ${why}`).toBe("YES");
		}
	});

	it("enables deny-all RLS on every auth table (hardening 2)", async () => {
		const { rows } = await db.pool.query<{
			tablename: string;
			rowsecurity: boolean;
		}>("select tablename, rowsecurity from pg_tables where schemaname = 'public'");
		for (const table of AUTH_TABLES) {
			const row = rows.find((r) => r.tablename === table);
			expect(row?.rowsecurity, `RLS on ${table}`).toBe(true);
		}
	});

	it("grants no RLS policy on any auth table, so RLS denies every non-owner role", async () => {
		// RLS on with zero policies is what makes it deny-all; a delta that adds a
		// permissive policy would silently open the auth tables to app roles.
		const { rows } = await db.pool.query<{ tablename: string; policyname: string }>(
			"select tablename, policyname from pg_policies where schemaname = 'public' and tablename = any($1)",
			[AUTH_TABLES],
		);
		expect(rows).toEqual([]);
	});

	it("defaults a new user id to a UUIDv7 so auth.uid() RLS casts hold (hardening 1)", async () => {
		const { rows } = await db.pool.query<{ id: string }>(
			`insert into "user" ("name", "email") values ('a', 'a@acme.test') returning id`,
		);
		expect(rows[0]?.id).toMatch(UUID_V7);
	});

	it("types every entity id uuid with a uuidv7() default, and nothing else", async () => {
		const { rows } = await db.pool.query<{
			column: string;
			data_type: string;
			column_default: string | null;
		}>(
			`select table_name || '.' || column_name as column, data_type, column_default
			from information_schema.columns
			where table_schema = 'public' and data_type = 'uuid'
			order by 1`,
		);
		expect(rows.map((r) => r.column)).toEqual([...UUID_COLUMNS].sort());
		for (const row of rows.filter((r) => r.column.endsWith(".id"))) {
			expect(row.column_default, row.column).toBe("uuidv7()");
		}
	});

	it("records the chain in its own journal table", async () => {
		const { rows } = await db.pool.query<{ n: string }>(
			`select count(*)::text as n from "drizzle"."${JOURNAL_TABLE}"`,
		);
		expect(Number(rows[0]?.n)).toBe(SHIPPED_TAGS.length);
	});
});

// 0002 is the first delta a live site upgrades THROUGH: it lands on a database
// full of 1.6-era account rows with no `issuer`. These tests boot a database at
// 0001 only, seed pre-1.7 rows, then run the real `nk-pg-migrate` runner over
// the full chain — the exact path a site's `db:migrate` takes on deploy.
describe("0002_better_auth_1_7 on a pre-1.7 database", () => {
	let root: string;
	let baseline: string;

	const bootAt0001 = async (): Promise<TestDb> =>
		createTestDb({
			migrate: async () => {},
			dependencyMigrations: [{ folder: baseline, table: JOURNAL_TABLE }],
		});

	const seedAccount = async (
		at: TestDb,
		userId: string,
		providerId: string,
		accountId: string,
	): Promise<void> => {
		await at.pool.query(
			`insert into "account" ("id", "accountId", "providerId", "userId") values ($1, $2, $3, $4)`,
			[crypto.randomUUID(), accountId, providerId, userId],
		);
	};

	const seedUser = async (at: TestDb, email: string): Promise<string> => {
		const { rows } = await at.pool.query<{ id: string }>(
			`insert into "user" ("name", "email") values ('u', $1) returning id`,
			[email],
		);
		const id = rows[0]?.id;
		if (!id) throw new Error("seed user failed");
		return id;
	};

	const upgrade = (at: TestDb): ReturnType<typeof runMigrations> =>
		runMigrations({
			pool: at.pool,
			migrationsFolder: MIGRATIONS,
			migrationsTable: JOURNAL_TABLE,
		});

	beforeAll(() => {
		// A chain folder holding only the shipped 0001 (byte-identical, so the
		// runner's hash check sees the same applied file when the full chain runs).
		root = mkdtempSync(join(tmpdir(), "nkauth-0001-"));
		baseline = join(root, "migrations");
		mkdirSync(join(baseline, "meta"), { recursive: true });
		copyFileSync(
			join(MIGRATIONS, "0001_better_auth.sql"),
			join(baseline, "0001_better_auth.sql"),
		);
		writeFileSync(
			join(baseline, "meta", "_journal.json"),
			JSON.stringify({
				version: "7",
				dialect: "postgresql",
				entries: [
					{
						idx: 0,
						version: "7",
						when: 1735689600000,
						tag: "0001_better_auth",
						breakpoints: true,
					},
				],
			}),
		);
	});

	afterAll(() => {
		if (root) rmSync(root, { recursive: true, force: true });
	});

	it("backfills issuer with exactly what better-auth 1.7.2 writes for each provider", async () => {
		const at = await bootAt0001();
		try {
			const alice = await seedUser(at, "alice@acme.test");
			const bob = await seedUser(at, "bob@acme.test");
			await seedAccount(at, alice, "credential", alice);
			await seedAccount(at, alice, "google", "google-sub-1");
			await seedAccount(at, bob, "github", "gh-42");

			const result = await upgrade(at);
			// Every shipped delta after the baseline, in order.
			expect(result.applied).toEqual(
				SHIPPED_TAGS.slice(SHIPPED_TAGS.indexOf("0001_better_auth") + 1),
			);

			const { rows } = await at.pool.query<{
				providerId: string;
				issuer: string;
			}>(`select "providerId", "issuer" from "account" order by "providerId"`);
			expect(rows).toEqual([
				{ providerId: "credential", issuer: "local:credential" },
				{ providerId: "github", issuer: "local:oauth:github" },
				{ providerId: "google", issuer: "https://accounts.google.com" },
			]);
			// The runner is idempotent: a second deploy is a no-op, not a re-run.
			expect((await upgrade(at)).applied).toEqual([]);
		} finally {
			await at.close();
		}
	});

	it("refuses to guess an issuer it cannot derive, naming the provider", async () => {
		const at = await bootAt0001();
		try {
			const carol = await seedUser(at, "carol@acme.test");
			await seedAccount(at, carol, "credential", carol);
			// microsoft's issuer is the token's per-tenant `iss` — not derivable.
			await seedAccount(at, carol, "microsoft", "ms-1");

			// drizzle wraps the Postgres error ("Failed query: …") and keeps the
			// `raise` text on `cause`, which is what `nk-pg-migrate` prints.
			const failure = await upgrade(at).then(
				() => null,
				(error: unknown) => error,
			);
			expect(failure).toBeInstanceOf(Error);
			const cause =
				failure instanceof Error ? (failure.cause ?? failure) : failure;
			expect(cause).toBeInstanceOf(Error);
			expect(cause instanceof Error ? cause.message : "").toMatch(
				/cannot derive account\.issuer for providerId\(s\): microsoft/,
			);
			// Rolled back: nothing applied, the known row was not half-migrated.
			const columns = await columnsOf(at);
			expect(columns.some((c) => c.column_name === "issuer")).toBe(false);
		} finally {
			await at.close();
		}
	});
});

// 0003 is what a site on 1.7.2 upgrades THROUGH to 1.7.3+: the constraint 0002
// set must be gone, and both package versions must keep working against the
// result. These run over the full chain, the way a site's `db:migrate` does.
describe("0003_better_auth_1_7_3 relaxes the 1.7 identity constraint", () => {
	const seedUser = async (email: string): Promise<string> => {
		const { rows } = await db.pool.query<{ id: string }>(
			`insert into "user" ("name", "email") values ('u', $1) returning id`,
			[email],
		);
		const id = rows[0]?.id;
		if (!id) throw new Error("seed user failed");
		return id;
	};

	it("accepts an account row without issuer, as 1.7.3+ writes it", async () => {
		const dave = await seedUser("dave@acme.test");
		const { rows } = await db.pool.query<{ issuer: string | null }>(
			`insert into "account" ("accountId", "providerId", "userId") values ($1::text, 'credential', $1::uuid) returning "issuer"`,
			[dave],
		);
		expect(rows[0]?.issuer).toBeNull();
	});

	it("accepts one account id at two providers, as 1.6 and 1.7.3+ allow", async () => {
		const erin = await seedUser("erin@acme.test");
		for (const provider of ["github", "gitlab"]) {
			await db.pool.query(
				`insert into "account" ("accountId", "providerId", "userId") values ('shared-42', $1, $2)`,
				[provider, erin],
			);
		}
		const { rows } = await db.pool.query<{ n: string }>(
			`select count(*)::text as n from "account" where "accountId" = 'shared-42'`,
		);
		expect(Number(rows[0]?.n)).toBe(2);
	});

	it("still lets 1.7.2 write issuer into the relaxed column", async () => {
		const fay = await seedUser("fay@acme.test");
		const { rows } = await db.pool.query<{ issuer: string | null }>(
			`insert into "account" ("accountId", "providerId", "userId", "issuer") values ($1::text, 'credential', $1::uuid, 'local:credential') returning "issuer"`,
			[fay],
		);
		expect(rows[0]?.issuer).toBe("local:credential");
	});
});

/** A chain folder holding the shipped files up to and including `lastTag`,
 *  byte-identical, so the full chain later sees the same applied hashes. */
const chainUpTo = (root: string, lastTag: string): string => {
	const folder = join(root, "migrations");
	mkdirSync(join(folder, "meta"), { recursive: true });
	const journal = JSON.parse(
		readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8"),
	) as { entries: Array<{ tag: string }> };
	const entries = journal.entries.slice(
		0,
		journal.entries.findIndex((entry) => entry.tag === lastTag) + 1,
	);
	for (const { tag } of entries) {
		copyFileSync(join(MIGRATIONS, `${tag}.sql`), join(folder, `${tag}.sql`));
	}
	writeFileSync(
		join(folder, "meta", "_journal.json"),
		JSON.stringify({ ...journal, entries }),
	);
	return folder;
};

// 0004 lands on two kinds of live database: one still holding the 1.6 `mcp` /
// `oidcProvider` plugin's tables (two of whose names it reuses), and one whose
// site already created the 1.7 tables in its own chain before nk-auth shipped
// them. Both must come out with exactly the 1.7 shape.
describe("0004_oauth_provider on a live database", () => {
	let root: string;
	let at0003: string;

	beforeAll(() => {
		root = mkdtempSync(join(tmpdir(), "nkauth-0003-"));
		at0003 = chainUpTo(root, "0003_better_auth_1_7_3");
	});

	afterAll(() => {
		if (root) rmSync(root, { recursive: true, force: true });
	});

	const bootAt0003 = (): Promise<TestDb> =>
		createTestDb({
			migrate: async () => {},
			dependencyMigrations: [{ folder: at0003, table: JOURNAL_TABLE }],
		});

	const upgrade = (at: TestDb): ReturnType<typeof runMigrations> =>
		runMigrations({
			pool: at.pool,
			migrationsFolder: MIGRATIONS,
			migrationsTable: JOURNAL_TABLE,
		});

	const oauthColumns = async (at: TestDb, table: string): Promise<string[]> =>
		(await columnsOf(at))
			.filter((c) => c.table_name === table)
			.map((c) => c.column_name)
			.sort();

	it("replaces the 1.6 mcp plugin's tables with the 1.7 shape", async () => {
		const at = await bootAt0003();
		try {
			// The 1.6 plugin's schema, as sites created it next to this chain.
			await at.pool.query(
				`create table "oauthApplication" ("id" text primary key, "name" text not null, "clientId" text not null unique, "redirectUrls" text not null, "type" text not null, "createdAt" timestamptz not null, "updatedAt" timestamptz not null)`,
			);
			await at.pool.query(
				`create table "oauthAccessToken" ("id" text primary key, "accessToken" text not null unique, "refreshToken" text not null unique, "clientId" text not null references "oauthApplication" ("clientId") on delete cascade, "scopes" text not null, "createdAt" timestamptz not null, "updatedAt" timestamptz not null)`,
			);
			await at.pool.query(
				`create table "oauthConsent" ("id" text primary key, "clientId" text not null references "oauthApplication" ("clientId") on delete cascade, "userId" text not null, "scopes" text not null, "consentGiven" boolean not null, "createdAt" timestamptz not null, "updatedAt" timestamptz not null)`,
			);
			await at.pool.query(
				`insert into "oauthApplication" values ('a', 'Claude', 'client-1', 'http://localhost/cb', 'public', now(), now())`,
			);

			expect((await upgrade(at)).applied).toEqual(
				SHIPPED_TAGS.slice(SHIPPED_TAGS.indexOf("0004_oauth_provider")),
			);

			const tables = (await columnsOf(at)).map((c) => c.table_name);
			expect(tables).not.toContain("oauthApplication");
			expect(await oauthColumns(at, "oauthAccessToken")).toContain("token");
			expect(await oauthColumns(at, "oauthAccessToken")).not.toContain(
				"accessToken",
			);
			expect(await oauthColumns(at, "oauthConsent")).not.toContain(
				"consentGiven",
			);
		} finally {
			await at.close();
		}
	});

	it("keeps the 1.7 tables and their rows where a site already created them", async () => {
		const at = await bootAt0003();
		try {
			// Better Auth's own DDL for the 1.7 tables, as a site's chain created them.
			const ddl = readFileSync(
				join(MIGRATIONS, "0004_oauth_provider.sql"),
				"utf8",
			)
				.split("--> statement-breakpoint")
				.map((statement) => statement.trim())
				.filter((statement) => statement.startsWith("create table"));
			for (const statement of ddl) await at.pool.query(statement);
			await at.pool.query(
				`insert into "oauthClient" ("id", "clientId", "redirectUris") values ('${crypto.randomUUID()}', 'client-1', '[]')`,
			);

			expect((await upgrade(at)).applied).toEqual(
				SHIPPED_TAGS.slice(SHIPPED_TAGS.indexOf("0004_oauth_provider")),
			);

			const { rows } = await at.pool.query<{ clientId: string }>(
				`select "clientId" from "oauthClient"`,
			);
			expect(rows).toEqual([{ clientId: "client-1" }]);
		} finally {
			await at.close();
		}
	});
});

// 0005 lands on live databases full of text ids, and on sites whose own tables
// hold text foreign keys to "user"(id). It must convert all of it or nothing.
describe("0005_uuid_ids on a live database", () => {
	let root: string;
	let at0004: string;

	beforeAll(() => {
		root = mkdtempSync(join(tmpdir(), "nkauth-0004-"));
		at0004 = chainUpTo(root, "0004_oauth_provider");
	});

	afterAll(() => {
		if (root) rmSync(root, { recursive: true, force: true });
	});

	const bootAt0004 = (): Promise<TestDb> =>
		createTestDb({
			migrate: async () => {},
			dependencyMigrations: [{ folder: at0004, table: JOURNAL_TABLE }],
		});

	const upgrade = (at: TestDb): ReturnType<typeof runMigrations> =>
		runMigrations({
			pool: at.pool,
			migrationsFolder: MIGRATIONS,
			migrationsTable: JOURNAL_TABLE,
		});

	/** The Postgres message of a failed migrate (drizzle keeps it on `cause`). */
	const failureOf = async (at: TestDb): Promise<string> => {
		const failure = await upgrade(at).then(
			() => null,
			(error: unknown) => error,
		);
		const cause = failure instanceof Error ? (failure.cause ?? failure) : failure;
		return cause instanceof Error ? cause.message : "";
	};

	const typeOf = async (at: TestDb, table: string, column: string) => {
		const { rows } = await at.pool.query<{ data_type: string }>(
			"select data_type from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2",
			[table, column],
		);
		return rows[0]?.data_type;
	};

	/** A 0004 database as Better Auth wrote it under `uuidGenerateId`, plus a
	 *  site's own tables holding text foreign keys into it. */
	const seed = async (at: TestDb) => {
		const user = crypto.randomUUID();
		const session = crypto.randomUUID();
		const refresh = crypto.randomUUID();
		await at.pool.query(
			`insert into "user" ("id", "name", "email") values ($1, 'u', 'u@acme.test')`,
			[user],
		);
		await at.pool.query(
			`insert into "session" ("id", "expiresAt", "token", "userId") values ($1, now() + interval '1 day', 'tok', $2)`,
			[session, user],
		);
		await at.pool.query(
			`insert into "account" ("id", "accountId", "providerId", "userId") values ($1, 'google-sub-1', 'google', $2)`,
			[crypto.randomUUID(), user],
		);
		await at.pool.query(
			`insert into "oauthClient" ("id", "clientId", "redirectUris", "userId") values ($1, 'https://client.example/meta.json', '[]', $2)`,
			[crypto.randomUUID(), user],
		);
		await at.pool.query(
			`insert into "oauthRefreshToken" ("id", "token", "clientId", "sessionId", "userId", "expiresAt", "createdAt", "scopes") values ($1, 'rt', 'https://client.example/meta.json', $2, $3, now(), now(), '[]')`,
			[refresh, session, user],
		);
		await at.pool.query(
			`insert into "oauthAccessToken" ("id", "token", "clientId", "sessionId", "userId", "refreshId", "expiresAt", "createdAt", "scopes") values ($1, 'at', 'https://client.example/meta.json', $2, $3, $4, now(), now(), '[]')`,
			[crypto.randomUUID(), session, user, refresh],
		);
		// A reservation tombstone Better Auth keyed on a base64url digest: expired,
		// so dead, and deleted rather than refused.
		await at.pool.query(
			`insert into "verification" ("id", "identifier", "value", "expiresAt") values ('k3Yq0vZx', 'reserve', 'x', now() - interval '1 hour')`,
		);
		// The site's own tables: a text foreign key to "user", and one to that.
		await at.pool.query(
			`create table "deck" ("id" uuid primary key default uuidv7(), "user_id" text not null references "user" ("id") on delete cascade)`,
		);
		await at.pool.query(
			`create table "profile" ("user_id" text primary key references "user" ("id") on delete cascade)`,
		);
		await at.pool.query(
			`create table "profile_note" ("profile_user_id" text references "profile" ("user_id") on delete set null)`,
		);
		await at.pool.query(`insert into "deck" ("user_id") values ($1), ($1)`, [user]);
		await at.pool.query(`insert into "profile" ("user_id") values ($1)`, [user]);
		await at.pool.query(
			`insert into "profile_note" ("profile_user_id") values ($1), (null)`,
			[user],
		);
		return { user, session };
	};

	it("converts text uuids, the site's foreign keys with them, and keeps every row", async () => {
		const at = await bootAt0004();
		try {
			const { user, session } = await seed(at);
			expect((await upgrade(at)).applied).toEqual(
				SHIPPED_TAGS.slice(SHIPPED_TAGS.indexOf("0005_uuid_ids")),
			);

			for (const [table, column] of [
				...UUID_COLUMNS.map((c) => c.split(".")),
				["deck", "user_id"],
				["profile", "user_id"],
				["profile_note", "profile_user_id"],
			]) {
				expect(
					await typeOf(at, table ?? "", column ?? ""),
					`${table}.${column}`,
				).toBe("uuid");
			}
			for (const [table, column] of [
				["account", "accountId"],
				["passkey", "credentialID"],
				["verification", "identifier"],
				["oauthClient", "clientId"],
				["oauthRefreshToken", "authorizationCodeId"],
				["oauthAccessToken", "referenceId"],
			]) {
				expect(
					await typeOf(at, table ?? "", column ?? ""),
					`${table}.${column}`,
				).toBe("text");
			}

			const { rows } = await at.pool.query<{ table: string; n: string }>(
				`select 'session' as table, count(*)::text as n from "session" where "userId" = $1
				union all select 'deck', count(*)::text from "deck" where "user_id" = $1
				union all select 'profile_note', count(*)::text from "profile_note"
				union all select 'access', count(*)::text from "oauthAccessToken" where "sessionId" = $2
				union all select 'verification', count(*)::text from "verification"`,
				[user, session],
			);
			expect(Object.fromEntries(rows.map((r) => [r.table, Number(r.n)]))).toEqual(
				{
					session: 1,
					deck: 2,
					profile_note: 2,
					access: 1,
					verification: 0,
				},
			);

			// The foreign keys came back with their own actions.
			await at.pool.query(`delete from "user" where "id" = $1`, [user]);
			const after = await at.pool.query<{ n: string }>(
				`select (select count(*) from "deck") + (select count(*) from "oauthAccessToken") as n`,
			);
			expect(Number(after.rows[0]?.n)).toBe(0);
			const notes = await at.pool.query<{ profile_user_id: string | null }>(
				`select "profile_user_id" from "profile_note"`,
			);
			expect(notes.rows).toEqual([
				{ profile_user_id: null },
				{ profile_user_id: null },
			]);

			const { rows: fresh } = await at.pool.query<{ id: string }>(
				`insert into "user" ("name", "email") values ('v', 'v@acme.test') returning id`,
			);
			expect(fresh[0]?.id).toMatch(UUID_V7);
		} finally {
			await at.close();
		}
	});

	it("refuses a value that is not a uuid, naming the column and count, and changes nothing", async () => {
		const at = await bootAt0004();
		try {
			await seed(at);
			// A prefixed id, as a site minting `usr_…` into the text column would hold.
			await at.pool.query(
				`insert into "user" ("id", "name", "email") values ('usr_1CcKy4UzdQ9gHKkrqb9mKC', 'p', 'p@acme.test')`,
			);
			await at.pool.query(
				`insert into "deck" ("user_id") values ('usr_1CcKy4UzdQ9gHKkrqb9mKC')`,
			);

			const message = await failureOf(at);
			expect(message).toMatch(/not uuids/);
			expect(message).toContain('"user".id: 1');
			expect(message).toContain("deck.user_id: 1");
			expect(await typeOf(at, "user", "id")).toBe("text");
			expect(await typeOf(at, "deck", "user_id")).toBe("text");
			const { rows } = await at.pool.query<{ n: string }>(
				`select count(*)::text as n from "verification"`,
			);
			expect(Number(rows[0]?.n)).toBe(1);
		} finally {
			await at.close();
		}
	});

	it("refuses while a policy or view depends on a column it must change", async () => {
		const at = await bootAt0004();
		try {
			await seed(at);
			await at.pool.query(
				`create view "deck_owner" as select "user_id" from "deck"`,
			);
			const message = await failureOf(at);
			expect(message).toMatch(/other objects depend on them/);
			expect(message).toContain("deck.user_id (view or rule on deck_owner)");
			expect(await typeOf(at, "user", "id")).toBe("text");
		} finally {
			await at.close();
		}
	});
});

// The configuration the uuid chain requires, end to end on Better Auth itself:
// the database mints every id, and single-use records shape theirs as uuids.
describe("Better Auth on the uuid chain", () => {
	it("signs up with a database-minted UUIDv7 and keeps deterministic ids single-use", async () => {
		const auth = betterAuth({
			database: db.pool,
			secret: "test-secret-that-is-at-least-32-characters",
			baseURL: "http://localhost:3000",
			emailAndPassword: { enabled: true },
			advanced: { database: { generateId: "uuid" } },
		});
		const res = await auth.handler(
			new Request("http://localhost:3000/api/auth/sign-up/email", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					origin: "http://localhost:3000",
				},
				body: JSON.stringify({
					email: "uuid@acme.test",
					password: "correct horse battery",
					name: "U",
				}),
			}),
		);
		expect(res.status).toBe(200);
		const body: unknown = await res.json();
		const userId =
			typeof body === "object" && body !== null && "user" in body
				? (body.user as { id?: unknown }).id
				: undefined;
		expect(userId).toMatch(UUID_V7);

		// The magic-link / email-OTP account promotion lock and OAuth jti guard.
		const { internalAdapter } = await auth.$context;
		const reserve = () =>
			internalAdapter.reserveVerificationValue({
				identifier: `lock:${crypto.randomUUID()}`,
				value: "v",
				expiresAt: new Date(Date.now() + 60_000),
			});
		const identifier = `lock:${crypto.randomUUID()}`;
		const once = () =>
			internalAdapter.reserveVerificationValue({
				identifier,
				value: "v",
				expiresAt: new Date(Date.now() + 60_000),
			});
		expect(await once()).toBe(true);
		expect(await once()).toBe(false);
		expect(await reserve()).toBe(true);
	});
});
