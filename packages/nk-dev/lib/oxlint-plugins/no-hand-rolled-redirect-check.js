// nextkit oxlint JS plugin rule: don't hand-roll the "is this a local path?"
// check on a redirect target; use `safeNext` from `@ingram-tech/nk-auth/redirect`.
//
// The check every sign-in page writes for `?next=` / `?redirectTo=` is
//
//   next.startsWith("/") && !next.startsWith("//")
//
// and it is an open redirect. Browsers read `\` as `/` in http(s) URLs, so
// `/\evil.com` resolves to `https://evil.com/`, and the URL parser drops tab
// and newline, so `/\t/evil.com` collapses to `//evil.com`. Patching it one
// character at a time (`&& !next.includes("\\")`, `|| next.startsWith("/\\")`)
// still misses the control characters. `safeNext(value, { exclude })` is the
// complete check, with no `next` import, so a client sign-in form can use it too.
//
// What it flags, and only this (no `redirect()` call or `redirectTo` name is
// suspicious on its own; internal redirects are fine):
//
// - `X.startsWith("//")` and `X.startsWith("/")` on the same expression `X`
//   (same source text, `?.` ignored), in the same function, where exactly one
//   of the two is negated. That is the accept-one-slash, refuse-two shape in
//   all its spellings: `X.startsWith("/") && !X.startsWith("//")`, the
//   De Morgan `!X.startsWith("/") || X.startsWith("//")`, and the same split
//   across two `if` guards. Two un-negated tests (a tokenizer telling `/*`
//   from `//`) or a lone `startsWith("//")` (a comment check) pass.
// - A regex literal starting `^\/(?!\/)` or `^\/(?![...])` with `/` in the
//   class: the same check as a pattern (`/^\/(?!\/)/.test(x)`, a Zod
//   `.regex(...)`).
//
// The one legitimate implementation is `safeNext` itself, which silences the
// rule with a reason.

const SLASH = "/";
const DOUBLE_SLASH = "//";

// `^\/(?!\/)`, `^/(?!/)`, `^\/(?![/\\])`, `^\/(?![\/\\])`, ...
const LOOKAHEAD_REGEX = /^\^\\?\/\(\?!(?:\\?\/|\[[^\]]*\/[^\]]*\])\)/;

const FUNCTION_TYPES = new Set([
	"FunctionDeclaration",
	"FunctionExpression",
	"ArrowFunctionExpression",
]);

const MESSAGE =
	'Hand-rolled redirect check: `startsWith("/")` without `//` still lets `/\\evil.com` and `/\\t/evil.com` through (browsers read `\\` as `/` and drop tabs and newlines). Use `safeNext(value, { exclude })` from `@ingram-tech/nk-auth/redirect`.';

/** `X.startsWith("<literal>")` -> the literal, else null. */
const startsWithLiteral = (node) => {
	const callee = node.callee;
	if (callee?.type !== "MemberExpression" || callee.computed) return null;
	if (callee.property.type !== "Identifier") return null;
	if (callee.property.name !== "startsWith") return null;
	const [arg] = node.arguments;
	if (node.arguments.length !== 1 || arg?.type !== "Literal") return null;
	return typeof arg.value === "string" ? arg.value : null;
};

/** The expression the call's value flows into, past `?.` and parentheses. */
const outerParent = (node) => {
	let current = node;
	while (
		current.parent?.type === "ChainExpression" ||
		current.parent?.type === "ParenthesizedExpression"
	) {
		current = current.parent;
	}
	return current.parent;
};

const isNegated = (node) => {
	const parent = outerParent(node);
	return parent?.type === "UnaryExpression" && parent.operator === "!";
};

const enclosingFunction = (node) => {
	let current = node.parent;
	while (current && !FUNCTION_TYPES.has(current.type)) current = current.parent;
	return current ?? null;
};

const noHandRolledRedirectCheck = {
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow hand-rolled local-path checks on redirect targets; use safeNext from @ingram-tech/nk-auth/redirect",
		},
	},
	create(context) {
		const sourceCode = context.sourceCode;
		// scope (function node, or null for module level) -> subject text ->
		// the `startsWith("/")` and `startsWith("//")` calls on it.
		const scopes = new Map();

		const record = (node, literal) => {
			const scope = enclosingFunction(node);
			const subject = sourceCode
				.getText(node.callee.object)
				.replaceAll("?.", ".")
				.replaceAll(/\s+/g, "");
			let subjects = scopes.get(scope);
			if (!subjects) {
				subjects = new Map();
				scopes.set(scope, subjects);
			}
			let calls = subjects.get(subject);
			if (!calls) {
				calls = { slash: [], doubleSlash: [] };
				subjects.set(subject, calls);
			}
			const entry = { node, negated: isNegated(node) };
			(literal === SLASH ? calls.slash : calls.doubleSlash).push(entry);
		};

		return {
			CallExpression(node) {
				const literal = startsWithLiteral(node);
				if (literal === SLASH || literal === DOUBLE_SLASH)
					record(node, literal);
			},
			Literal(node) {
				const pattern = node.regex?.pattern;
				if (typeof pattern !== "string" || !LOOKAHEAD_REGEX.test(pattern))
					return;
				context.report({ node, message: MESSAGE });
			},
			"Program:exit"() {
				for (const subjects of scopes.values()) {
					for (const { slash, doubleSlash } of subjects.values()) {
						for (const double of doubleSlash) {
							if (
								slash.some(
									(single) => single.negated !== double.negated,
								)
							) {
								context.report({ node: double.node, message: MESSAGE });
							}
						}
					}
				}
			},
		};
	},
};

export default {
	meta: { name: "nextkit" },
	rules: { "no-hand-rolled-redirect-check": noHandRolledRedirectCheck },
};
