import { describe, expect, it } from "vitest";
import { rejectUnlessBearerSecret, verifyBearerSecret } from "./bearer.js";

const request = (authorization?: string) =>
	new Request("https://example.test/internal/cron/x", {
		headers: authorization === undefined ? {} : { authorization },
	});

describe("verifyBearerSecret", () => {
	it("accepts the configured secret", () => {
		expect(verifyBearerSecret(request("Bearer s3cret"), ["s3cret"])).toBe(true);
	});

	it("accepts any one of several secrets", () => {
		expect(verifyBearerSecret(request("Bearer cron"), ["worker", "cron"])).toBe(
			true,
		);
	});

	it("rejects a wrong or truncated secret", () => {
		expect(verifyBearerSecret(request("Bearer s3cre"), ["s3cret"])).toBe(false);
		expect(verifyBearerSecret(request("Bearer other"), ["s3cret"])).toBe(false);
	});

	it("rejects a missing header or a non-bearer scheme", () => {
		expect(verifyBearerSecret(request(), ["s3cret"])).toBe(false);
		expect(verifyBearerSecret(request("Basic s3cret"), ["s3cret"])).toBe(false);
		expect(verifyBearerSecret(request("s3cret"), ["s3cret"])).toBe(false);
	});

	it("fails closed when no secret is configured", () => {
		expect(verifyBearerSecret(request("Bearer "), [undefined, ""])).toBe(false);
		expect(verifyBearerSecret(request("Bearer x"), [])).toBe(false);
		expect(verifyBearerSecret(request("Bearer x"), [null, " "])).toBe(false);
	});
});

describe("rejectUnlessBearerSecret", () => {
	it("passes the caller holding the secret", () => {
		expect(
			rejectUnlessBearerSecret(request("Bearer s3cret"), ["s3cret"]),
		).toBeNull();
	});

	it("answers 401 to a wrong secret", () => {
		expect(rejectUnlessBearerSecret(request("Bearer x"), ["s3cret"])?.status).toBe(
			401,
		);
	});

	it("answers 500 when no secret is configured", () => {
		expect(rejectUnlessBearerSecret(request("Bearer x"), [undefined])?.status).toBe(
			500,
		);
	});
});
