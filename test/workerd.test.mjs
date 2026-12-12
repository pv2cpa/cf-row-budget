import assert from "node:assert/strict";
import test from "node:test";
import { assertBudget, assertGrowth, BudgetExceededError } from "cf-row-budget";
import { budget, comparePlans, growthLimit, sizes, withRuntime } from "./fixtures/runtime.mjs";

test("workerd", async t => {
  await withRuntime(async request => {
    await t.test("dropping the index preserves results but breaks both read gates", async () => {
      const { scan, indexed } = await comparePlans(request);
      for (const [scale, size] of Object.entries(sizes)) {
        assert.deepEqual(scan[scale].ids, [3, 7]);
        assert.deepEqual(indexed[scale].ids, scan[scale].ids);
        assert.equal(scan[scale].report.rowsRead, 2 * size);
        for (const { report } of [scan[scale], indexed[scale]]) {
          assert.ok(report.rowsRead > 0);
          assert.deepEqual(report, {
            workload: "catalog",
            rowsRead: report.rowsRead,
            rowsWritten: 0,
            statements: 2,
            byLabel: [{ label: "lookup", rowsRead: report.rowsRead, rowsWritten: 0, statements: 2 }],
          });
        }
        assertBudget(indexed[scale].report, budget);
      }

      assertGrowth(indexed.small.report, indexed.large.report, growthLimit);
      assert.throws(() => assertBudget(scan.large.report, budget), BudgetExceededError);
      assert.throws(
        () => assertGrowth(scan.small.report, scan.large.report, growthLimit),
        BudgetExceededError,
      );
    });

    await t.test("recording leaves cursor consumption and snapshots alone", async () => {
      const value = await request("snapshot");
      assert.equal(value.first, 1);
      assert.equal(value.rest, 63);
      assert.equal(value.actual, 64);
      assert.ok(value.initial > 0 && value.initial < value.actual);
      assert.equal(value.recorded, value.initial);
    });

    await t.test("D1 counts one run and both batch statements", async () => {
      const { ids, report } = await request("d1");
      assert.deepEqual(ids, [1, 2]);
      assert.deepEqual(report, {
        workload: "notes",
        rowsRead: 4,
        rowsWritten: 2,
        statements: 3,
        byLabel: [
          { label: "batch", rowsRead: 3, rowsWritten: 1, statements: 2 },
          { label: "insert", rowsRead: 1, rowsWritten: 1, statements: 1 },
        ],
      });
      assertBudget(report, { maxRowsWritten: 2 });
      assert.throws(() => assertBudget(report, { maxRowsWritten: 1 }), BudgetExceededError);
    });
  });
});
