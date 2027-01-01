import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { isDisposableEmailDomain } from "disposable-email-domains-js";

/**
 * Which addresses may open an account. Disposable domains are refused: an inbox
 * anyone can mint in a second makes every per-account limit (a trial credit, a
 * quota, a ban) free to reset. The list is the community
 * [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains)
 * list, republished from upstream by `disposable-email-domains-js`.
 */

/** Google's consumer domains. One inbox answers to endless variants of an address
 *  (`+` tags, dots, either domain); Google sign-in returns the canonical address,
 *  so every variant lands on the same user. */
const GOOGLE_MAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

const domainOf = (email: string): string =>
	email
		.slice(email.lastIndexOf("@") + 1)
		.trim()
		.toLowerCase();

/** Why `email` may not be an account's address at all, or null when it may. */
export function disposableEmailRefusal(email: string): string | null {
	return isDisposableEmailDomain(domainOf(email))
		? "Use a permanent email address, not a disposable one."
		: null;
}

/** Why `email` may not sign up with a password, or null when it may. With
 *  `gmailViaGoogle`, a Gmail address must sign up through Google instead. */
export function passwordSignupRefusal(
	email: string,
	{ gmailViaGoogle = false }: SignupEmailPolicyOptions = {},
): string | null {
	if (gmailViaGoogle && GOOGLE_MAIL_DOMAINS.has(domainOf(email)))
		return "Sign up with Google to use a Gmail address.";
	return disposableEmailRefusal(email);
}

export interface SignupEmailPolicyOptions {
	/** Refuse Gmail password sign-ups, so Gmail accounts come through Google.
	 *  Only for a site whose sign-up offers Google. Default false. */
	gmailViaGoogle?: boolean;
}

/** The endpoints that take an address by hand, and the body field holding it.
 *  Social sign-ins reach neither. */
const ADDRESS_FIELD: Record<string, string> = {
	"/sign-up/email": "email",
	"/change-email": "newEmail",
};

/**
 * Enforce {@link passwordSignupRefusal} on `/sign-up/email` and
 * {@link disposableEmailRefusal} on `/change-email`, as a `400` with the reason
 * as its message. Applies to `auth.api.signUpEmail` calls from server code too,
 * so an API sign-up path that goes through Better Auth is covered.
 */
export const signupEmailPolicy = (
	options: SignupEmailPolicyOptions = {},
): BetterAuthPlugin => ({
	id: "nk-signup-email-policy",
	hooks: {
		before: [
			{
				matcher: (ctx) =>
					ctx.path !== undefined && Object.hasOwn(ADDRESS_FIELD, ctx.path),
				handler: createAuthMiddleware(async (ctx) => {
					const field = ADDRESS_FIELD[ctx.path];
					const body: unknown = ctx.body;
					if (!field || typeof body !== "object" || body === null) return;
					const email: unknown = Reflect.get(body, field);
					if (typeof email !== "string" || !email) return;
					const refusal =
						ctx.path === "/sign-up/email"
							? passwordSignupRefusal(email, options)
							: disposableEmailRefusal(email);
					if (refusal)
						throw new APIError("BAD_REQUEST", { message: refusal });
				}),
			},
		],
	},
});
