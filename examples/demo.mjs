import assert from "node:assert/strict";
import { assertBudget, assertGrowth, BudgetExceededError } from "cf-row-budget";
import { budget, comparePlans, growthLimit, sizes, withRuntime } from "../test/fixtures/runtime.mjs";

const { scan, indexed } = await withRuntime(comparePlans);
for (const scale of Object.keys(sizes)) {
  assert.deepEqual(scan[scale].ids, [3, 7]);
  assert.deepEqual(indexed[scale].ids, scan[scale].ids);
}

function summarize({ small, large }) {
  const lookup = large.report.byLabel[0];
  return {
    operation: lookup.label,
    [`reads at ${sizes.small}`]: small.report.rowsRead,
    [`reads at ${sizes.large}`]: large.report.rowsRead,
    growth: large.report.rowsRead - small.report.rowsRead,
    writes: lookup.rowsWritten,
    statements: lookup.statements,
  };
}

console.log("Local workerd • same results at both sizes • seed and schema excluded");
console.table({ "Before (scan)": summarize(scan), "After (index)": summarize(indexed) });
console.log(`Limits: ${budget.maxRowsRead} rows read, ${growthLimit.maxExtraRowsRead} additional reads, ${budget.maxStatements} statements.`);
assert.throws(() => assertBudget(scan.large.report, budget), BudgetExceededError);
assert.throws(
  () => assertGrowth(scan.small.report, scan.large.report, growthLimit),
  BudgetExceededError,
);
console.log("Before: FAIL as expected (read budget and growth)");
assertBudget(indexed.large.report, budget);
assertGrowth(indexed.small.report, indexed.large.report, growthLimit);
console.log("After: PASS");
