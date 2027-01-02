import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";

/**
 * Refuse sign-ups a bot check flags. Scripted sign-ups call `/sign-up/email`
 * directly; a browser running the site's sign-up page carries the signal an
 * invisible check (Vercel BotID) reads, and a bare HTTP client does not.
 *
 * `check` is the site's bot check, typically `checkBot` from
 * `@ingram-tech/nk-forms`. nk-auth takes it as a parameter rather than
 * depending on it. Only HTTP sign-ups are checked: a server-side
 * `auth.api.signUpEmail` call (an API sign-up path, a form handler with its own
 * bot gate) carries no browser signal to check.
 *
 * The site must protect the same path on the client, or every real sign-up
 * reads as a bot:
 *
 *   initBotId({ protect: [{ path: "/auth/sign-up/email", method: "POST" }] });
 */
export const signupBotCheck = (options: {
	check: () => Promise<{ isBot: boolean }>;
}): BetterAuthPlugin => ({
	id: "nk-signup-bot-check",
	hooks: {
		before: [
			{
				matcher: (ctx) =>
					ctx.path === "/sign-up/email" && ctx.request !== undefined,
				handler: createAuthMiddleware(async () => {
					if ((await options.check()).isBot) {
						throw new APIError("FORBIDDEN", {
							message: "Sign up from the sign-up page in your browser.",
						});
					}
				}),
			},
		],
	},
});
