import { create } from "zustand";
import {
  archiveProjectNoteApi,
  confirmAgreementApi,
  createProjectApi,
  createProjectNoteApi,
  fetchProjectDetailApi,
  fetchProjectsApi,
  setProjectArchivedApi,
  supersedeProjectNoteApi,
  updateProjectApi,
} from "../api/projects-api";
import type { Project, ProjectEntry, ProjectEntryKind, ProjectInput } from "./types";

function flattenProjectsTree(roots: Project[]): Project[] {
  const flat: Project[] = [];
  for (const root of roots) {
    flat.push(root);
    if (Array.isArray(root.subprojects)) {
      for (const sub of root.subprojects) {
        flat.push(sub);
      }
    }
  }
  return flat;
}

function upsertProjects(existing: Project[], incoming: Project[]): Project[] {
  const byId = new Map(existing.map((item) => [item.id, item]));
  for (const project of incoming) {
    const prev = byId.get(project.id);
    byId.set(project.id, prev ? { ...prev, ...project } : project);
  }
  return Array.from(byId.values());
}

interface ProjectState {
  projects: Project[];
  entries: ProjectEntry[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
  fetchProjects: () => Promise<void>;
  fetchProjectDetail: (id: string, includeArchivedNotes?: boolean) => Promise<Project | null>;
  createProject: (input: ProjectInput) => Promise<Project>;
  updateProject: (id: string, input: Partial<ProjectInput>) => Promise<Project>;
  setArchived: (id: string, archived: boolean) => Promise<Project>;
  addEntry: (input: {
    projectId: string;
    kind: ProjectEntryKind;
    title: string;
    body: string;
  }) => Promise<ProjectEntry>;
  confirmAgreement: (noteId: string) => Promise<ProjectEntry>;
  supersedeEntry: (
    noteId: string,
    input: { title: string; body: string; kind?: ProjectEntryKind },
  ) => Promise<{ previousNote: ProjectEntry; newNote: ProjectEntry }>;
  archiveEntry: (noteId: string) => Promise<ProjectEntry>;
}

export const useProjectStore = create<ProjectState>((set) => ({
  projects: [],
  entries: [],
  loading: false,
  loaded: false,
  error: null,

  fetchProjects: async () => {
    set({ loading: true, error: null });
    try {
      const tree = await fetchProjectsApi(true);
      const flat = flattenProjectsTree(tree);
      set({ projects: flat, loading: false, loaded: true, error: null });
    } catch (caught) {
      set({
        loading: false,
        error: caught instanceof Error ? caught.message : "Не удалось загрузить проекты",
      });
    }
  },

  fetchProjectDetail: async (id, includeArchivedNotes = true) => {
    try {
      const detail = await fetchProjectDetailApi(id, { includeArchivedNotes });
      const incomingProjects: Project[] = [detail.project, ...detail.subprojects];
      if (detail.parent) incomingProjects.push(detail.parent);

      set((state) => ({
        projects: upsertProjects(state.projects, incomingProjects),
        entries: [
          ...state.entries.filter((entry) => entry.projectId !== id),
          ...detail.notes,
        ],
      }));
      return detail.project;
    } catch {
      return null;
    }
  },

  createProject: async (input) => {
    const created = await createProjectApi(input);
    set((state) => ({
      projects: upsertProjects(state.projects, [created]),
    }));
    // Refresh full tree counts/subprojects in background.
    void fetchProjectsApi(true)
      .then((tree) => set({ projects: flattenProjectsTree(tree), loaded: true }))
      .catch(() => {});
    return created;
  },

  updateProject: async (id, input) => {
    const updated = await updateProjectApi(id, input);
    set((state) => ({
      projects: upsertProjects(state.projects, [updated]),
    }));
    return updated;
  },

  setArchived: async (id, archived) => {
    const updated = await setProjectArchivedApi(id, archived);
    set((state) => ({
      projects: upsertProjects(state.projects, [updated]),
    }));
    void fetchProjectsApi(true)
      .then((tree) => set({ projects: flattenProjectsTree(tree), loaded: true }))
      .catch(() => {});
    return updated;
  },

  addEntry: async (input) => {
    const created = await createProjectNoteApi(input);
    set((state) => ({
      entries: [created, ...state.entries],
    }));
    return created;
  },

  confirmAgreement: async (noteId) => {
    const updated = await confirmAgreementApi(noteId);
    set((state) => ({
      entries: state.entries.map((entry) => (entry.id === noteId ? updated : entry)),
    }));
    return updated;
  },

  supersedeEntry: async (noteId, input) => {
    const result = await supersedeProjectNoteApi(noteId, input);
    set((state) => ({
      entries: [
        result.newNote,
        ...state.entries.map((entry) => (entry.id === noteId ? result.previousNote : entry)),
      ],
    }));
    return result;
  },

  archiveEntry: async (noteId) => {
    const updated = await archiveProjectNoteApi(noteId);
    set((state) => ({
      entries: state.entries.map((entry) => (entry.id === noteId ? updated : entry)),
    }));
    return updated;
  },
}));
