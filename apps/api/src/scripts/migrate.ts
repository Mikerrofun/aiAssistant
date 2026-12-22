import { migrate } from "drizzle-orm/node-postgres/migrator";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { closeDb, getDb } from "@/shared/db/client";
import { loadProjectEnv } from "@/shared/lib/load-env";

loadProjectEnv();

async function main() {
  const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  await migrate(getDb(), { migrationsFolder: resolve(serverDir, "drizzle") });
  console.log("[migrate] done");
}

main()
  .catch((error) => {
    console.error("[migrate] failed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
