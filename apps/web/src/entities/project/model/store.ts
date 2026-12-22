import { create } from "zustand";
import { getTodayKey } from "@/shared/lib/date";
import { makeId } from "@/shared/lib/id";
import type { Project, ProjectEntry, ProjectEntryKind, ProjectInput } from "./types";

interface ProjectState {
  projects: Project[];
  entries: ProjectEntry[];
  createProject: (input: ProjectInput) => string;
  updateProject: (id: string, input: ProjectInput) => void;
  setArchived: (id: string, archived: boolean) => void;
  addEntry: (input: { projectId: string; kind: ProjectEntryKind; title: string; body: string }) => string;
}

export const useProjectStore = create<ProjectState>((set) => ({
  projects: [],
  entries: [],
  createProject: (input) => {
    const id = makeId("project");
    const project: Project = {
      id,
      name: input.name.trim(),
      description: input.description.trim(),
      profile: input.profile.trim(),
      archived: false,
      createdAt: getTodayKey(),
    };
    set((state) => ({ projects: [...state.projects, project] }));
    return id;
  },
  updateProject: (id, input) => {
    set((state) => ({
      projects: state.projects.map((project) =>
        project.id === id
          ? {
              ...project,
              name: input.name.trim(),
              description: input.description.trim(),
              profile: input.profile.trim(),
            }
          : project,
      ),
    }));
  },
  setArchived: (id, archived) => {
    set((state) => ({
      projects: state.projects.map((project) => (project.id === id ? { ...project, archived } : project)),
    }));
  },
  addEntry: ({ projectId, kind, title, body }) => {
    const id = makeId("entry");
    const entry: ProjectEntry = {
      id,
      projectId,
      kind,
      title: title.trim(),
      body: body.trim(),
      createdAt: new Date().toISOString(),
    };
    set((state) => ({ entries: [entry, ...state.entries] }));
    return id;
  },
}));
