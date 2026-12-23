import { loadProjectEnv } from "@/shared/lib/load-env";
import { closeDb, getDb } from "@/shared/db/client";
import { prompts } from "@/shared/db/schema";
import { eq } from "drizzle-orm";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

loadProjectEnv();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, "../../../..");

const promptText = readFileSync(
  join(projectRoot, "docs/Prompt/VoiceValidation.md"),
  "utf-8"
)
  .split("```text")[1]
  .split("```")[0]
  .trim();

async function main() {
  const db = getDb();

  console.log("[update] Удаляю старую запись voice_validation...");
  await db.delete(prompts).where(eq(prompts.name, "voice_validation"));

  console.log("[update] Добавляю новую запись voice_validation с версией 2...");
  await db.insert(prompts).values({
    name: "voice_validation",
    text: promptText,
    fileVersion: "2",
  });

  console.log("[update] Готово! Промпт voice_validation обновлён до версии 2.");
}

main()
  .catch((error) => {
    console.error(
      "[update] failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
