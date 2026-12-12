import { fileURLToPath } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

export const budget = { maxRowsRead: 12, maxRowsWritten: 0, maxStatements: 2 };
export const growth = { maxExtraRowsRead: 0, maxExtraRowsWritten: 0, maxExtraStatements: 0 };

export async function measureInbox() {
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    modules: [
      { type: "ESModule", path: fileURLToPath(new URL("./inbox-worker.mjs", import.meta.url)) },
      { type: "ESModule", path: fileURLToPath(import.meta.resolve("cf-row-budget")) },
    ],
    modulesRoot: fileURLToPath(new URL("../../", import.meta.url)),
    compatibilityDate: "2026-12-01",
    d1Databases: ["SHORT", "LONG"],
  }));
  try {
    const response = await miniflare.dispatchFetch("http://fixture.local/");
    if (!response.ok) throw Error("D1 inbox fixture failed: " + response.status);
    return await response.json();
  } finally {
    await miniflare.dispose();
  }
}
