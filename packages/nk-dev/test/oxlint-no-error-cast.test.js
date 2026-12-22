import { describe, expect, it } from "vitest";
import { lint as lintRule, ruleIds } from "./oxlint-harness.js";

const RULE = "nextkit/no-error-cast";
const lint = (source) => lintRule("no-error-cast", source);

describe("no-error-cast", () => {
	it("flags (err as Error).message", () => {
		const out = lint(
			"try {} catch (err) { console.error((err as Error).message); }",
		);
		expect(ruleIds(out)).toEqual([RULE]);
	});

	it("flags (err as Error).name", () => {
		const out = lint(
			'try {} catch (err) { if ((err as Error).name !== "AbortError") {} }',
		);
		expect(ruleIds(out)).toEqual([RULE]);
	});

	it("allows instanceof Error narrowing", () => {
		expect(
			lint(
				"try {} catch (err) { if (err instanceof Error) console.error(err.message); }",
			),
		).toEqual([]);
	});

	it("does not flag other type casts", () => {
		expect(lint("const x = value as CustomError;")).toEqual([]);
	});
});
