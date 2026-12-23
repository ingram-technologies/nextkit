import { fileURLToPath } from "node:url";
import { createTestDb, type TestDb } from "@ingram-tech/nk-db/pglite";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins/jwt";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mcpAuthServer } from "./mcp.js";
import { revokeOnPasswordReset } from "./password-reset.js";

// Password resets through a real Better Auth on the shipped chain. The plugin
// rides on Better Auth's hook pipeline (the before and after hooks of one
// dispatch share its context object); a Better Auth bump that changes that
// fails here rather than silently leaving grants live.

const MIGRATIONS = fileURLToPath(new URL("../migrations", import.meta.url));
const BASE = "http://localhost:3000";
const CLIENT_ID = "test-client";

let db: TestDb;
const tokens = new Map<string, string>();
const otps = new Map<string, string>();
const siteResets: string[] = [];

const makeAuth = (
	database: TestDb["pool"],
	{
		mcp = true,
		standalone = false,
		emailAndPassword = {},
	}: {
		mcp?: boolean;
		standalone?: boolean;
		emailAndPassword?: Partial<NonNullable<BetterAuthOptions["emailAndPassword"]>>;
	} = {},
) =>
	betterAuth({
		database,
		secret: "s".repeat(32),
		baseURL: BASE,
		basePath: "/auth",
		advanced: { database: { generateId: "uuid" } },
		emailAndPassword: {
			enabled: true,
			sendResetPassword: async ({ user, token }) => {
				tokens.set(user.email, token);
			},
			// The site's own revocations: nk-auth leaves this slot alone.
			onPasswordReset: async ({ user }) => {
				siteResets.push(user.email);
			},
			...emailAndPassword,
		},
		plugins: [
			jwt(),
			emailOTP({
				sendVerificationOTP: async ({ email, otp }) => {
					otps.set(email, otp);
				},
			}),
			...(mcp
				? mcpAuthServer({
						resource: `${BASE}/mcp`,
						loginPage: "/login",
						consentPage: "/consent",
					})
				: []),
			...(standalone ? [revokeOnPasswordReset()] : []),
		],
	});
let auth: ReturnType<typeof makeAuth>;

beforeAll(async () => {
	db = await createTestDb({
		migrate: async () => {},
		dependencyMigrations: [{ folder: MIGRATIONS, table: "__nkauth_migrations" }],
	});
	auth = makeAuth(db.pool);
	await db.pool.query(
		`insert into "oauthClient" ("clientId", "redirectUris") values ($1, '["http://localhost:9/cb"]')`,
		[CLIENT_ID],
	);
});

afterAll(async () => {
	await db?.close();
});

/** A signed-up user with a session, a consent and a live token pair. */
const connectedUser = async (): Promise<{ id: string; email: string }> => {
	const email = `${crypto.randomUUID()}@example.com`;
	const { user } = await auth.api.signUpEmail({
		body: { email, password: "correct-horse-battery", name: "t" },
	});
	const now = new Date();
	await db.pool.query(
		`insert into "oauthConsent" ("clientId", "userId", scopes, "createdAt", "updatedAt")
		 values ($1, $2, '[]', $3, $3)`,
		[CLIENT_ID, user.id, now],
	);
	const refresh = await db.pool.query<{ id: string }>(
		`insert into "oauthRefreshToken" (token, "clientId", "userId", "expiresAt", "createdAt", scopes)
		 values ($1, $2, $3, $4, $5, '[]') returning id`,
		[crypto.randomUUID(), CLIENT_ID, user.id, new Date(now.getTime() + 864e5), now],
	);
	await db.pool.query(
		`insert into "oauthAccessToken" (token, "clientId", "userId", "refreshId", "expiresAt", "createdAt", scopes)
		 values ($1, $2, $3, $4, $5, $6, '[]')`,
		[
			crypto.randomUUID(),
			CLIENT_ID,
			user.id,
			refresh.rows[0]?.id,
			new Date(now.getTime() + 36e5),
			now,
		],
	);
	return { id: user.id, email };
};

const access = async (userId: string) => {
	const { rows } = await db.pool.query<{
		sessions: number;
		consents: number;
		refresh: number;
		access: number;
	}>(
		`select
			(select count(*)::int from "session" where "userId" = $1) as sessions,
			(select count(*)::int from "oauthConsent" where "userId" = $1) as consents,
			(select count(*)::int from "oauthRefreshToken" where "userId" = $1 and revoked is null) as refresh,
			(select count(*)::int from "oauthAccessToken" where "userId" = $1 and revoked is null) as access`,
		[userId],
	);
	return rows[0];
};

const LIVE = { sessions: 1, consents: 1, refresh: 1, access: 1 };
const NONE = { sessions: 0, consents: 0, refresh: 0, access: 0 };

const resetToken = async (instance: typeof auth, email: string): Promise<string> => {
	await instance.api.requestPasswordReset({ body: { email } });
	const token = tokens.get(email);
	if (!token) throw new Error("no reset token");
	return token;
};

describe("revokeOnPasswordReset (in mcpAuthServer)", () => {
	it("ends the user's sessions and OAuth grants, nobody else's, and runs the site's onPasswordReset", async () => {
		const user = await connectedUser();
		const bystander = await connectedUser();

		await auth.api.resetPassword({
			body: {
				newPassword: "a-new-long-password",
				token: await resetToken(auth, user.email),
			},
		});

		expect(await access(user.id)).toEqual(NONE);
		expect(await access(bystander.id)).toEqual(LIVE);
		expect(siteResets).toContain(user.email);
	});

	it("covers the email-otp reset", async () => {
		const user = await connectedUser();
		await auth.api.requestPasswordResetEmailOTP({ body: { email: user.email } });
		const otp = otps.get(user.email);
		if (!otp) throw new Error("no otp");

		await auth.api.resetPasswordEmailOTP({
			body: { email: user.email, otp, password: "a-new-long-password" },
		});

		expect(await access(user.id)).toEqual(NONE);
	});

	it("revokes nothing when the reset fails", async () => {
		const user = await connectedUser();
		const token = await resetToken(auth, user.email);

		await expect(
			auth.api.resetPassword({ body: { newPassword: "short", token } }),
		).rejects.toThrow();

		expect(await access(user.id)).toEqual(LIVE);
	});

	it("keeps sessions when the site sets revokeSessionsOnPasswordReset: false", async () => {
		const keepSessions = makeAuth(db.pool, {
			emailAndPassword: { revokeSessionsOnPasswordReset: false },
		});
		const user = await connectedUser();

		await keepSessions.api.resetPassword({
			body: {
				newPassword: "a-new-long-password",
				token: await resetToken(keepSessions, user.email),
			},
		});

		expect(await access(user.id)).toEqual({ ...NONE, sessions: 1 });
	});

	it("ends sessions on a site that is not an OAuth server", async () => {
		const plain = makeAuth(db.pool, { mcp: false, standalone: true });
		const user = await connectedUser();

		await plain.api.resetPassword({
			body: {
				newPassword: "a-new-long-password",
				token: await resetToken(plain, user.email),
			},
		});

		// Without the oauth-provider schema the grants are not its to touch.
		expect(await access(user.id)).toEqual({ ...LIVE, sessions: 0 });
	});

	it("is what ends them: without it, a reset leaves everything live", async () => {
		const bare = makeAuth(db.pool, { mcp: false });
		const user = await connectedUser();

		await bare.api.resetPassword({
			body: {
				newPassword: "a-new-long-password",
				token: await resetToken(bare, user.email),
			},
		});

		expect(await access(user.id)).toEqual(LIVE);
	});
});
