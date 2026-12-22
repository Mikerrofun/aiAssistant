export interface Project {
  id: string;
  name: string;
  description: string;
  profile: string;
  archived: boolean;
  createdAt: string;
}

export type ProjectEntryKind = "NOTE" | "DECISION" | "AGREEMENT" | "MATERIAL" | "CONTEXT";

export const PROJECT_ENTRY_KIND_LABELS: Record<ProjectEntryKind, string> = {
  NOTE: "Заметка",
  DECISION: "Решение",
  AGREEMENT: "Договорённость",
  MATERIAL: "Материал",
  CONTEXT: "Контекст",
};

export interface ProjectEntry {
  id: string;
  projectId: string;
  kind: ProjectEntryKind;
  title: string;
  body: string;
  createdAt: string;
}

export interface ProjectInput {
  name: string;
  description: string;
  profile: string;
}
