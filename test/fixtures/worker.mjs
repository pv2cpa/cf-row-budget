import { DurableObject } from "cloudflare:workers";
import { createMeter } from "../../src/index.js";

export class Catalog extends DurableObject {
  cursorSnapshot() {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE counts (id INTEGER PRIMARY KEY)").toArray();
    sql.exec(`
      WITH RECURSIVE ids(n) AS (
        VALUES(1) UNION ALL SELECT n + 1 FROM ids WHERE n < 64
      )
      INSERT INTO counts SELECT n FROM ids
    `).toArray();
    const meter = createMeter("snapshot");
    const cursor = sql.exec("SELECT id FROM counts ORDER BY id");
    const first = cursor.next().value.id;
    meter.durable("first-only", cursor);
    const initial = meter.report().rowsRead;
    const rest = cursor.toArray();
    return { first, initial, rest: rest.length, actual: cursor.rowsRead,
      recorded: meter.report().rowsRead };
  }

  lookup(size, indexed) {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, category INTEGER)").toArray();
    sql.exec(`
      WITH RECURSIVE ids(n) AS (
        VALUES(1) UNION ALL SELECT n + 1 FROM ids WHERE n < ?
      )
      INSERT INTO items SELECT n, CASE WHEN n IN (3, 7) THEN n ELSE 0 END FROM ids
    `, size).toArray();
    if (indexed) {
      sql.exec("CREATE INDEX by_category ON items(category)").toArray();
    }

    // Measure two lookups, excluding schema creation and seeding.
    const meter = createMeter("catalog");
    const ids = [];
    for (const category of [3, 7]) {
      const cursor = sql.exec(
        "SELECT id FROM items WHERE category = ? ORDER BY id",
        category,
      );
      const rows = cursor.toArray();
      meter.durable("lookup", cursor);
      ids.push(...rows.map(row => row.id));
    }
    return { ids, report: meter.report() };
  }
}

async function measureD1(db) {
  await db.prepare("CREATE TABLE notes (id INTEGER PRIMARY KEY)").run();
  const meter = createMeter("notes");
  const insert = db.prepare("INSERT INTO notes VALUES (?)");
  const single = await insert.bind(1).run();
  meter.d1("insert", single);
  const batch = await db.batch([
    insert.bind(2),
    db.prepare("SELECT id FROM notes ORDER BY id"),
  ]);
  meter.d1("batch", batch);
  return { ids: batch[1].results.map(row => row.id), report: meter.report() };
}

export default {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/snapshot") {
      const catalog = env.CATALOG.get(env.CATALOG.newUniqueId());
      return Response.json(await catalog.cursorSnapshot());
    }
    if (pathname === "/d1") {
      return Response.json(await measureD1(env.DB));
    }
    const { size, indexed } = await request.json();
    const catalog = env.CATALOG.get(env.CATALOG.newUniqueId());
    return Response.json(await catalog.lookup(size, indexed));
  },
};
