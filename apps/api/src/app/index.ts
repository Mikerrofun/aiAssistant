import { closeDb } from "@/shared/db/client";
import { getServerConfig } from "@/shared/lib/env";
import { loadProjectEnv } from "@/shared/lib/load-env";
import { createApp } from "./app";

loadProjectEnv();

async function main() {
  const app = await createApp();
  const { port } = getServerConfig();

  const shutdown = async () => {
    await app.close();
    await closeDb();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await app.listen({ port, host: "0.0.0.0" });
}

main().catch((error) => {
  console.error("[server] failed to start:", error instanceof Error ? error.name : "unknown error");
  process.exit(1);
});
