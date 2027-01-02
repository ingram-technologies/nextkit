// nextkit oxlint JS plugin rule: no outer-table column in a subquery written
// inside a single-table drizzle selection.
//
// When a query reads from one table, drizzle renders the selected columns
// without their table name (`"id"`, not `"orders"."id"`). A `sql` template in
// the selection object gets the same treatment for every column interpolated
// directly into it. So a correlated subquery there:
//
//   db.select({
//     paid: sql`exists (
//       select 1 from ${payments}
//       where ${payments.order_id} = ${orders.id}
//     )`,
//   }).from(orders)
//
// renders `where "order_id" = "id"`, and Postgres binds the bare `"id"` to the
// subquery's own table: the check compares a payment row with itself and
// silently returns the wrong answer. `.returning({...})` on an insert, an
// update without `from`, or a delete renders the same way. A query with a join
// qualifies every column, and `where` / `orderBy` always do, so those are safe;
// so is a column inside a nested `sql` fragment, which drizzle renders on its
// own terms.
//
// Flagged: a `sql` template whose text contains a subquery (`select`, or
// `exists (`), placed in the object passed to `.select()`, `.selectDistinct()`,
// `.selectDistinctOn()` or `.returning()`, that interpolates a column of the
// query's own table (`${orders.id}` or `${schema.orders.id}` when the query
// reads `orders` / `schema.orders`), when the chain has no join (and, for
// `.returning()`, no update `.from()`). Columns of other tables are the
// subquery's own and bind correctly unqualified. The rule is syntactic: a
// selection built elsewhere, or a table reached under another name, is missed.

const SELECT_METHODS = new Map([
	["select", 0],
	["selectDistinct", 0],
	["selectDistinctOn", 1],
	["returning", 0],
]);
const JOIN_METHODS = new Set([
	"innerJoin",
	"leftJoin",
	"rightJoin",
	"fullJoin",
	"crossJoin",
	"innerJoinLateral",
	"leftJoinLateral",
	"crossJoinLateral",
]);
const WRITE_METHODS = new Set(["insert", "update", "delete"]);
const SUBQUERY = /\bselect\b|\bexists\s*\(/i;

/** The method name of a `x.name(...)` call, or null. */
const methodName = (call) => {
	if (call?.type !== "CallExpression") return null;
	const callee = call.callee;
	if (callee.type !== "MemberExpression" || callee.computed) return null;
	return callee.property.type === "Identifier" ? callee.property.name : null;
};

/** `orders` for `orders` and `schema.orders`; null for anything else. */
const tableName = (node) => {
	if (node?.type === "Identifier") return node.name;
	if (
		node?.type === "MemberExpression" &&
		!node.computed &&
		node.property.type === "Identifier" &&
		(node.object.type === "Identifier" || node.object.type === "MemberExpression")
	) {
		return node.property.name;
	}
	return null;
};

/** Every call of a method chain containing `call`, from the root call outward. */
const chainOf = (call) => {
	let top = call;
	while (
		top.parent?.type === "MemberExpression" &&
		top.parent.object === top &&
		top.parent.parent?.type === "CallExpression" &&
		top.parent.parent.callee === top.parent
	) {
		top = top.parent.parent;
	}
	const calls = [];
	for (let current = top; methodName(current) !== null;) {
		calls.unshift(current);
		current = current.callee.object;
	}
	return calls;
};

/**
 * The selection call a template sits in, when the template is a property
 * value (possibly wrapped in `.as()` / `.mapWith()`, possibly nested) of the
 * selection object argument. Null otherwise.
 */
const selectionCall = (template) => {
	let node = template;
	let sawProperty = false;
	for (;;) {
		const parent = node.parent;
		if (!parent) return null;
		if (parent.type === "MemberExpression" && parent.object === node) {
			node = parent;
		} else if (parent.type === "CallExpression" && parent.callee === node) {
			node = parent;
		} else if (parent.type === "Property" && parent.value === node) {
			sawProperty = true;
			node = parent;
		} else if (parent.type === "ObjectExpression") {
			node = parent;
		} else if (parent.type === "CallExpression" && sawProperty) {
			const name = methodName(parent);
			if (!SELECT_METHODS.has(name)) return null;
			if (node.type !== "ObjectExpression") return null;
			return parent.arguments[SELECT_METHODS.get(name)] === node ? parent : null;
		} else {
			return null;
		}
	}
};

/** The name of the query's one table, or null when it has joins or is unknown. */
const singleTable = (call) => {
	const chain = chainOf(call);
	const names = chain.map(methodName);
	if (names.some((name) => JOIN_METHODS.has(name))) return null;
	if (methodName(call) === "returning") {
		const write = chain.find((c) => WRITE_METHODS.has(methodName(c)));
		if (!write) return null;
		if (methodName(write) === "update" && names.includes("from")) return null;
		return tableName(write.arguments[0]);
	}
	const from = chain.find((c) => methodName(c) === "from");
	return from ? tableName(from.arguments[0]) : null;
};

const noUnqualifiedColumnInSelectSubquery = {
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow interpolating an outer-table column into a subquery inside a single-table drizzle selection",
		},
		messages: {
			unqualifiedColumn:
				"drizzle renders `{{column}}` without its table in a single-table selection, so the subquery may bind it to its own table and silently compare a row with itself. Write the outer column qualified by hand in the SQL text (`{{table}}.<column>`), or restructure (a join, or the condition in `where`).",
		},
	},
	create(context) {
		return {
			TaggedTemplateExpression(node) {
				if (node.tag.type !== "Identifier" || node.tag.name !== "sql") return;
				const text = node.quasi.quasis.map((q) => q.value.raw).join(" ");
				if (!SUBQUERY.test(text)) return;
				const call = selectionCall(node);
				if (!call) return;
				const table = singleTable(call);
				if (table === null) return;
				for (const expression of node.quasi.expressions) {
					if (expression.type !== "MemberExpression" || expression.computed) {
						continue;
					}
					if (expression.property.type !== "Identifier") continue;
					if (tableName(expression.object) !== table) continue;
					context.report({
						node: expression,
						messageId: "unqualifiedColumn",
						data: {
							column: context.sourceCode.getText(expression),
							table,
						},
					});
				}
			},
		};
	},
};

export default {
	meta: { name: "nextkit" },
	rules: {
		"no-unqualified-column-in-select-subquery": noUnqualifiedColumnInSelectSubquery,
	},
};
