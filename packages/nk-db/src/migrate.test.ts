import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	baselineMigrations,
	inspectMigrations,
	MigrationDriftError,
	MigrationOrderError,
	readJournal,
	runMigrations,
} from "./migrate.js";
import { createPgliteServer, type PgliteServer } from "./pglite/index.js";

interface Mig {
	tag: string;
	when: number;
	sql: string;
}

const writeMigrations = (dir: string, migs: Mig[]): void => {
	mkdirSync(join(dir, "meta"), { recursive: true });
	writeFileSync(
		join(dir, "meta", "_journal.json"),
		JSON.stringify({
			version: "7",
			dialect: "postgresql",
			entries: migs.map((m, idx) => ({
				idx,
				version: "7",
				when: m.when,
				tag: m.tag,
				breakpoints: true,
			})),
		}),
	);
	for (const m of migs) writeFileSync(join(dir, `${m.tag}.sql`), m.sql);
};

const freePort = (): Promise<number> =>
	new Promise((resolve, reject) => {
		const srv = createServer();
		srv.once("error", reject);
		srv.listen(0, "127.0.0.1", () => {
			const addr = srv.address();
			const port = typeof addr === "object" && addr ? addr.port : 0;
			srv.close((err) => (err ? reject(err) : resolve(port)));
		});
	});

let server: PgliteServer;
let pool: Pool;
let dir: string;
let cfg: { pool: Pool; migrationsFolder: string };

// One shared pool (max:1) for the file, passed to the migrate functions too.
const q = async <R extends Record<string, unknown>>(
	sql: string,
	params?: unknown[],
): Promise<R[]> => {
	const { rows } = await pool.query<R>(sql, params);
	return rows;
};

// The PGlite socket server is reliable as exactly one instance + one connection
// for the file's lifetime (repeated WASM instances and connection churn both
// destabilise it). So the suite shares ONE pool; plain SQL on the shared
// connection between tests is fine.
beforeAll(async () => {
	dir = mkdtempSync(join(tmpdir(), "nk-migrate-"));
	writeMigrations(dir, [
		{ tag: "0000_a", when: 1000, sql: "CREATE TABLE a (id int primary key);" },
		{ tag: "0001_b", when: 2000, sql: "CREATE TABLE b (id int primary key);" },
	]);
	const port = await freePort();
	server = await createPgliteServer({ port, migrate: async () => {} });
	pool = new Pool({ connectionString: server.databaseUrl, max: 1 });
	cfg = { pool, migrationsFolder: dir };
});

afterAll(async () => {
	await pool.end();
	await server.stop();
	rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
	await q("drop table if exists a, b, c cascade");
	await q("drop schema if exists drizzle cascade");
});

const tables = async (): Promise<string[]> => {
	const rows = await q<{ tablename: string }>(
		"select tablename from pg_tables where schemaname='public' and tablename in ('a','b','c') order by 1",
	);
	return rows.map((r) => r.tablename);
};

/** Record `tags` as applied, at the timestamps the journal gives them. */
const recordApplied = async (folder: string, tags: string[]): Promise<void> => {
	await q('create schema "drizzle"');
	await q(
		'create table "drizzle"."__drizzle_migrations" (id serial primary key, hash text not null, created_at bigint)',
	);
	for (const meta of readJournal(folder).filter((m) => tags.includes(m.tag))) {
		await q(
			'insert into "drizzle"."__drizzle_migrations" (hash, created_at) values ($1,$2)',
			[meta.hash, meta.folderMillis],
		);
	}
};

describe("readJournal", () => {
	it("reads tags + stable sha256 hashes from the journal", () => {
		const metas = readJournal(dir);
		expect(metas.map((m) => m.tag)).toEqual(["0000_a", "0001_b"]);
		expect(metas[0]?.hash).toMatch(/^[0-9a-f]{64}$/);
		expect(metas[0]?.folderMillis).toBe(1000);
		expect(readJournal(dir)[0]?.hash).toBe(metas[0]?.hash);
	});
});

