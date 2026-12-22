import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function loadProjectEnv(): void {
  const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  loadEnv({ path: resolve(serverDir, "../.env.development.local") });
  loadEnv({ path: resolve(serverDir, ".env") });
}
