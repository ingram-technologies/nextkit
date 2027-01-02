import { fileURLToPath } from "node:url";
import { createTestDb, type TestDb } from "@ingram-tech/nk-db/pglite";
import { betterAuth } from "better-auth";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signupBotCheck } from "./signup-bot.js";

// Sign-ups through a real Better Auth on the shipped chain. The plugin must see
// HTTP sign-ups (ctx.request set) and never server-side auth.api calls, which
// carry no browser signal; a Better Auth bump that changes either fails here.

const MIGRATIONS = fileURLToPath(new URL("../migrations", import.meta.url));
const BASE = "http://localhost:3000";

let db: TestDb;

const makeAuth = (isBot: boolean) =>
	betterAuth({
		database: db.pool,
		secret: "s".repeat(32),
		baseURL: BASE,
		basePath: "/auth",
		advanced: { database: { generateId: "uuid" } },
		emailAndPassword: { enabled: true },
		plugins: [signupBotCheck({ check: async () => ({ isBot }) })],
	});

const httpSignUp = (auth: ReturnType<typeof makeAuth>) =>
	auth.handler(
		new Request(`${BASE}/auth/sign-up/email`, {
			method: "POST",
			headers: { "content-type": "application/json", origin: BASE },
			body: JSON.stringify({
				email: `${crypto.randomUUID()}@ingram.tech`,
				password: "correct-horse-battery",
				name: "t",
			}),
		}),
	);

beforeAll(async () => {
	db = await createTestDb({
		migrate: async () => {},
		dependencyMigrations: [{ folder: MIGRATIONS, table: "__nkauth_migrations" }],
	});
});

afterAll(async () => {
	await db?.close();
});

describe("signupBotCheck", () => {
	it("refuses an HTTP sign-up the check flags", async () => {
		const res = await httpSignUp(makeAuth(true));
		expect(res.status).toBe(403);
		expect(await res.json()).toMatchObject({
			message: "Sign up from the sign-up page in your browser.",
		});
	});

	it("admits an HTTP sign-up the check passes", async () => {
		expect((await httpSignUp(makeAuth(false))).status).toBe(200);
	});

	it("never checks a server-side signUpEmail", async () => {
		const email = `${crypto.randomUUID()}@ingram.tech`;
		const { user } = await makeAuth(true).api.signUpEmail({
			body: { email, password: "correct-horse-battery", name: "t" },
		});
		expect(user.email).toBe(email);
	});
});
