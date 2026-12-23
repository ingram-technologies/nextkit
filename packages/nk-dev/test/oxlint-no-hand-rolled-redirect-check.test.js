import { describe, expect, it } from "vitest";
import { lint as lintRule, ruleIds } from "./oxlint-harness.js";

const RULE = "nextkit/no-hand-rolled-redirect-check";
const lint = (source, filename) =>
	lintRule("no-hand-rolled-redirect-check", source, filename ? { filename } : {});

describe("no-hand-rolled-redirect-check", () => {
	it("flags the check a consuming site's /login shipped (open redirect via /\\evil.com)", () => {
		const out = lint(
			`import { redirect } from "next/navigation";
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ redirectTo?: string }> }) {
	const { redirectTo } = await searchParams;
	const target =
		redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
			? redirectTo
			: "/plans";
	redirect(target);
}`,
			"page.tsx",
		);
		expect(ruleIds(out)).toEqual([RULE]);
		expect(out[0]?.message).toContain("@ingram-tech/nk-auth/redirect");
	});

	it.each([
		[
			"optional chaining",
			`const ok = (next?: string) => next?.startsWith("/") && !next.startsWith("//");`,
		],
		[
			"De Morgan form",
			`const bad = (raw: string) => !raw.startsWith("/") || raw.startsWith("//");`,
		],
		[
			"a one-character patch",
			`const ok = (raw: string) => raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\\\");`,
		],
		[
			"two guards in one function",
			`function safe(raw: string) {
	if (!raw.startsWith("/")) return null;
	if (raw.startsWith("//") || raw.startsWith("/\\\\")) return null;
	return raw;
}`,
		],
		[
			"a member subject",
			`const ok = params.next.startsWith("/") && !params.next.startsWith("//");`,
		],
		["a lookahead regex", `const ok = (raw: string) => /^\\/(?!\\/)/.test(raw);`],
		["a lookahead class regex", `const s = z.string().regex(/^\\/(?![/\\\\])/);`],
	])("flags %s", (_, source) => {
		expect(ruleIds(lint(source))).toEqual([RULE]);
	});

	it.each([
		[
			"a lone // check (a comment scanner)",
			`const c = (line: string) => line.startsWith("*") || line.startsWith("//");`,
		],
		[
			"both tests un-negated (a tokenizer)",
			`function kind(s: string) {
	if (s.startsWith("//")) return "line";
	if (s.startsWith("/")) return "slash";
	return "other";
}`,
		],
		["different subjects", `const x = a.startsWith("/") && !b.startsWith("//");`],
		[
			"the two halves in different functions",
			`const isPath = (s: string) => s.startsWith("/");
const notProto = (s: string) => !s.startsWith("//");`,
		],
		[
			"safeNext itself",
			`import { safeNext } from "@ingram-tech/nk-auth/redirect"; const t = safeNext(next) ?? "/";`,
		],
		["a route regex that is not about //", `const r = /^\\/(?!api\\/)/;`],
		[
			"a plain internal redirect",
			`import { redirect } from "next/navigation"; redirect("/dashboard");`,
		],
	])("allows %s", (_, source) => {
		expect(lint(source)).toEqual([]);
	});
});
