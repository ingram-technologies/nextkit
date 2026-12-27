import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPkce, defineConnectFlow } from "./connect.js";

const flow = defineConnectFlow({
	provider: "acme",
	secret: "test-secret",
	data: {
		parse: (value: unknown) => {
			const orgId: unknown =
				typeof value === "object" && value !== null
					? Reflect.get(value, "orgId")
					: undefined;
			if (typeof orgId !== "string") throw new Error("orgId");
			return { orgId };
		},
	},
});

const setCookieOf = (response: Response) => response.headers.get("set-cookie") ?? "";

/** The `name=value` pair a browser would send back for a Set-Cookie header. */
const cookiePair = (response: Response) => setCookieOf(response).split(";")[0] ?? "";

const INVALID_STATE = { ok: false, reason: "invalid_state" };

/** Run a start leg and keep what the browser carries to the callback. */
const startFlow = (
	start: (params: { authorizeUrl: (s: string) => string }) => Response = (params) =>
		flow.start({ data: { orgId: "org_1" }, ...params }),
) => {
	let state = "";
	const response = start({
		authorizeUrl: (s) => {
			state = s;
			return `https://provider.test/authorize?state=${s}`;
		},
	});
	return { response, state, cookie: cookiePair(response) };
};

const callbackRequest = (query: string, cookie?: string) =>
	new Request(`https://site.test/internal/connect/acme/callback?${query}`, {
		headers: cookie ? { cookie } : {},
	});

/** The callback a provider sends back for a started flow, plus `extra` params. */
const returnFrom = (
	started: { state: string; cookie: string },
	extra = "code=abc",
	cookie = started.cookie,
) => callbackRequest(`${extra}&state=${started.state}`, cookie);

afterEach(() => {
	vi.useRealTimers();
});

describe("start", () => {
	it("redirects to the provider with a fresh state and a scoped, httpOnly cookie", () => {
		const first = startFlow();
		const second = startFlow();
		expect(first.response.status).toBe(302);
		expect(first.response.headers.get("location")).toBe(
			`https://provider.test/authorize?state=${first.state}`,
		);
		expect(first.state).not.toBe(second.state);
		const header = setCookieOf(first.response);
		expect(header).toMatch(/^nk_connect_acme=/);
		expect(header).toContain("Path=/internal/connect/acme");
		expect(header).toContain("HttpOnly");
		expect(header).toContain("SameSite=Lax");
	});

	it("sets the cookie on a custom response, such as JSON for a fetch-started flow", async () => {
		const response = flow.start({
			data: { orgId: "org_1" },
			authorizeUrl: () => "https://provider.test/authorize",
			respond: (url) => Response.json({ url }),
		});
		expect(await response.json()).toEqual({
			url: "https://provider.test/authorize",
		});
		expect(setCookieOf(response)).toMatch(/^nk_connect_acme=/);
	});
});

