/**
 * The shared-secret gate on `/internal/worker/*` and `/internal/cron/*`: the
 * routes a queue, a scheduler or the site's own drain calls, where no session
 * exists. Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; a site's own
 * worker secret travels the same way.
 */
import { timingSafeEqual } from "node:crypto";

/**
 * Whether the request carries `Authorization: Bearer <s>` for one of `secrets`,
 * compared in constant time. Unset and blank secrets are skipped, so with none
 * configured nothing is authorized: the gate fails closed.
 *
 * ```ts
 * if (!verifyBearerSecret(request, [process.env.CRON_SECRET])) {
 *   return Response.json({ error: "Unauthorized" }, { status: 401 });
 * }
 * ```
 */
export const verifyBearerSecret = (
	request: Request,
	secrets: ReadonlyArray<string | null | undefined>,
): boolean => {
	const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "");
	const given = Buffer.from(match?.[1]?.trim() ?? "");
	if (given.length === 0) return false;
	return secrets.some((secret) => {
		const expected = Buffer.from(secret?.trim() ?? "");
		return expected.length === given.length && timingSafeEqual(expected, given);
	});
};

/**
 * The whole gate as a route's first line: `null` when the caller holds one of
 * `secrets`, else the response to return (401, or 500 when none is configured,
 * which is a deployment mistake rather than a bad caller).
 *
 * ```ts
 * const rejected = rejectUnlessBearerSecret(request, [process.env.CRON_SECRET]);
 * if (rejected) return rejected;
 * ```
 */
export const rejectUnlessBearerSecret = (
	request: Request,
	secrets: ReadonlyArray<string | null | undefined>,
): Response | null => {
	if (!secrets.some((secret) => secret?.trim())) {
		return Response.json(
			{ error: "Internal route secret is not configured" },
			{ status: 500 },
		);
	}
	return verifyBearerSecret(request, secrets)
		? null
		: Response.json({ error: "Unauthorized" }, { status: 401 });
};
