import { eq } from "drizzle-orm";
import { getDb } from "@/shared/db/client";
import { assistants } from "@/shared/db/schema";
import type { Assistant } from "../model/types";

export const assistantsRepository = {
  async getByKey(key: string): Promise<Assistant | null> {
    const [row] = await getDb().select().from(assistants).where(eq(assistants.key, key)).limit(1);
    return row ?? null;
  },

  async updateContextTtl(key: string, contextTtlMinutes: number): Promise<Assistant | null> {
    const [row] = await getDb()
      .update(assistants)
      .set({
        contextTtlMinutes,
        updatedAt: new Date(),
      })
      .where(eq(assistants.key, key))
      .returning();
    return row ?? null;
  },
};
