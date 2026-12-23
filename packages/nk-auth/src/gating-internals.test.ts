import { describe, expect, it } from "vitest";
import { signInUrl } from "./gating-internals.js";

describe("signInUrl", () => {
	it("drops an unsafe next instead of propagating it", () => {
		expect(signInUrl("/login", { next: "/\\evil.com" })).toBe("/login");
		const kept = new URL(
			signInUrl("/login", { next: "/ok", stale: true }),
			"http://h",
		);
		expect(kept.pathname).toBe("/login");
		expect(kept.searchParams.get("next")).toBe("/ok");
		expect(kept.searchParams.get("stale")).toBe("1");
	});
});
