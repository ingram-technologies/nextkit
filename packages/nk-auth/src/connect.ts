/**
 * The outbound connector handshake on `/internal/connect/<provider>/{start,callback}`:
 * a signed, single-use state cookie between the two legs. Sessions, permissions,
 * the token exchange and storage stay in the site. See the README for usage.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { authSecret } from "./keys.js";

const DEFAULT_MAX_AGE_SECONDS = 15 * 60;
const PROVIDER_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

/** Anything with a throwing `parse`, such as a Zod schema. */
export interface ConnectDataSchema<TData> {
	parse: (value: unknown) => TData;
}

export interface ConnectFlowOptions<TData> {
	/** Lowercase provider key; names the cookie and scopes its signature. */
	provider: string;
	/** Signing key for the flow cookie. Default `authSecret()`, read per request. */
	secret?: string | (() => string);
	/** Validates the data the start leg stored. Omit for a flow that carries none. */
	data?: ConnectDataSchema<TData>;
	/** Cookie path, which must cover the callback. Default `/internal/connect/<provider>`. */
	path?: string;
	/** How long the user has to finish at the provider. Default 15 minutes. */
	maxAgeSeconds?: number;
}

export type ConnectStartParams<TData> = {
	/** The provider's authorize (or install) URL, carrying `state`. */
	authorizeUrl: (state: string) => string | URL;
	/** Response for the authorize URL. Default: a redirect; a JSON body for a fetch-started flow. */
	respond?: (authorizeUrl: string) => Response;
} & (undefined extends TData ? { data?: TData } : { data: TData });

export type ConnectCallbackFailure<TData = unknown> =
	/** No flow cookie, a forged or expired one, or a `state` that does not match it. */
	| { ok: false; reason: "invalid_state" }
	/**
	 * The user declined (`error=access_denied`), or the provider reported another
	 * error. `state` was verified, so `data` is the flow's, for the landing page.
	 */
	| {
			ok: false;
			reason: "denied" | "provider_error";
			error: string;
			description: string | null;
			data: TData;
	  }
	| { ok: false; reason: "missing_code"; data: TData };

export interface ConnectCallbackSuccess<TData, TCode> {
	ok: true;
	code: TCode;
	data: TData;
	/** The callback's query, for provider extras (`installation_id`, `shop`, `iss`). */
	params: URLSearchParams;
}

export type ConnectCallbackResult<TData, TCode = string> =
	| ConnectCallbackSuccess<TData, TCode>
	| ConnectCallbackFailure<TData>;

export interface ConnectFlow<TData> {
	/** Start leg: set the flow cookie and send the user to the provider. */
	start: (params: ConnectStartParams<TData>) => Response;
	/**
	 * Callback leg: verify `state` against the flow cookie (before trusting any
	 * provider error, so a forged link cannot put text on the landing page), then
	 * return the code and the data. Responses for both outcomes go through
	 * `redirect` or `clear` so the cookie does not outlive the flow.
	 */
	callback: {
		(request: Request): ConnectCallbackResult<TData>;
		/** For a callback that may carry no code, such as a GitHub App install. */
		(
			request: Request,
			options: { requireCode: false },
		): ConnectCallbackResult<TData, string | null>;
	};
	/** A redirect (absolute or same-origin path) that also clears the flow cookie. */
	redirect: (location: string | URL) => Response;
	/** `response` with the flow cookie cleared, for a non-redirect outcome. */
	clear: (response: Response) => Response;
}

const base64url = (value: Buffer | string) =>
	(typeof value === "string" ? Buffer.from(value) : value).toString("base64url");

const readCookie = (request: Request, name: string): string | null => {
	for (const part of (request.headers.get("cookie") ?? "").split(";")) {
		const separator = part.indexOf("=");
		if (separator !== -1 && part.slice(0, separator).trim() === name) {
			return part.slice(separator + 1).trim();
		}
	}
	return null;
};

const equalStrings = (a: string, b: string) => {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
};

/** A redirect that sets `cookie`; `location` may be a same-origin path. */
const redirectSetting = (location: string | URL, cookie: string): Response =>
	new Response(null, {
		status: 302,
		headers: { location: location.toString(), "set-cookie": cookie },
	});

/** Copy so headers are writable even on an immutable `Response.redirect`. */
const withSetCookie = (response: Response, cookie: string): Response => {
	const copy = new Response(response.body, response);
	copy.headers.append("set-cookie", cookie);
	return copy;
};