describe("callback", () => {
	it("returns the code and the data when state matches the cookie", () => {
		const result = flow.callback(returnFrom(startFlow()));
		expect(result).toMatchObject({
			ok: true,
			code: "abc",
			data: { orgId: "org_1" },
		});
	});

	it("refuses a missing, mismatched, tampered or foreign cookie", () => {
		const started = startFlow();
		const { state, cookie } = started;
		const other = startFlow();
		const [name, value = ""] = cookie.split("=");
		const [payload = "", signature = ""] = value.split(".");
		const forgedPayload = Buffer.from(
			JSON.stringify({ s: state, d: { orgId: "org_victim" }, x: 9e9 }),
		).toString("base64url");
		const otherProvider = defineConnectFlow({
			provider: "other",
			secret: "test-secret",
		});
		const otherSecret = defineConnectFlow({ provider: "acme", secret: "rotated" });
		for (const [checker, request] of [
			[flow, callbackRequest(`code=abc&state=${state}`)],
			[flow, returnFrom(other, "code=abc", cookie)],
			[flow, callbackRequest("code=abc", cookie)],
			[
				flow,
				returnFrom(
					started,
					"code=abc",
					`${name}=${forgedPayload}.${signature}`,
				),
			],
			[flow, returnFrom(started, "code=abc", `${name}=${payload}.x${signature}`)],
			[
				otherProvider,
				returnFrom(started, "code=abc", `nk_connect_other=${value}`),
			],
			[otherSecret, returnFrom(started)],
		] as const) {
			expect(checker.callback(request)).toEqual(INVALID_STATE);
		}
	});

	it("refuses an expired flow", () => {
		vi.useFakeTimers();
		const started = startFlow();
		vi.advanceTimersByTime(16 * 60 * 1000);
		expect(flow.callback(returnFrom(started))).toEqual(INVALID_STATE);
	});

	it("refuses data that no longer fits the schema", () => {
		const loose = defineConnectFlow({ provider: "acme", secret: "test-secret" });
		expect(flow.callback(returnFrom(startFlow(loose.start)))).toEqual(
			INVALID_STATE,
		);
	});

	it("reports a declined or failed authorization only for a genuine flow", () => {
		const started = startFlow();
		expect(flow.callback(returnFrom(started, "error=access_denied"))).toEqual({
			ok: false,
			reason: "denied",
			error: "access_denied",
			description: null,
			data: { orgId: "org_1" },
		});
		expect(
			flow.callback(
				returnFrom(started, "error=server_error&error_description=down"),
			),
		).toEqual({
			ok: false,
			reason: "provider_error",
			error: "server_error",
			description: "down",
			data: { orgId: "org_1" },
		});
		expect(
			flow.callback(
				callbackRequest("error=x&error_description=call+us", started.cookie),
			),
		).toEqual(INVALID_STATE);
	});

	it("requires a code unless told otherwise", () => {
		const request = returnFrom(startFlow(), "installation_id=7");
		expect(flow.callback(request)).toEqual({
			ok: false,
			reason: "missing_code",
			data: { orgId: "org_1" },
		});
		const result = flow.callback(request, { requireCode: false });
		expect(result).toMatchObject({ ok: true, code: null });
		expect(result.ok && result.params.get("installation_id")).toBe("7");
	});
});

describe("redirect and clear", () => {
	it("expire the flow cookie on the same path", () => {
		for (const response of [
			flow.redirect("/settings?connected=acme"),
			flow.clear(Response.redirect("https://site.test/settings")),
		]) {
			expect(setCookieOf(response)).toMatch(
				/^nk_connect_acme=; Path=\/internal\/connect\/acme; Max-Age=0/,
			);
		}
		expect(flow.redirect("/settings").headers.get("location")).toBe("/settings");
	});
});

describe("defineConnectFlow", () => {
	it("rejects a provider key that cannot name a cookie", () => {
		expect(() => defineConnectFlow({ provider: "Acme Co", secret: "s" })).toThrow();
	});

	it("signs with BETTER_AUTH_SECRET by default", () => {
		vi.stubEnv("BETTER_AUTH_SECRET", "a".repeat(32));
		const signed = defineConnectFlow({ provider: "acme" });
		const started = startFlow(signed.start);
		expect(signed.callback(returnFrom(started)).ok).toBe(true);
		vi.stubEnv("BETTER_AUTH_SECRET", "b".repeat(32));
		expect(signed.callback(returnFrom(started))).toEqual(INVALID_STATE);
		vi.unstubAllEnvs();
	});

	it("fails closed without a secret", () => {
		const unsigned = defineConnectFlow({ provider: "acme", secret: () => "" });
		expect(() =>
			unsigned.start({ authorizeUrl: () => "https://provider.test" }),
		).toThrow();
	});
});

describe("createPkce", () => {
	it("derives an S256 challenge from a fresh verifier", () => {
		const { verifier, challenge } = createPkce();
		expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(challenge).toBe(
			createHash("sha256").update(verifier).digest("base64url"),
		);
		expect(createPkce().verifier).not.toBe(verifier);
	});
});
