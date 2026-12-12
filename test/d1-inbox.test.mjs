import assert from "node:assert/strict";
import test from "node:test";
import { assertBudget, assertGrowth, BudgetExceededError } from "cf-row-budget";
import { budget, growth, measureInbox } from "./fixtures/inbox-runtime.mjs";

test("an indexed D1 cursor keeps arrival and idle polls bounded at two inbox sizes", async () => {
  const { small, large } = await measureInbox();
  for (const { sweep, bounded } of [small, large]) {
    for (const item of [sweep, bounded]) {
      assert.deepEqual(item.arrivals, [2001, 2002, 2003]);
      assert.deepEqual(item.idle, []);
      assert.deepEqual(item.report.byLabel.map(x => [x.label, x.statements]), [["idle", 1], ["new-mail", 1]]);
    }
    assertBudget(bounded.report, budget);
  }
  assertGrowth(small.bounded.report, large.bounded.report, growth);
  assert.throws(() => assertBudget(large.sweep.report, budget), BudgetExceededError);
  assert.throws(() => assertGrowth(small.sweep.report, large.sweep.report, growth), BudgetExceededError);
});
