import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";

/**
 * A password reset is how someone takes an account back, so it ends what the
 * previous holder of the password could still use without it.
 *
 * - **Sessions**: `emailAndPassword.revokeSessionsOnPasswordReset` defaults to
 *   true (Better Auth's default is false). A site that sets it keeps its value.
 * - **OAuth grants** the site issued as an authorization server (`./mcp`):
 *   the user's consents are deleted and their access and refresh tokens marked
 *   revoked, so a connected client neither keeps calling nor mints new tokens.
 *   A no-op on a site without the oauth-provider tables.
 *
 * nk-auth never sets `emailAndPassword.onPasswordReset`: that slot stays the
 * site's, for what only the site knows about (channels, devices, its own
 * tokens), and Better Auth runs it on the same resets.
 *
 * Covers the reset endpoints that consume a reset credential: core
 * `/reset-password` and email-otp's `/email-otp/reset-password`.
 */
export const revokeOnPasswordReset = (): BetterAuthPlugin => {
	// Who is resetting, resolved before the endpoint consumes the token and
	// read after it succeeded. Keyed by the per-dispatch context object the
	// before and after hooks share (pinned by password-reset.test.ts).
	const pending = new WeakMap<object, string>();

	return {
		id: "nk-revoke-on-password-reset",
		// Merged under the site's options: a value the site set wins, and
		// `enabled: false` is Better Auth's own default, never an override.
		init: () => ({
			options: {
				emailAndPassword: {
					enabled: false,
					revokeSessionsOnPasswordReset: true,
				},
			},
		}),
		hooks: {
			before: [
				{
					matcher: isReset,
					handler: createAuthMiddleware(async (ctx) => {
						const resolve = RESOLVERS[ctx.path];
						const userId = resolve ? await resolve(ctx) : null;
						if (userId) pending.set(ctx.context, userId);
					}),
				},
			],
			after: [
				{
					matcher: isReset,
					handler: createAuthMiddleware(async (ctx) => {
						const userId = pending.get(ctx.context);
						pending.delete(ctx.context);
						if (!userId || isAPIError(ctx.context.returned)) return;
						await revokeOAuthGrants(ctx.context, userId);
					}),
				},
			],
		},
	};
};

const isReset = (ctx: { path?: string }): boolean =>
	ctx.path !== undefined && Object.hasOwn(RESOLVERS, ctx.path);

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

const bodyString = (ctx: HookContext, key: string): string | null => {
	const body: unknown = ctx.body;
	if (typeof body !== "object" || body === null || !(key in body)) return null;
	const value: unknown = Reflect.get(body, key);
	return typeof value === "string" && value ? value : null;
};

const RESOLVERS: Record<string, (ctx: HookContext) => Promise<string | null>> = {
	"/reset-password": async (ctx) => {
		const query: unknown = ctx.query;
		const fromQuery =
			typeof query === "object" && query !== null && "token" in query
				? query.token
				: undefined;
		const token =
			bodyString(ctx, "token") ??
			(typeof fromQuery === "string" ? fromQuery : null);
		if (!token) return null;
		const verification = await ctx.context.internalAdapter.findVerificationValue(
			`reset-password:${token}`,
		);
		return verification?.value ?? null;
	},
	"/email-otp/reset-password": async (ctx) => {
		const email = bodyString(ctx, "email");
		if (!email) return null;
		const found = await ctx.context.internalAdapter.findUserByEmail(
			email.toLowerCase(),
		);
		return found?.user.id ?? null;
	},
};

const revokeOAuthGrants = async (
	context: HookContext["context"],
	userId: string,
): Promise<void> => {
	const { adapter, tables } = context;
	const byUser = [{ field: "userId", value: userId }];
	const live = [...byUser, { field: "revoked", value: null }];
	const revoked = new Date();
	if (tables.oauthConsent) {
		await adapter.deleteMany({ model: "oauthConsent", where: byUser });
	}
	if (tables.oauthRefreshToken) {
		await adapter.updateMany({
			model: "oauthRefreshToken",
			where: live,
			update: { revoked },
		});
	}
	if (tables.oauthAccessToken) {
		await adapter.updateMany({
			model: "oauthAccessToken",
			where: live,
			update: { revoked },
		});
	}
};
