import { describe, expect, it } from "vitest";
import { lint as lintRule, ruleIds } from "./oxlint-harness.js";

const RULE = "nextkit/no-unqualified-column-in-select-subquery";
const lint = (source) => lintRule("no-unqualified-column-in-select-subquery", source);

const SUBQUERY = `sql<boolean>\`exists (
	select 1 from \${schema.payments}
	where \${schema.payments.order_id} = \${schema.orders.id}
)\``;

/**
 * In a single-table selection drizzle renders interpolated columns without
 * their table, so an outer column inside a correlated subquery binds to the
 * subquery's own table. Nothing fails: the query just answers wrong.
 */
describe("nextkit/no-unqualified-column-in-select-subquery", () => {
	it("flags the outer column of a correlated subquery in a single-table select", () => {
		const out = lint(
			`const rows = db.select({ id: schema.orders.id, paid: ${SUBQUERY} }).from(schema.orders).where(eq(schema.orders.org, org));`,
		);
		expect(ruleIds(out)).toEqual([RULE]);
		expect(out[0].message).toContain("schema.orders.id");
	});

	it("flags through .mapWith() / .as() and with a bare table binding", () => {
		const out = lint(
			"db.selectDistinct({ n: sql`(select count(*) from ${lines} where ${lines.order_id} = ${orders.id})`.mapWith(Number) }).from(orders);",
		);
		expect(ruleIds(out)).toEqual([RULE]);
	});

	it("flags .returning() on an update without from, and on a delete or insert", () => {
		for (const source of [
			`db.update(schema.orders).set({ a: 1 }).where(cond).returning({ paid: ${SUBQUERY} });`,
			`db.delete(schema.orders).where(cond).returning({ paid: ${SUBQUERY} });`,
			`db.insert(schema.orders).values(v).returning({ paid: ${SUBQUERY} });`,
		]) {
			expect(ruleIds(lint(source))).toEqual([RULE]);
		}
	});

	it("allows the same selection in a query with a join, which qualifies columns", () => {
		expect(
			lint(
				`db.select({ paid: ${SUBQUERY} }).from(schema.orders).leftJoin(schema.users, cond);`,
			),
		).toEqual([]);
		expect(
			lint(
				`db.update(schema.orders).set({ a: 1 }).from(schema.users).returning({ paid: ${SUBQUERY} });`,
			),
		).toEqual([]);
	});

	it("allows the subquery in where, which qualifies columns", () => {
		expect(
			lint(
				`db.select({ id: schema.orders.id }).from(schema.orders).where(${SUBQUERY});`,
			),
		).toEqual([]);
	});

	it("allows a selection template without a subquery", () => {
		expect(
			lint(
				"db.select({ total: sql`${schema.orders.net} + ${schema.orders.vat}` }).from(schema.orders);",
			),
		).toEqual([]);
	});

	it("allows interpolating only tables and constants", () => {
		expect(
			lint(
				"db.select({ n: sql`(select count(*) from ${schema.orders} where kind = ${KIND})` }).from(schema.orders);",
			),
		).toEqual([]);
	});

	it("allows a hand-qualified outer column and columns of the subquery's own table", () => {
		expect(
			lint(
				'db.select({ paid: sql`exists (select 1 from ${schema.payments} where ${schema.payments.order_id} = "orders"."id")` }).from(schema.orders);',
			),
		).toEqual([]);
	});

	it("allows the column inside a nested sql fragment", () => {
		expect(
			lint(
				"db.select({ paid: sql`exists (select 1 from ${schema.payments} where ${sql`${schema.orders.id}`} is not null)` }).from(schema.orders);",
			),
		).toEqual([]);
	});

	it("leaves other tagged templates alone", () => {
		expect(
			lint(
				"db.select({ paid: gql`exists (select 1 where ${schema.orders.id})` }).from(schema.orders);",
			),
		).toEqual([]);
	});
});