describe("runMigrations", () => {
	it("applies pending on a fresh db, records the journal, then is a clean no-op", async () => {
		const first = await runMigrations(cfg);
		expect(first.applied).toEqual(["0000_a", "0001_b"]);
		expect(await tables()).toEqual(["a", "b"]);

		// Second call: nothing pending → returns early (no migrator re-run).
		const second = await runMigrations(cfg);
		expect(second.applied).toEqual([]);
		expect(await tables()).toEqual(["a", "b"]);

		const status = await inspectMigrations(cfg);
		expect(status.drifted).toBe(false);
		expect(status.pending).toEqual([]);
		expect(status.unreachable).toEqual([]);
		expect(status.journalIssues).toEqual([]);
		expect(status.recorded).toHaveLength(2);
	});

	it("commits each migration on its own, so a later one can use an enum value an earlier one added", async () => {
		const enumDir = mkdtempSync(join(tmpdir(), "nk-migrate-enum-"));
		try {
			// A type created in the same transaction is exempt from 55P04, so it
			// predates the run, as it does on a live database.
			await q("drop type if exists mood");
			await q("create type mood as enum ('ok')");
			writeMigrations(enumDir, [
				{
					tag: "0000_add",
					when: 1000,
					sql: "ALTER TYPE mood ADD VALUE 'great';",
				},
				{
					tag: "0001_use",
					when: 2000,
					sql: "CREATE TABLE c (m mood);\n--> statement-breakpoint\nINSERT INTO c VALUES ('great');",
				},
			]);
			const result = await runMigrations({ pool, migrationsFolder: enumDir });
			expect(result.applied).toEqual(["0000_add", "0001_use"]);
			expect(await tables()).toEqual(["c"]);
			expect(
				(await inspectMigrations({ pool, migrationsFolder: enumDir })).pending,
			).toEqual([]);
		} finally {
			await q("drop table if exists c");
			await q("drop type if exists mood");
			rmSync(enumDir, { recursive: true, force: true });
		}
	});
});

describe("drift detection", () => {
	it("flags a journal whose recorded hashes match no file, and refuses to migrate", async () => {
		// Simulate a regenerated baseline: rows recorded with stale/wrong hashes.
		await q('create schema "drizzle"');
		await q(
			'create table "drizzle"."__drizzle_migrations" (id serial primary key, hash text not null, created_at bigint)',
		);
		await q(
			'insert into "drizzle"."__drizzle_migrations" (hash, created_at) values ($1,$2),($3,$4)',
			["deadbeef".repeat(8), 500, "feedface".repeat(8), 600],
		);

		const status = await inspectMigrations(cfg);
		expect(status.drifted).toBe(true);
		expect(status.drift?.recordedNotInFiles).toHaveLength(2);

		await expect(runMigrations(cfg)).rejects.toBeInstanceOf(MigrationDriftError);
	});

	it("flags an applied migration whose file was edited afterwards, and refuses to migrate", async () => {
		const editedDir = mkdtempSync(join(tmpdir(), "nk-migrate-edited-"));
		try {
			const original = [
				{
					tag: "0000_a",
					when: 1000,
					sql: "CREATE TABLE a (id int primary key);",
				},
				{
					tag: "0001_b",
					when: 2000,
					sql: "CREATE TABLE b (id int primary key);",
				},
			];
			writeMigrations(editedDir, original);
			const appliedHash = readJournal(editedDir)[0]?.hash;
			await recordApplied(editedDir, ["0000_a"]);
			// Someone "fixes" an already-applied migration in place.
			writeMigrations(editedDir, [
				{ tag: "0000_a", when: 1000, sql: "CREATE TABLE a (id bigint);" },
				{
					tag: "0001_b",
					when: 2000,
					sql: "CREATE TABLE b (id int primary key);",
				},
			]);

			const cfgEdited = { pool, migrationsFolder: editedDir };
			const status = await inspectMigrations(cfgEdited);
			expect(status.drifted).toBe(true);
			expect(status.drift?.recordedNotInFiles).toEqual([appliedHash]);

			await expect(runMigrations(cfgEdited)).rejects.toBeInstanceOf(
				MigrationDriftError,
			);
			// Refused in the pre-flight: not even the untouched 0001_b ran.
			expect(await tables()).toEqual([]);
		} finally {
			rmSync(editedDir, { recursive: true, force: true });
		}
	});
});

