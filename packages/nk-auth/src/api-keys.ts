import { type ApiKeyConfigurationOptions, apiKey } from "@better-auth/api-key";
import { z } from "zod";

export interface ApiKeysOptions {
	/** Every key starts with it (`fin_`), so `readApiKey` tells a key from a
	 *  session bearer by looking. Letters, digits, `_` and `-`. */
	prefix: string;
	/** Per-key rate limiting in the database. Off by default: sites rate-limit
	 *  at their edge, and an on limiter writes the key's row on every request. */
	rateLimit?: ApiKeyConfigurationOptions["rateLimit"];
	/** Defaults: no expiry unless the creator asks, at most 365 days. */
	keyExpiration?: ApiKeyConfigurationOptions["keyExpiration"];
}

const PREFIX = /^[A-Za-z0-9_-]{1,32}$/;

/**
 * API keys for external systems (an integrator's server, an MCP client): a
 * revocable, scoped credential that is not a login session. Spread the result
 * into `plugins`; the `apikey` table is in nk-auth's chain (0006).
 *
 * A key acts as the user it references (`references: "user"`) and is never a
 * Better Auth session: `enableSessionForAPIKeys` stays off, so a key cannot
 * reach `/auth/*` (change the email or password, delete the user, mint more
 * keys). The site's API layer verifies it with {@link readApiKey}.
 */
export const apiKeys = (
	options: ApiKeysOptions,
): readonly [ReturnType<typeof apiKey>] => {
	if (!PREFIX.test(options.prefix)) {
		throw new Error(`apiKeys: prefix "${options.prefix}" must match ${PREFIX}`);
	}
	return [
		apiKey({
			references: "user",
			defaultPrefix: options.prefix,
			enableMetadata: true,
			enableSessionForAPIKeys: false,
			startingCharactersConfig: {
				shouldStore: true,
				charactersLength: options.prefix.length + 6,
			},
			rateLimit: options.rateLimit ?? { enabled: false },
			keyExpiration: options.keyExpiration ?? {
				defaultExpiresIn: null,
				maxExpiresIn: 365,
			},
		}),
	] as const;
};

/** The key that authenticated a request, and the user it acts as. */
export interface ApiKeyIdentity {
	keyId: string;
	/** The owning user's raw uuid (`authUserId` / `publicUserId` convert). */
	userId: string;
	email: string;
	name: string | null;
	/** What the key may do, set server-side at creation. Narrows, never widens. */
	permissions: Record<string, string[]> | null;
	/** The site's scoping data (an organization, read-only, ...). */
	metadata: Record<string, unknown> | null;
	expiresAt: Date | null;
}

/**
 * - `absent`: no `Bearer` token with this prefix; fall through to the session.
 * - `invalid`: a key with this prefix that does not verify (unknown, revoked,
 *   disabled, expired, rate-limited); answer 401 (or 429 for `RATE_LIMITED` /
 *   `USAGE_EXCEEDED`), never fall through. `code` is the plugin's error code.
 * - `valid`: the key and its user.
 */
export type ApiKeyRead =
	| { status: "absent" }
	| { status: "invalid"; code: string }
	| { status: "valid"; identity: ApiKeyIdentity };

interface ApiKeyAuth {
	api: {
		verifyApiKey: (context: { body: { key: string } }) => Promise<unknown>;
	};
	$context: Promise<{
		internalAdapter: {
			findUserById: (id: string) => Promise<{ id: string; email: string } | null>;
		};
	}>;
}

const verified = z.object({
	valid: z.boolean(),
	error: z.object({ code: z.string().optional() }).nullish(),
	key: z
		.object({
			id: z.string(),
			referenceId: z.string(),
			name: z.string().nullish(),
			enabled: z.boolean().nullish(),
			permissions: z.record(z.string(), z.array(z.string())).nullish(),
			metadata: z.record(z.string(), z.unknown()).nullish(),
			expiresAt: z.coerce.date().nullish(),
		})
		.nullish(),
});

const BEARER = /^bearer\s+(\S+)\s*$/i;

/**
 * Resolves `Authorization: Bearer <key>` to the key's identity, server-side,
 * with no session. A key carries its `metadata` and `permissions`; scoping
 * (organization, read-only) is the caller's job and only ever narrows what the
 * user may do. Verification writes the key's row (`updatedAt`, and the
 * counters when rate limiting or `remaining` is on) and deletes an expired key.
 */
export const readApiKey = async (
	auth: ApiKeyAuth,
	headers: Headers,
	options: { prefix: string },
): Promise<ApiKeyRead> => {
	const token = BEARER.exec(headers.get("authorization") ?? "")?.[1];
	if (!token?.startsWith(options.prefix)) return { status: "absent" };
	const result = verified.safeParse(
		await auth.api.verifyApiKey({ body: { key: token } }),
	);
	if (!result.success) return { status: "invalid", code: "INVALID_API_KEY" };
	const { valid, error, key } = result.data;
	if (!valid || !key || key.enabled === false) {
		return { status: "invalid", code: error?.code ?? "INVALID_API_KEY" };
	}
	const user = await (
		await auth.$context
	).internalAdapter.findUserById(key.referenceId);
	if (!user) return { status: "invalid", code: "INVALID_REFERENCE_ID_FROM_API_KEY" };
	return {
		status: "valid",
		identity: {
			keyId: key.id,
			userId: user.id,
			email: user.email,
			name: key.name ?? null,
			permissions: key.permissions ?? null,
			metadata: key.metadata ?? null,
			expiresAt: key.expiresAt ?? null,
		},
	};
};