/**
 * One flow per provider, defined once at module scope and used by both legs.
 * The package README walks through a full start and callback.
 */
export const defineConnectFlow = <TData = undefined>(
	options: ConnectFlowOptions<TData>,
): ConnectFlow<TData> => {
	const { provider } = options;
	if (!PROVIDER_PATTERN.test(provider)) {
		throw new Error(
			`Connect flow provider must match ${PROVIDER_PATTERN}: ${provider}`,
		);
	}
	const cookieName = `nk_connect_${provider}`;
	const path = options.path ?? `/internal/connect/${provider}`;
	const maxAge = options.maxAgeSeconds ?? DEFAULT_MAX_AGE_SECONDS;
	const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";

	const sign = (payload: string) => {
		const secret =
			typeof options.secret === "function"
				? options.secret()
				: (options.secret ?? authSecret());
		if (!secret) throw new Error(`Connect flow ${provider} has no signing secret`);
		return base64url(
			createHmac("sha256", secret)
				.update(`nk-connect\0${provider}\0${payload}`)
				.digest(),
		);
	};

	const cookie = (value: string, age: number) => {
		// Lax, so the cookie rides the provider's top-level GET back to the callback.
		return `${cookieName}=${value}; Path=${path}; Max-Age=${age}; HttpOnly; SameSite=Lax${secure}`;
	};

	const clear = (response: Response) => withSetCookie(response, cookie("", 0));

	const readFlow = (request: Request): { state: string; data: TData } | null => {
		const raw = readCookie(request, cookieName);
		if (!raw) return null;
		const separator = raw.lastIndexOf(".");
		if (separator === -1) return null;
		const payload = raw.slice(0, separator);
		if (!equalStrings(raw.slice(separator + 1), sign(payload))) return null;
		try {
			const parsed: unknown = JSON.parse(
				Buffer.from(payload, "base64url").toString(),
			);
			if (typeof parsed !== "object" || parsed === null) return null;
			const s: unknown = Reflect.get(parsed, "s");
			const x: unknown = Reflect.get(parsed, "x");
			if (
				typeof s !== "string" ||
				typeof x !== "number" ||
				x * 1000 < Date.now()
			) {
				return null;
			}
			const data = options.data
				? options.data.parse(Reflect.get(parsed, "d"))
				: (undefined as TData);
			return { state: s, data };
		} catch {
			return null;
		}
	};

	const start = (params: ConnectStartParams<TData>): Response => {
		const state = base64url(randomBytes(32));
		const expiresAt = Math.floor(Date.now() / 1000) + maxAge;
		const payload = base64url(
			JSON.stringify({ s: state, d: params.data, x: expiresAt }),
		);
		const url = params.authorizeUrl(state).toString();
		const flowCookie = cookie(`${payload}.${sign(payload)}`, maxAge);
		return params.respond
			? withSetCookie(params.respond(url), flowCookie)
			: redirectSetting(url, flowCookie);
	};

	function callback(request: Request): ConnectCallbackResult<TData>;
	function callback(
		request: Request,
		callbackOptions: { requireCode: false },
	): ConnectCallbackResult<TData, string | null>;
	function callback(
		request: Request,
		callbackOptions?: { requireCode: false },
	): ConnectCallbackResult<TData, string | null> {
		const params = new URL(request.url).searchParams;
		const state = params.get("state");
		const flow = state ? readFlow(request) : null;
		if (!state || !flow || !equalStrings(state, flow.state)) {
			return { ok: false, reason: "invalid_state" };
		}
		const error = params.get("error");
		if (error) {
			return {
				ok: false,
				reason: error === "access_denied" ? "denied" : "provider_error",
				error,
				description: params.get("error_description"),
				data: flow.data,
			};
		}
		const code = params.get("code");
		if (!code && !callbackOptions) {
			return { ok: false, reason: "missing_code", data: flow.data };
		}
		return { ok: true, code, data: flow.data, params };
	}

	return {
		start,
		callback,
		redirect: (location) => redirectSetting(location, cookie("", 0)),
		clear,
	};
};

/**
 * A PKCE pair (RFC 7636, S256): send `challenge` with `code_challenge_method=S256`
 * on the authorize URL, keep `verifier` in the flow data for the token exchange.
 */
export const createPkce = (): { verifier: string; challenge: string } => {
	const verifier = base64url(randomBytes(32));
	return {
		verifier,
		challenge: base64url(createHash("sha256").update(verifier).digest()),
	};
};
