import { eq } from "drizzle-orm";
import { getDb } from "@/shared/db/client";
import { prompts } from "@/shared/db/schema";
import type { Prompt } from "../model/types";

export const promptsRepository = {
  async getByName(name: string): Promise<Prompt | null> {
    const [row] = await getDb().select().from(prompts).where(eq(prompts.name, name)).limit(1);
    return row ?? null;
  },
};
