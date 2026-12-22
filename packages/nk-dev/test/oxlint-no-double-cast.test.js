import { describe, expect, it } from "vitest";
import { lint as lintRule, ruleIds } from "./oxlint-harness.js";

const RULE = "nextkit/no-double-cast";
const lint = (source) => lintRule("no-double-cast", source);

describe("no-double-cast", () => {
	it("flags `as unknown as T`", () => {
		const out = lint("const x = value as unknown as Record<string, unknown>;");
		expect(ruleIds(out)).toEqual([RULE]);
	});

	it("flags parenthesized `(value as unknown) as T`", () => {
		const out = lint("const x = (value as unknown) as Foo;");
		expect(ruleIds(out)).toEqual([RULE]);
	});

	it("flags `as any as T`", () => {
		const out = lint("const x = value as any as Foo;");
		expect(ruleIds(out)).toEqual([RULE]);
	});

	it("allows a single `as T` cast", () => {
		expect(lint("const x = value as Record<string, unknown>;")).toEqual([]);
	});

	it("allows `as const` and widening to `as unknown`", () => {
		expect(lint("const x = { a: 1 } as const; const y = x as unknown;")).toEqual(
			[],
		);
	});
});
