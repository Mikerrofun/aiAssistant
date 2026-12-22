import { loadProjectEnv } from "@/shared/lib/load-env";
import { closeDb } from "@/shared/db/client";
import { seedDatabase } from "@/shared/db/seed";

loadProjectEnv();

async function main() {
  await seedDatabase();
  console.log("[seed] done");
}

main()
  .catch((error) => {
    console.error("[seed] failed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
