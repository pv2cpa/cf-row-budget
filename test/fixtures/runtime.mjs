import { fileURLToPath } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

export const sizes = { small: 64, large: 1024 };
export const growthLimit = { maxExtraRowsRead: 8 };
export const budget = { maxRowsRead: 16, maxStatements: 2 };

export async function withRuntime(run) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: [
      { type: "ESModule", path: fileURLToPath(new URL("./worker.mjs", import.meta.url)) },
      { type: "ESModule", path: fileURLToPath(import.meta.resolve("cf-row-budget")) },
    ],
    modulesRoot: fileURLToPath(new URL("../../", import.meta.url)),
    compatibilityDate: "2026-12-01",
    durableObjects: { CATALOG: { className: "Catalog", useSQLite: true } },
    d1Databases: ["DB"],
  }));
  try {
    return await run(async (path, body) => {
      const response = await mf.dispatchFetch("http://fixture.local/" + path, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(`Fixture ${path} returned ${response.status}`);
      return response.json();
    });
  } finally {
    await mf.dispose();
  }
}

export async function comparePlans(request) {
  async function measure(indexed) {
    return {
      small: await request("catalog", { size: sizes.small, indexed }),
      large: await request("catalog", { size: sizes.large, indexed }),
    };
  }
  return { scan: await measure(false), indexed: await measure(true) };
}
