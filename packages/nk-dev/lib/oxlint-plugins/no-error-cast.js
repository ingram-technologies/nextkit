// nextkit oxlint JS plugin rule: forbid `as Error` type assertions.
//
// In JS/TS, anything can be thrown (a string, a plain object, a Drizzle
// wrapper error, null). Writing `(err as Error).message` or `(err as Error).name`
// lies to the type checker and either returns `undefined` or throws a TypeError
// when the caught value is not an Error instance. Narrow with `instanceof Error`
// or extract the message with a safe helper like `toErrorMessage(err)`.

const isErrorTypeRef = (typeAnnotation) =>
	typeAnnotation?.type === "TSTypeReference" &&
	typeAnnotation.typeName?.type === "Identifier" &&
	typeAnnotation.typeName.name === "Error" &&
	!typeAnnotation.typeArguments;

const noErrorCast = {
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow `as Error` assertions; narrow with `instanceof Error` or a safe error-message helper",
		},
	},
	create(context) {
		return {
			TSAsExpression(node) {
				if (!isErrorTypeRef(node.typeAnnotation)) return;
				context.report({
					node,
					message:
						"Do not cast unknown values with `as Error`: non-Error throws silently produce undefined or throw. Guard with `err instanceof Error` or use an error-message helper.",
				});
			},
		};
	},
};

export default {
	meta: { name: "nextkit" },
	rules: { "no-error-cast": noErrorCast },
};
