import { createMeter } from "../../src/index.js";

const create = (db, sql) => db.prepare(sql).run();

async function seed(db, size) {
  await create(db, `CREATE TABLE mail (
    mailbox TEXT NOT NULL,
    id INTEGER NOT NULL,
    received INTEGER NOT NULL,
    PRIMARY KEY (mailbox, id)
  )`);
  await create(db, "CREATE INDEX mail_cursor ON mail(mailbox, received, id)");
  await db.prepare(`
    WITH RECURSIVE history(id) AS (
      VALUES (1) UNION ALL SELECT id + 1 FROM history WHERE id < ?
    )
    INSERT INTO mail SELECT 'sample', id, 10 FROM history
  `).bind(size).run();
  await create(db, `INSERT INTO mail VALUES
    ('sample', 2001, 10),
    ('sample', 2002, 11),
    ('sample', 2003, 11),
    ('unrelated', 9999, 12)
  `);
}

function matchesCursor(row, after) {
  return row.received > after[0] || (row.received === after[0] && row.id > after[1]);
}

async function twoPolls(db, size, bounded) {
  const meter = createMeter("inbox-poll");
  async function poll(label, after) {
    const base = "SELECT id, received FROM mail WHERE mailbox = ?";
    const order = " ORDER BY received, id";
    // Use a stable tie-breaker, so an arrival at the cursor timestamp isn't lost.
    const result = bounded
      ? await db.prepare(base + " AND (received, id) > (?, ?)" + order).bind("sample", ...after).all()
      : await db.prepare(base + order).bind("sample").all();
    meter.d1(label, result);
    return result.results.filter(row => bounded || matchesCursor(row, after)).map(row => row.id);
  }
  const arrivals = await poll("new-mail", [10, size]);
  const idle = await poll("idle", [11, 2003]);
  return { arrivals, idle, report: meter.report() };
}

export default {
  async fetch(_request, env) {
    await seed(env.SHORT, 64);
    await seed(env.LONG, 1024);
    return Response.json({
      small: { sweep: await twoPolls(env.SHORT, 64, false), bounded: await twoPolls(env.SHORT, 64, true) },
      large: { sweep: await twoPolls(env.LONG, 1024, false), bounded: await twoPolls(env.LONG, 1024, true) },
    });
  },
};
