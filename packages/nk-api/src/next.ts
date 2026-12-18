/**
 * Next.js adapter, kept in its own entry (`@ingram-tech/nk-api/next`) so the
 * core stays framework-agnostic (a standalone `@hono/node-server` service uses
 * `app.fetch` directly). A Next route handler is a plain `Request => Response`,
 * so the adapter is just `app.fetch`: no `@hono/vercel` dependency, and it works
 * on hono 4 and 5 alike.
 *
 * ```ts
 * // app/api/v1/[[...route]]/route.ts
 * import { createNextHandlers } from "@ingram-tech/nk-api/next";
 * import { app } from "@/api/http/app";
 * export const { GET, POST, PATCH, PUT, DELETE, OPTIONS } = createNextHandlers(app);
 * ```
 */
/** The slice of a Hono app the handlers need: any `OpenAPIHono` or `Hono` fits. */
export interface FetchApp {
	fetch: (request: Request) => Response | Promise<Response>;
}

/** Wrap a Hono app into the per-verb handlers a Next catch-all route exports.
 *  The app declares its own base path, so the catch-all just forwards. */
export function createNextHandlers(app: FetchApp) {
	const h = (request: Request) => app.fetch(request);
	return { GET: h, POST: h, PATCH: h, PUT: h, DELETE: h, OPTIONS: h, HEAD: h };
}
