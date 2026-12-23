/**
 * Post-sign-in redirect validation. Zero-`next` so a client component (a
 * sign-in form reading `?next=`) can import it as well as the server helpers
 * and the middleware.
 *
 * It lives in nk-auth because the sign-in `next` param is where every site
 * meets it. If nextkit grows a security package (redirects, URL and HTML
 * safety), this module moves there and nk-auth re-exports it.
 */

export interface SafeNextOptions {
	/**
	 * Path prefixes never to redirect to, matched on the pathname at a segment
	 * boundary (`/auth` refuses `/auth` and `/auth/x`, not `/authors`). Pass the
	 * sign-in surface itself so a redirect cannot loop.
	 */
	exclude?: readonly string[];
}

const isUnderPrefix = (pathname: string, prefix: string) =>
	pathname === prefix || pathname.startsWith(`${prefix}/`);

/**
 * Accept only an internal, non-protocol-relative path as a post-login redirect,
 * so `next` can never be turned into an open redirect to another origin.
 * Returns the value unchanged when safe, else null.
 *
 * Beyond the `//` check, backslashes and ASCII controls must also be rejected:
 * browsers treat `\` as `/` in http(s) URLs (so `/\evil.com` resolves to
 * `https://evil.com/`) and the URL parser strips tab/newline (so an encoded
 * `/\t/evil.com` collapses to `//evil.com`).
 */
export function safeNext(
	value: string | null | undefined,
	options: SafeNextOptions = {},
): string | null {
	if (!value) return null;
	// oxlint-disable-next-line nextkit/no-hand-rolled-redirect-check -- this is the check the rule points to
	if (!value.startsWith("/") || value.startsWith("//")) return null;
	// oxlint-disable-next-line no-control-regex -- rejecting control chars is the point
	if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;
	const pathname = value.split(/[?#]/, 1)[0] ?? value;
	if (options.exclude?.some((prefix) => isUnderPrefix(pathname, prefix))) {
		return null;
	}
	return value;
}
