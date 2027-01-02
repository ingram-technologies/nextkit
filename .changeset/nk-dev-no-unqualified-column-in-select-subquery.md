---
"@ingram-tech/nk-dev": minor
---

New oxlint rule `nextkit/no-unqualified-column-in-select-subquery`, on as an
error in the shared config. In a single-table Drizzle query, columns
interpolated directly into a `sql` template in the `.select({...})` or
`.returning({...})` object render without their table name, so a correlated
subquery there (`exists (select 1 from ${lines} where ${lines.order_id} =
${orders.id})`) binds the bare outer column to the subquery's own table and
silently compares a row with itself. The rule flags a `sql` template that
contains a subquery and interpolates a column of the query's own table,
when the chain has no join (and, for `.returning()`, no update `.from()`).
The fix is to write the outer column qualified in the SQL text. The agent
guide names the rule.
