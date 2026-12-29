import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/shared/db/client";
import { projects } from "@/shared/db/schema";
import type { ActiveProjectForRouting } from "../model/types";

export const projectsRepository = {
  async listActiveForRouting(): Promise<ActiveProjectForRouting[]> {
    return getDb()
      .select({
        id: projects.id,
        name: projects.name,
        description: projects.description,
        profile: projects.profile,
      })
      .from(projects)
      .where(and(eq(projects.isActive, true), isNull(projects.archivedAt)))
      .orderBy(asc(projects.name));
  },
};