// drizzle's migrator applies exactly the files whose journal `when` beats the
// newest recorded `created_at`. A file below that mark that was never recorded
// is skipped, not recorded, and not drift — the run reports success having done
// nothing, and the gap is permanent. Two branches merging in the other order
// produce it.
describe("unreachable migrations (the silent-skip trap)", () => {
	let outOfOrderDir: string;

	beforeAll(() => {
		outOfOrderDir = mkdtempSync(join(tmpdir(), "nk-migrate-order-"));
		writeMigrations(outOfOrderDir, [
			{ tag: "0000_a", when: 1000, sql: "CREATE TABLE a (id int primary key);" },
			{ tag: "0001_b", when: 2000, sql: "CREATE TABLE b (id int primary key);" },
			// Generated on a branch cut before 0001_b, merged after it.
			{ tag: "0002_c", when: 1500, sql: "CREATE TABLE c (id int primary key);" },
		]);
	});

	afterAll(() => {
		rmSync(outOfOrderDir, { recursive: true, force: true });
	});

	it("reports the stranded migration as pending and refuses to run", async () => {
		await recordApplied(outOfOrderDir, ["0000_a", "0001_b"]);
		const cfgOut = { pool, migrationsFolder: outOfOrderDir };

		const status = await inspectMigrations(cfgOut);
		// Not drift: the recorded rows still match the files positionally, which
		// is exactly why this used to pass the pre-flight unnoticed.
		expect(status.drifted).toBe(false);
		// Pending by set difference on hash — the timestamp rule would say 0.
		expect(status.pending.map((m) => m.tag)).toEqual(["0002_c"]);
		expect(status.unreachable.map((m) => m.tag)).toEqual(["0002_c"]);
		expect(status.journalIssues).toHaveLength(1);
		expect(status.journalIssues[0]).toContain("0002_c");

		await expect(runMigrations(cfgOut)).rejects.toBeInstanceOf(MigrationOrderError);
		// Refusing means refusing: no DDL ran and no row was recorded on the way
		// out — the failure mode being fixed is a run that records nothing and
		// still reports success.
		expect(await tables()).toEqual([]);
		expect(await q('select 1 from "drizzle"."__drizzle_migrations"')).toHaveLength(
			2,
		);
	});

	it("names the stranded migration and the timestamp to clear", async () => {
		await recordApplied(outOfOrderDir, ["0000_a", "0001_b"]);
		const error = await runMigrations({
			pool,
			migrationsFolder: outOfOrderDir,
		}).catch((e: unknown) => e);

		expect(error).toBeInstanceOf(MigrationOrderError);
		if (!(error instanceof MigrationOrderError)) return;
		expect(error.status.unreachable.map((m) => m.tag)).toEqual(["0002_c"]);
		expect(error.message).toContain("0002_c");
		// The mark to clear is the newest applied `when` (0001_b's).
		expect(error.message).toContain("2000");
	});

	// Raising the stranded entry's `when` is the documented fix precisely
	// because it leaves the .sql — and therefore the hash every database
	// recorded — untouched.
	it("clears once the stranded entry's `when` is raised, with the hash unchanged", async () => {
		const fixedDir = mkdtempSync(join(tmpdir(), "nk-migrate-fixed-"));
		try {
			writeMigrations(fixedDir, [
				{
					tag: "0000_a",
					when: 1000,
					sql: "CREATE TABLE a (id int primary key);",
				},
				{
					tag: "0001_b",
					when: 2000,
					sql: "CREATE TABLE b (id int primary key);",
				},
				{
					tag: "0002_c",
					when: 3000,
					sql: "CREATE TABLE c (id int primary key);",
				},
			]);
			await recordApplied(fixedDir, ["0000_a", "0001_b"]);

			const status = await inspectMigrations({
				pool,
				migrationsFolder: fixedDir,
			});
			expect(status.unreachable).toEqual([]);
			expect(status.journalIssues).toEqual([]);
			expect(status.pending.map((m) => m.tag)).toEqual(["0002_c"]);
			const hashOf = (folder: string) =>
				readJournal(folder).find((m) => m.tag === "0002_c")?.hash;
			expect(hashOf(fixedDir)).toBe(hashOf(outOfOrderDir));
		} finally {
			rmSync(fixedDir, { recursive: true, force: true });
		}
	});

	it("flags a journal whose idx values skip", async () => {
		const dirIdx = mkdtempSync(join(tmpdir(), "nk-migrate-idx-"));
		mkdirSync(join(dirIdx, "meta"), { recursive: true });
		writeFileSync(join(dirIdx, "0000_a.sql"), "CREATE TABLE a (id int);");
		writeFileSync(join(dirIdx, "0002_c.sql"), "CREATE TABLE c (id int);");
		writeFileSync(
			join(dirIdx, "meta", "_journal.json"),
			JSON.stringify({
				version: "7",
				dialect: "postgresql",
				entries: [
					{ idx: 0, when: 1000, tag: "0000_a" },
					{ idx: 2, when: 2000, tag: "0002_c" },
				],
			}),
		);

		// Create the (empty) journal table first: reading a missing one raises
		// 42P01, and pg destroys the connection on any query error — on this
		// file's shared max:1 pool that would strand every later test.
		await recordApplied(dirIdx, []);

		const status = await inspectMigrations({ pool, migrationsFolder: dirIdx });
		expect(status.journalIssues).toHaveLength(1);
		expect(status.journalIssues[0]).toContain("0002_c");
		rmSync(dirIdx, { recursive: true, force: true });
	});
});

describe("baselineMigrations", () => {
	it("records the file chain without running DDL, making runMigrations a no-op", async () => {
		// Schema already correct (built out-of-band, e.g. db:push), journal empty.
		await q("create table a (id int primary key)");
		await q("create table b (id int primary key)");

		const { recorded } = await baselineMigrations(cfg);
		expect(recorded).toEqual(["0000_a", "0001_b"]);

		const status = await inspectMigrations(cfg);
		expect(status.drifted).toBe(false);
		expect(status.pending).toEqual([]);

		// No DDL re-run → still a clean no-op, no "already exists".
		const result = await runMigrations(cfg);
		expect(result.applied).toEqual([]);
	});
});
