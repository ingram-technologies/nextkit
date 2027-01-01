import { fileURLToPath } from "node:url";
import { createTestDb, type TestDb } from "@ingram-tech/nk-db/pglite";
import { betterAuth } from "better-auth";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type SignupEmailPolicyOptions, signupEmailPolicy } from "./signup-email.js";

// Sign-ups through a real Better Auth on the shipped chain. Sites rely on the
// policy covering server-side `auth.api.signUpEmail` calls (an API sign-up path),
// so a Better Auth bump that stops running plugin hooks there fails here.

const MIGRATIONS = fileURLToPath(new URL("../migrations", import.meta.url));

let db: TestDb;

const makeAuth = (options?: SignupEmailPolicyOptions) =>
	betterAuth({
		database: db.pool,
		secret: "s".repeat(32),
		baseURL: "http://localhost:3000",
		basePath: "/auth",
		advanced: { database: { generateId: "uuid" } },
		emailAndPassword: { enabled: true },
		plugins: [signupEmailPolicy(options)],
	});

const signUp = (auth: ReturnType<typeof makeAuth>, email: string) =>
	auth.api.signUpEmail({
		body: { email, password: "correct-horse-battery", name: "t" },
	});

beforeAll(async () => {
	db = await createTestDb({
		migrate: async () => {},
		dependencyMigrations: [{ folder: MIGRATIONS, table: "__nkauth_migrations" }],
	});
});

afterAll(async () => {
	await db?.close();
});

describe("signupEmailPolicy", () => {
	it("refuses a disposable domain, whatever its case", async () => {
		await expect(
			signUp(makeAuth(), `${crypto.randomUUID()}@GuerrillaMailBlock.com`),
		).rejects.toMatchObject({
			statusCode: 400,
			body: { message: "Use a permanent email address, not a disposable one." },
		});
	});

	it("refuses a reserved domain that can never receive mail", async () => {
		for (const domain of ["example.org", "mail.example.com", "acme.test"]) {
			await expect(
				signUp(makeAuth(), `${crypto.randomUUID()}@${domain}`),
			).rejects.toMatchObject({
				statusCode: 400,
				body: { message: "Use an email address that can receive mail." },
			});
		}
	});

	it("admits a permanent address", async () => {
		const email = `${crypto.randomUUID()}@ingram.tech`;
		const { user } = await signUp(makeAuth(), email);
		expect(user.email).toBe(email);
	});

	it("sends Gmail through Google only when asked", async () => {
		await expect(
			signUp(
				makeAuth({ gmailViaGoogle: true }),
				`${crypto.randomUUID()}@googlemail.com`,
			),
		).rejects.toMatchObject({
			body: { message: "Sign up with Google to use a Gmail address." },
		});
		const { user } = await signUp(makeAuth(), `${crypto.randomUUID()}@gmail.com`);
		expect(user.email).toMatch(/@gmail\.com$/);
	});
});
