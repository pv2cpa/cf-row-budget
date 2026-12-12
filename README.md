# CF Row Budget

Catch query regressions in tests for SQLite-backed Cloudflare Durable Objects and D1. Set a fixed row budget for one workload or check how much more work the same query does on a larger fixture.

## Run locally

Use Node.js 22.19.0 or newer. Clone the repository and run these commands from its root. No Cloudflare account or credentials are needed.

~~~sh
npm ci
npm test
npm run demo
~~~

The demo runs two Durable Object lookups at each size. The scan is supposed to say **FAIL**; the indexed run should say **PASS**.

This ESM package has no runtime dependencies. It is unpublished. To try it in another project, run `npm install /absolute/path/to/your/clone` there.

## Measure one workload

Assume a seeded D1 database with `tasks.id INTEGER PRIMARY KEY`. Choose limits that match your fixture.

~~~js
import { createMeter, assertBudget, assertGrowth } from 'cf-row-budget'

async function lookup(db) {
  const meter = createMeter('task-lookup')
  const result = await db.prepare('SELECT id FROM tasks WHERE id = ?').bind(1).all()
  meter.d1('by-id', result)
  return meter.report()
}

// Seed each database independently before calling lookup.
export async function check(smallDb, largeDb) {
  const small = await lookup(smallDb)
  const large = await lookup(largeDb)
  assertBudget(large, { maxRowsRead: 1, maxRowsWritten: 0, maxStatements: 1 })
  assertGrowth(small, large, {
    maxExtraRowsRead: 0, maxExtraRowsWritten: 0, maxExtraStatements: 0
  })
}
~~~

Pass a native D1 result or the full array from `db.batch()`. For a Durable Object, record the cursor immediately after your usual consumption.

~~~js
const cursor = sql.exec('SELECT id FROM tasks WHERE id = ?', 1)
const rows = cursor.toArray()
meter.durable('by-id', cursor)
~~~

The meter never consumes the cursor. Record each cursor once at its final consumption point: later reads do not change what was recorded. Native read-ahead can make rows read exceed rows returned. Recording is manual. Only recorded calls count, so leave setup and seeding outside the report. Each recorded cursor or D1 result counts once toward `statements`. The meter does not parse SQL strings to count queries.

Use short, constant slugs for workloads and labels. Reports contain `workload`, `rowsRead`, `rowsWritten`, `statements` and a label-sorted `byLabel` array with the same counters per `label`. The meter collects no SQL or row data. These counters cannot predict prices or exact production bills.

Supply at least one ceiling as a plain object. Growth checks large minus small for the same workload. Test the returned data as well as the budget. If your instrumentation might change, assert expected labels or statement counts separately: resource ceilings don't prove all intended work was measured. Exceeding a ceiling throws `BudgetExceededError`; empty or malformed reports also fail.

## D1 example: an inbox that polls for new messages

Run `npm run demo:d1-inbox` after `npm ci`. The fixture uses two synthetic mailbox sizes and the same two poll steps: new arrivals, then an empty poll. Both implementations must return the same message IDs; one new message has the same timestamp as the previous cursor. With this pinned local runtime, the history sweep reads 136 then 2,056 rows, while the indexed cursor reads 7 at both sizes. Seed work is separate.

This fixture assumes a stable, append-only ordering for the watermark. If messages can arrive *behind* your cursor, handle late arrival explicitly (for example, with an ingestion sequence, or an overlap window and deduplication). This is a local regression check, not an account billing estimate.

[MIT license](LICENSE)
