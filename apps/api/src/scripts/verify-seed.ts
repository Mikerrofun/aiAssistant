import { loadProjectEnv } from "@/shared/lib/load-env";
import { getDb } from "@/shared/db/client";
import { assistants, prompts } from "@/shared/db/schema";
import { closeDb } from "@/shared/db/client";

loadProjectEnv();

async function verify() {
  console.log("Проверка данных в базе...\n");
  const db = getDb();

  const assistantRows = await db.select().from(assistants);
  console.log(`Assistants: ${assistantRows.length} записей`);
  assistantRows.forEach(a => console.log(`  - ${a.key}: "${a.name}" (v${a.promptVersion}), tools: ${a.tools.length}`));

  const promptRows = await db.select().from(prompts);
  console.log(`\nPrompts: ${promptRows.length} записей`);
  promptRows.forEach(p => console.log(`  - ${p.name} (v${p.fileVersion}): ${p.text.substring(0, 60)}...`));
}

verify()
  .catch(err => {
    console.error("Ошибка:", err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
