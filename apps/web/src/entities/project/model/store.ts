import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { SyncMeta } from "@/shared/api/workspace-meta";
import {
  archiveProjectNoteApi,
  confirmAgreementApi,
  createProjectApi,
  createProjectNoteApi,
  fetchProjectDetailApi,
  fetchProjectsApi,
  fetchProjectsMetaApi,
  setProjectArchivedApi,
  supersedeProjectNoteApi,
  updateProjectApi,
} from "../api/projects-api";
import { PROJECTS_STORAGE_KEY, PROJECTS_SYNC_TTL_MS } from "./config";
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
  syncMeta: SyncMeta;
  loading: boolean;
  loaded: boolean;
  error: string | null;
  syncProjects: (options?: { force?: boolean }) => Promise<void>;
  invalidateSyncMeta: () => void;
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

type PersistedProjectState = Pick<ProjectState, "projects" | "syncMeta">;

export const useProjectStore = create<ProjectState>()(
  persist(
    (set, get) => ({
      projects: [],
      entries: [],
      syncMeta: { etag: null, checkedAt: 0 },
      loading: false,
      loaded: false,
      error: null,

      syncProjects: async (options) => {
        const state = get();
        if (state.loading) return;

        const force = options?.force === true;
        const now = Date.now();
        if (
          !force &&
          state.syncMeta.etag !== null &&
          now - state.syncMeta.checkedAt < PROJECTS_SYNC_TTL_MS
        ) {
          return;
        }

        set({ loading: true, error: null });
        try {
          const meta = await fetchProjectsMetaApi();
          const current = get();
          if (current.syncMeta.etag === meta.etag) {
            set({
              syncMeta: { etag: meta.etag, checkedAt: Date.now() },
              loading: false,
              loaded: true,
              error: null,
            });
            return;
          }

          const tree = await fetchProjectsApi(true);
          const flat = flattenProjectsTree(tree);
          set({
            projects: flat,
            syncMeta: { etag: meta.etag, checkedAt: Date.now() },
            loading: false,
            loaded: true,
            error: null,
          });
        } catch (caught) {
          set({
            loading: false,
            error: caught instanceof Error ? caught.message : "Не удалось загрузить проекты",
          });
        }
      },

      invalidateSyncMeta: () => {
        set((state) => ({
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
      },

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
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
        return created;
      },

      updateProject: async (id, input) => {
        const updated = await updateProjectApi(id, input);
        set((state) => ({
          projects: upsertProjects(state.projects, [updated]),
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
        return updated;
      },

      setArchived: async (id, archived) => {
        const updated = await setProjectArchivedApi(id, archived);
        set((state) => ({
          projects: upsertProjects(state.projects, [updated]),
          syncMeta: { ...state.syncMeta, checkedAt: 0 },
        }));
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
    }),
    {
      name: PROJECTS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedProjectState => ({
        projects: state.projects,
        syncMeta: state.syncMeta,
      }),
    },
  ),
);
