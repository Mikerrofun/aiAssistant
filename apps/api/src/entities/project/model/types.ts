export type ProjectPriority = "P1" | "P2" | "P3";

export type ProjectLifecycle =
  | "PERMANENT"
  | "TEMPORARY"
  | "PLANNED"
  | "SUPPORTING"
  | "EXPLORATORY";

export const PROJECT_PRIORITY_RANK: Record<ProjectPriority, number> = {
  P1: 1,
  P2: 2,
  P3: 3,
};

export type ActiveProjectForRouting = {
  id: string;
  parentId: string | null;
  slug: string | null;
  name: string;
  description: string | null;
  profile: string | null;
  roleSummary: string | null;
  rules: string | null;
  priority: ProjectPriority;
  lifecycle: ProjectLifecycle;
};

export type ProjectRecord = ActiveProjectForRouting & {
  userId: string | null;
  isActive: boolean;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateProjectInput = {
  parentId?: string | null;
  slug?: string | null;
  name: string;
  description?: string | null;
  profile?: string | null;
  roleSummary?: string | null;
  rules?: string | null;
  priority?: ProjectPriority;
  lifecycle?: ProjectLifecycle;
};

export type UpdateProjectInput = {
  name?: string;
  description?: string | null;
  profile?: string | null;
  roleSummary?: string | null;
  rules?: string | null;
  priority?: ProjectPriority;
  lifecycle?: ProjectLifecycle;
};

export type ProjectRoutingNode = {
  root: ActiveProjectForRouting;
  subprojects: ActiveProjectForRouting[];
};

export function compareProjectsByPriorityAndName(
  left: Pick<ActiveProjectForRouting, "priority" | "name">,
  right: Pick<ActiveProjectForRouting, "priority" | "name">,
): number {
  const rankDiff = PROJECT_PRIORITY_RANK[left.priority] - PROJECT_PRIORITY_RANK[right.priority];
  if (rankDiff !== 0) return rankDiff;
  return left.name.localeCompare(right.name, "ru");
}

export function buildProjectRoutingTree(
  projects: readonly ActiveProjectForRouting[],
): ProjectRoutingNode[] {
  const roots = projects
    .filter((project) => project.parentId === null)
    .slice()
    .sort(compareProjectsByPriorityAndName);

  const subprojectsByParent = new Map<string, ActiveProjectForRouting[]>();
  for (const project of projects) {
    if (!project.parentId) continue;
    const bucket = subprojectsByParent.get(project.parentId);
    if (bucket) {
      bucket.push(project);
    } else {
      subprojectsByParent.set(project.parentId, [project]);
    }
  }

  return roots.map((root) => ({
    root,
    subprojects: (subprojectsByParent.get(root.id) ?? [])
      .slice()
      .sort(compareProjectsByPriorityAndName),
  }));
}

function expandProjectScope(
  projectId: string,
  byId: ReadonlyMap<string, ActiveProjectForRouting>,
  childrenByParent: ReadonlyMap<string, string[]>,
): string[] {
  const project = byId.get(projectId);
  if (!project) return [];

  if (project.parentId === null) {
    return [project.id, ...(childrenByParent.get(project.id) ?? [])];
  }

  return byId.has(project.parentId) ? [project.id, project.parentId] : [project.id];
}

export function resolveTaskSearchProjectIds(
  selectedProjectId: string | null,
  projects: readonly ActiveProjectForRouting[],
  candidateProjectIds: readonly string[] = [],
): string[] {
  const byId = new Map(projects.map((project) => [project.id, project]));
  const childrenByParent = new Map<string, string[]>();

  for (const project of projects) {
    if (!project.parentId) continue;
    const list = childrenByParent.get(project.parentId);
    if (list) {
      list.push(project.id);
    } else {
      childrenByParent.set(project.parentId, [project.id]);
    }
  }

  if (selectedProjectId) {
    return expandProjectScope(selectedProjectId, byId, childrenByParent);
  }

  if (candidateProjectIds.length === 0) {
    return [];
  }

  const unique = new Set<string>();
  for (const candidateId of candidateProjectIds) {
    for (const resolvedId of expandProjectScope(candidateId, byId, childrenByParent)) {
      unique.add(resolvedId);
    }
  }
  return Array.from(unique);
}
