import assert from "node:assert/strict";
import { assertBudget, assertGrowth, BudgetExceededError } from "cf-row-budget";
import { budget, growth, measureInbox } from "../test/fixtures/inbox-runtime.mjs";

const { small, large } = await measureInbox();
for (const entry of [small.sweep, small.bounded, large.sweep, large.bounded]) {
  assert.deepEqual(entry.arrivals, [2001, 2002, 2003]);
  assert.deepEqual(entry.idle, []);
}
assertBudget(small.bounded.report, budget);
assertBudget(large.bounded.report, budget);
assertGrowth(small.bounded.report, large.bounded.report, growth);
assert.throws(() => assertGrowth(small.sweep.report, large.sweep.report, growth), BudgetExceededError);
console.log("Local D1 • one arrival and one idle poll • same results, including tied timestamps");
console.table({
  "Sweeping history": { "64 old messages": small.sweep.report.rowsRead, "1,024 old messages": large.sweep.report.rowsRead },
  "Indexed cursor": { "64 old messages": small.bounded.report.rowsRead, "1,024 old messages": large.bounded.report.rowsRead },
});
console.log("The history sweep fails the growth gate as expected; the indexed cursor passes both gates.");
