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

export const PROJECT_PRIORITY_LABELS: Record<ProjectPriority, string> = {
  P1: "P1 · Высокий",
  P2: "P2 · Средний",
  P3: "P3 · Низкий",
};

export const PROJECT_LIFECYCLE_LABELS: Record<ProjectLifecycle, string> = {
  PERMANENT: "Постоянный",
  TEMPORARY: "Временный",
  PLANNED: "Плановый",
  SUPPORTING: "Поддерживающий",
  EXPLORATORY: "Условный",
};

export interface Project {
  id: string;
  parentId: string | null;
  slug: string | null;
  name: string;
  description: string;
  profile: string;
  roleSummary: string;
  rules: string;
  priority: ProjectPriority;
  lifecycle: ProjectLifecycle;
  isActive: boolean;
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  activeTasksCount: number;
  subprojectsCount?: number;
  treeActiveTasksCount?: number;
  subprojects?: Project[];
}

export type ProjectEntryKind = "NOTE" | "DECISION" | "AGREEMENT" | "MATERIAL" | "CONTEXT";

export const PROJECT_ENTRY_KIND_LABELS: Record<ProjectEntryKind, string> = {
  NOTE: "Заметка",
  DECISION: "Решение",
  AGREEMENT: "Договорённость",
  MATERIAL: "Материал",
  CONTEXT: "Контекст",
};

export type AgreementStatus = "TENTATIVE" | "CONFIRMED" | "REVISED" | "CANCELLED";

export const AGREEMENT_STATUS_LABELS: Record<AgreementStatus, string> = {
  TENTATIVE: "Предварительная",
  CONFIRMED: "Подтверждена",
  REVISED: "Заменена",
  CANCELLED: "Отменена",
};

export interface ProjectNoteMetadata {
  participants?: string[];
  meetingDate?: string;
  legalStatus?: string;
  paymentModel?: string;
  contour?: "PUBLIC_COMMITTEE" | "COMMERCIAL_STRATECO" | "EXTRACT_BUSINESS" | "PERSONAL_FEES";
  links?: string[];
}

export interface ProjectEntry {
  id: string;
  projectId: string;
  kind: ProjectEntryKind;
  title: string;
  body: string;
  agreementStatus: AgreementStatus | null;
  supersededById: string | null;
  isActive: boolean;
  archivedAt: string | null;
  metadata: ProjectNoteMetadata | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectInput {
  parentId?: string | null;
  name: string;
  description: string;
  profile: string;
  roleSummary?: string;
  rules?: string;
  priority?: ProjectPriority;
  lifecycle?: ProjectLifecycle;
}

export function sortProjectsByPriority<T extends Pick<Project, "priority" | "name">>(
  items: readonly T[],
): T[] {
  return items.slice().sort((a, b) => {
    const rankDiff = PROJECT_PRIORITY_RANK[a.priority] - PROJECT_PRIORITY_RANK[b.priority];
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name, "ru");
  });
}
