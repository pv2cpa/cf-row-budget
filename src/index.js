const metrics = ["rowsRead", "rowsWritten", "statements"];

function checkName(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value)) {
    throw new TypeError("Use a constant workload or label slug of 1–64 characters");
  }
}

function count(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(field + " must be a nonnegative safe integer");
  }
  return value;
}

function zero() {
  return { rowsRead: 0, rowsWritten: 0, statements: 0 };
}

function add(a, b) {
  const sum = zero();
  for (const key of metrics) {
    sum[key] = count(a[key] + count(b[key], key), key);
  }
  return sum;
}

function requireMeasurements(statements) {
  if (!statements) throw new TypeError("No measurements recorded");
}

export function createMeter(workload) {
  checkName(workload);
  const labels = new Map();
  let total = zero();

  function record(label, delta) {
    checkName(label);
    const next = add(total, delta);
    labels.set(label, add(labels.get(label) ?? zero(), delta));
    total = next;
  }

  return {
    durable(label, cursor) {
      record(label, {
        rowsRead: cursor?.rowsRead,
        rowsWritten: cursor?.rowsWritten,
        statements: 1,
      });
    },

    d1(label, input) {
      const batch = Array.isArray(input) ? input : [input];
      if (!batch.length) throw new TypeError("Empty D1 batch");
      // Accumulate locally so a failed statement cannot leave partial counts.
      let delta = zero();
      for (const result of batch) {
        if (result?.success !== true) throw new TypeError("Expected successful D1 result");
        const meta = result.meta;
        delta = add(delta, {
          rowsRead: meta?.rows_read,
          rowsWritten: meta?.rows_written,
          statements: 1,
        });
      }
      record(label, delta);
    },

    report() {
      requireMeasurements(total.statements);
      const byLabel = [...labels.keys()].sort().map(label => ({ label, ...labels.get(label) }));
      return { workload, ...total, byLabel };
    },
  };
}

function validateReport(report) {
  const workload = report?.workload;
  checkName(workload);
  const entries = report.byLabel;
  if (!Array.isArray(entries)) throw new TypeError("Expected byLabel array");
  requireMeasurements(entries.length);
  const seen = new Set();
  let total = zero();
  for (const entry of entries) {
    const label = entry?.label;
    checkName(label);
    if (seen.has(label)) throw new TypeError("Duplicate label");
    seen.add(label);
    const next = add(total, entry);
    requireMeasurements(next.statements - total.statements);
    total = next;
  }
  for (const key of metrics) {
    if (count(report[key], key) !== total[key]) throw new TypeError("Inconsistent " + key);
  }
  return { workload, ...total };
}

export class BudgetExceededError extends Error {
  name = "BudgetExceededError";
}

function check(current, limits, baseline) {
  if (!limits || typeof limits !== "object" || Array.isArray(limits)) {
    throw new TypeError("Expected a plain limits object");
  }
  const prototype = Object.getPrototypeOf(limits);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("Expected a plain limits object with own limits");
  }
  const keys = new Set(Reflect.ownKeys(limits));
  if (!keys.size) throw new TypeError("Specify at least one limit");
  const failures = [];
  for (const metric of metrics) {
    const key = (baseline ? "maxExtra" : "max") + metric[0].toUpperCase() + metric.slice(1);
    if (!keys.delete(key)) continue;
    const limit = count(limits[key], key);
    const actual = current[metric] - (baseline?.[metric] ?? 0);
    if (actual > limit) failures.push(metric + " " + actual + " > " + key + " " + limit);
  }
  if (keys.size) throw new TypeError("Unknown limit");
  if (failures.length) {
    throw new BudgetExceededError(current.workload + " exceeded budget: " + failures.join(", "));
  }
}

export function assertBudget(report, limits) {
  check(validateReport(report), limits);
}

export function assertGrowth(small, large, limits) {
  const baseline = validateReport(small);
  const current = validateReport(large);
  if (baseline.workload !== current.workload) throw new TypeError("Expected the same workload");
  check(current, limits, baseline);
}
