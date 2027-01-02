import { closeDb } from "@/shared/db/client";
import { getServerConfig } from "@/shared/lib/env";
import { extractErrorMeta, recordError } from "@/shared/lib/error-logger";
import { loadProjectEnv } from "@/shared/lib/load-env";
import { createApp } from "./app";

loadProjectEnv();

process.on("unhandledRejection", (reason) => {
  const meta = extractErrorMeta(reason);
  console.error("[process] unhandledRejection:", meta.message);
  recordError({
    source: "process",
    stage: "unhandledRejection",
    code: meta.code,
    message: meta.message,
    severity: "error",
    details: meta.details,
  });
});

process.on("uncaughtException", (error) => {
  const meta = extractErrorMeta(error);
  console.error("[process] uncaughtException:", meta.message);
  recordError({
    source: "process",
    stage: "uncaughtException",
    code: meta.code,
    message: meta.message,
    severity: "error",
    details: meta.details,
  });
});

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
  const meta = extractErrorMeta(error);
  console.error("[server] failed to start:", error instanceof Error ? error.name : "unknown error");
  recordError({
    source: "process",
    stage: "server.start",
    code: meta.code,
    message: meta.message,
    severity: "error",
    details: meta.details,
  });
  process.exit(1);
});
