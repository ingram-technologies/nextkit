// nextkit oxlint JS plugin rule: forbid `as unknown as T` (and `as any as T`)
// double type assertions.
//
// A double cast bypasses TypeScript's overlap check completely, turning the
// compiler off at the boundary. Fix the types, narrow with a type guard or Zod
// schema, or use a single `as T` when the types overlap. If a third-party
// signature genuinely forces a non-overlapping cast, justify it explicitly:
//
//   // oxlint-disable-next-line nextkit/no-double-cast -- <reason>

const isUnknownOrAny = (typeAnnotation) =>
	typeAnnotation?.type === "TSUnknownKeyword" ||
	typeAnnotation?.type === "TSAnyKeyword";

const unwrapParens = (node) => {
	let current = node;
	while (current?.type === "ParenthesizedExpression") {
		current = current.expression;
	}
	return current;
};

const noDoubleCast = {
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow `as unknown as T` double type assertions that bypass overlap checks",
		},
	},
	create(context) {
		return {
			TSAsExpression(node) {
				const inner = unwrapParens(node.expression);
				if (inner?.type !== "TSAsExpression") return;
				if (!isUnknownOrAny(inner.typeAnnotation)) return;
				context.report({
					node,
					message:
						"Avoid `as unknown as T`: it bypasses TypeScript's overlap check. Narrow with a type guard/Zod schema or improve the types; if genuinely unavoidable, justify with `// oxlint-disable-next-line nextkit/no-double-cast -- <reason>`.",
				});
			},
		};
	},
};

export default {
	meta: { name: "nextkit" },
	rules: { "no-double-cast": noDoubleCast },
};
