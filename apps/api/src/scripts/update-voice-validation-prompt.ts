import { loadProjectEnv } from "@/shared/lib/load-env";
import { closeDb } from "@/shared/db/client";
import {
  formatPromptUpsertLog,
  loadVoiceValidationPrompt,
  upsertPromptWithAutoVersion,
} from "@/shared/db/seed";

loadProjectEnv();

async function main() {
  const text = loadVoiceValidationPrompt();
  const result = await upsertPromptWithAutoVersion({
    name: "voice_validation",
    text,
  });
  console.log(`[update] ${formatPromptUpsertLog(result)}`);
}

main()
  .catch((error) => {
    console.error(
      "[update] failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
