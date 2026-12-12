import test from "node:test";
import assert from "node:assert/strict";
import { createMeter, assertBudget, assertGrowth, BudgetExceededError } from "cf-row-budget";

const result = (rows_read, rows_written) => ({
  success: true, meta: { rows_read, rows_written }, results: [{ text: "excluded" }],
});

function run(read, written, workload = "feed") {
  const meter = createMeter(workload);
  meter.d1("page", result(read, written));
  return meter.report();
}

test("mixes calls, sorts labels, ignores payloads and leaves cursor position alone", () => {
  const meter = createMeter("feed");
  meter.durable("update", {
    get rowsRead() { return 2; },
    rowsWritten: 1,
    sql: "excluded",
    [Symbol.iterator]() { assert.fail("cursor advanced"); },
  });
  meter.d1("page", [result(3, 0), result(4, 0)]);
  meter.d1("update", result(1, 2));
  const report = meter.report();
  assert.deepEqual(report, {
    workload: "feed", rowsRead: 10, rowsWritten: 3, statements: 4,
    byLabel: [
      { label: "page", rowsRead: 7, rowsWritten: 0, statements: 2 },
      { label: "update", rowsRead: 3, rowsWritten: 3, statements: 2 },
    ],
  });
  assert.doesNotMatch(JSON.stringify(report), /excluded/);
  const original = meter.report();
  report.rowsWritten = 0;
  report.byLabel[0].rowsRead = 0;
  report.byLabel.pop();
  assert.deepEqual(meter.report(), original);
  meter.d1("page", result(1, 1));
  assert.equal(original.byLabel[0].rowsRead, 7);
});

test("no observations fail, measured zero passes", () => {
  assert.throws(() => createMeter("feed").report(), /No measurements/);
  assertBudget(run(0, 0), { maxRowsRead: 0, maxRowsWritten: 0, maxStatements: 1 });
});

test("rejects unsafe names without printing rejected text", () => {
  for (const name of ["", null, "select excluded", "x".repeat(65)]) {
    assert.throws(() => createMeter(name), TypeError);
    assert.throws(() => createMeter("feed").d1(name, result(0, 0)),
      error => error instanceof TypeError && !error.message.includes("excluded"));
  }
});

const invalid = [undefined, null, -1, 1.5, "1", NaN, Infinity, Number.MAX_SAFE_INTEGER + 1];

test("bad counters, failed results and overflow never partially commit", () => {
  const meter = createMeter("feed");
  meter.d1("page", result(1, 1));
  const before = meter.report();
  for (const value of invalid) {
    assert.throws(() => meter.durable("bad", { rowsRead: value, rowsWritten: 0 }), /rowsRead/);
    assert.throws(() => meter.durable("bad", { rowsRead: 0, rowsWritten: value }), /rowsWritten/);
    assert.throws(() => meter.d1("page", [result(1, 0), result(value, 0)]), /rowsRead/);
    assert.throws(() => meter.d1("page", result(0, value)), /rowsWritten/);
  }
  for (const input of [[], null, { success: true }, [result(1, 0), { ...result(1, 1), success: false }],
    result(Number.MAX_SAFE_INTEGER, 0), [result(0, Number.MAX_SAFE_INTEGER), result(0, 1)]]) {
    assert.throws(() => meter.d1("page", input));
  }
  assert.deepEqual(meter.report(), before);
});

test("absolute ceilings include equality and diagnose every violation", () => {
  const report = run(5, 2);
  assertBudget(report, { maxRowsRead: 5, maxRowsWritten: 2, maxStatements: 1 });
  assert.throws(() => assertBudget(report, { maxRowsRead: 4, maxRowsWritten: 1, maxStatements: 0 }),
    { name: "BudgetExceededError", message: /feed.*rowsRead 5.*rowsWritten 2.*statements 1/ });
});

test("growth checks signed differences for the same workload", () => {
  const small = run(5, 2);
  const meter = createMeter("feed");
  meter.d1("page", [result(7, 1), result(1, 0)]);
  const large = meter.report();
  assertGrowth(small, large, { maxExtraRowsRead: 3, maxExtraRowsWritten: 0, maxExtraStatements: 1 });
  assert.throws(() => assertGrowth(small, large, { maxExtraRowsRead: 2 }), /rowsRead 3/);
  assert.throws(() => assertGrowth(small, large, { maxExtraStatements: 0 }), BudgetExceededError);
  assert.throws(() => assertGrowth(large, small, { maxExtraRowsWritten: 0 }), BudgetExceededError);
  assert.throws(() => assertGrowth(small, run(5, 2, "other"), { maxExtraRowsRead: 1 }), /workload/);
});

test("invalid limits and malformed reports cannot silently pass", () => {
  const good = run(0, 0);
  for (const limits of [null, [], {}, { maxStatements: 1, typo: 0 }, { maxExtraRowsRead: 0 },
    ...invalid.map(maxRowsWritten => ({ maxRowsWritten }))]) {
    assert.throws(() => assertBudget(good, limits));
  }
  assert.throws(() => assertGrowth(good, good, { maxRowsRead: 0 }), TypeError);
  for (const bad of [null, {}, { ...good, statements: 2 }, { ...good, byLabel: [] },
    { ...good, statements: 2, byLabel: [...good.byLabel, ...good.byLabel] },
    { ...good, statements: 0, byLabel: [{ ...good.byLabel[0], statements: 0 }] },
    ...invalid.map(rowsRead => ({ ...good, rowsRead }))]) {
    assert.throws(() => assertBudget(bad, { maxRowsWritten: 0 }));
    assert.throws(() => assertGrowth(bad, good, { maxExtraRowsWritten: 0 }));
    assert.throws(() => assertGrowth(good, bad, { maxExtraRowsWritten: 0 }));
  }
});

test("an inherited ceiling cannot silently disappear", () => {
  const meter = createMeter("workload");
  meter.durable("lookup", { rowsRead: 99, rowsWritten: 0 });
  const report = meter.report();
  const inherited = Object.assign(Object.create({ maxRowsRead: 1 }), {
    maxStatements: 1,
  });
  assert.throws(() => assertBudget(report, inherited), /own limits/);
  assert.doesNotThrow(() => assertBudget(report, Object.assign(Object.create(null), {
    maxRowsRead: 99,
  })));
});
