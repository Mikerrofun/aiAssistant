import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function loadProjectEnv(): void {
  const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  loadEnv({ path: resolve(apiDir, "../../.env") });
  loadEnv({ path: resolve(apiDir, "../../.env.development.local") });
  loadEnv({ path: resolve(apiDir, ".env") });
}
