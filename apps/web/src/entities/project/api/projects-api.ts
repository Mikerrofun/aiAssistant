import { apiRequest } from "@/shared/api/http";
import type { WorkspaceMeta } from "@/shared/api/workspace-meta";
import type {
  AgreementStatus,
  Project,
  ProjectEntry,
  ProjectEntryKind,
  ProjectInput,
  ProjectNoteMetadata,
} from "../model/types";
import type { Task } from "@/entities/task/model/types";

export async function fetchProjectsMetaApi(): Promise<WorkspaceMeta> {
  return apiRequest<WorkspaceMeta>("/api/projects/meta");
}

type RawProjectNote = {
  id: string;
  projectId: string;
  type: ProjectEntryKind;
  title: string;
  content: string;
  agreementStatus: AgreementStatus | null;
  supersededById: string | null;
  isActive: boolean;
  archivedAt: string | null;
  metadata: ProjectNoteMetadata | null;
  createdAt: string;
  updatedAt: string;
};

export function mapRawNoteToEntry(raw: RawProjectNote): ProjectEntry {
  return {
    id: raw.id,
    projectId: raw.projectId,
    kind: raw.type,
    title: raw.title,
    body: raw.content,
    agreementStatus: raw.agreementStatus ?? null,
    supersededById: raw.supersededById ?? null,
    isActive: raw.isActive,
    archivedAt: raw.archivedAt ?? null,
    metadata: raw.metadata ?? null,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export async function fetchProjectsApi(includeArchived = true): Promise<Project[]> {
  const query = includeArchived ? "?includeArchived=true" : "?includeArchived=false";
  const data = await apiRequest<{ projects: Project[] }>(`/api/projects${query}`);
  return data.projects;
}

export async function fetchProjectDetailApi(
  id: string,
  options?: { includeArchivedNotes?: boolean },
): Promise<{
  project: Project;
  parent: Project | null;
  subprojects: Project[];
  tasks: Task[];
  notes: ProjectEntry[];
}> {
  const query = options?.includeArchivedNotes ? "?includeArchivedNotes=true" : "";
  const data = await apiRequest<{
    project: Project;
    parent: Project | null;
    subprojects: Project[];
    tasks: Task[];
    notes: RawProjectNote[];
  }>(`/api/projects/${encodeURIComponent(id)}${query}`);

  return {
    project: data.project,
    parent: data.parent,
    subprojects: data.subprojects,
    tasks: data.tasks,
    notes: data.notes.map(mapRawNoteToEntry),
  };
}

export async function createProjectApi(input: ProjectInput): Promise<Project> {
  const data = await apiRequest<{ project: Project }>("/api/projects", {
    method: "POST",
    body: JSON.stringify({
      parentId: input.parentId || null,
      name: input.name.trim(),
      description: input.description.trim() || null,
      profile: input.profile.trim() || null,
      roleSummary: input.roleSummary?.trim() || null,
      rules: input.rules?.trim() || null,
      priority: input.priority ?? "P2",
      lifecycle: input.lifecycle ?? "PERMANENT",
    }),
  });
  return data.project;
}

export async function updateProjectApi(id: string, input: Partial<ProjectInput>): Promise<Project> {
  const data = await apiRequest<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return data.project;
}

export async function setProjectArchivedApi(id: string, archived: boolean): Promise<Project> {
  const action = archived ? "archive" : "restore";
  const data = await apiRequest<{ project: Project }>(
    `/api/projects/${encodeURIComponent(id)}/${action}`,
    { method: "POST" },
  );
  return data.project;
}

export async function createProjectNoteApi(input: {
  projectId: string;
  kind: ProjectEntryKind;
  title: string;
  body: string;
  agreementStatus?: AgreementStatus | null;
}): Promise<ProjectEntry> {
  const data = await apiRequest<{ note: RawProjectNote }>(
    `/api/projects/${encodeURIComponent(input.projectId)}/notes`,
    {
      method: "POST",
      body: JSON.stringify({
        type: input.kind,
        title: input.title.trim(),
        content: input.body.trim(),
        agreementStatus: input.kind === "AGREEMENT" ? (input.agreementStatus ?? "TENTATIVE") : null,
      }),
    },
  );
  return mapRawNoteToEntry(data.note);
}

export async function confirmAgreementApi(noteId: string): Promise<ProjectEntry> {
  const data = await apiRequest<{ note: RawProjectNote }>(
    `/api/project-notes/${encodeURIComponent(noteId)}/confirm-agreement`,
    { method: "POST" },
  );
  return mapRawNoteToEntry(data.note);
}

export async function supersedeProjectNoteApi(
  noteId: string,
  input: { title: string; body: string; kind?: ProjectEntryKind },
): Promise<{ previousNote: ProjectEntry; newNote: ProjectEntry }> {
  const data = await apiRequest<{ previousNote: RawProjectNote; newNote: RawProjectNote }>(
    `/api/project-notes/${encodeURIComponent(noteId)}/supersede`,
    {
      method: "POST",
      body: JSON.stringify({
        title: input.title.trim(),
        content: input.body.trim(),
        type: input.kind,
      }),
    },
  );
  return {
    previousNote: mapRawNoteToEntry(data.previousNote),
    newNote: mapRawNoteToEntry(data.newNote),
  };
}

export async function archiveProjectNoteApi(noteId: string): Promise<ProjectEntry> {
  const data = await apiRequest<{ note: RawProjectNote }>(
    `/api/project-notes/${encodeURIComponent(noteId)}/archive`,
    { method: "POST" },
  );
  return mapRawNoteToEntry(data.note);
}
