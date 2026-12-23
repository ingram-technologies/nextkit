import { describe, expect, it } from "vitest";
import { safeNext } from "./redirect.js";

describe("safeNext", () => {
	it("accepts plain internal paths", () => {
		expect(safeNext("/dashboard")).toBe("/dashboard");
		expect(safeNext("/app/settings?tab=a&b=c")).toBe("/app/settings?tab=a&b=c");
	});

	it("rejects empty, external, and protocol-relative values", () => {
		expect(safeNext(null)).toBeNull();
		expect(safeNext(undefined)).toBeNull();
		expect(safeNext("")).toBeNull();
		expect(safeNext("https://evil.com/x")).toBeNull();
		expect(safeNext("evil.com")).toBeNull();
		expect(safeNext("//evil.com/x")).toBeNull();
	});

	it("rejects backslash forms browsers treat as protocol-relative", () => {
		// WHATWG URL: \ is / for http(s), so these all resolve off-origin.
		expect(safeNext("/\\evil.com")).toBeNull();
		expect(safeNext("\\/evil.com")).toBeNull();
		expect(safeNext("/\\/evil.com")).toBeNull();
		expect(safeNext("/x\\y")).toBeNull();
	});

	it("rejects ASCII control characters the URL parser would strip", () => {
		// URLSearchParams has already percent-decoded, so a %2F%09%2Fevil.com
		// arrives here as "/\t/evil.com" and would collapse to //evil.com.
		expect(safeNext("/\t/evil.com")).toBeNull();
		expect(safeNext("/\n/evil.com")).toBeNull();
		expect(safeNext("/\r/evil.com")).toBeNull();
		expect(safeNext("/x\u0000y")).toBeNull();
		expect(safeNext("/x\u007fy")).toBeNull();
	});

	it("refuses excluded prefixes at a segment boundary, ignoring the query", () => {
		const exclude = ["/auth", "/login"];
		expect(safeNext("/auth", { exclude })).toBeNull();
		expect(safeNext("/auth/sign-in?x=1", { exclude })).toBeNull();
		expect(safeNext("/login?next=/x", { exclude })).toBeNull();
		expect(safeNext("/login#top", { exclude })).toBeNull();
		expect(safeNext("/authors", { exclude })).toBe("/authors");
		expect(safeNext("/plans?from=/login", { exclude })).toBe("/plans?from=/login");
	});
});
