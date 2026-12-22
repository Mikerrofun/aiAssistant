import { eq } from "drizzle-orm";
import { getDb } from "@/shared/db/client";
import { assistants } from "@/shared/db/schema";
import type { Assistant } from "../model/types";

export const assistantsRepository = {
  async getByKey(key: string): Promise<Assistant | null> {
    const [row] = await getDb().select().from(assistants).where(eq(assistants.key, key)).limit(1);
    return row ?? null;
  },
};
