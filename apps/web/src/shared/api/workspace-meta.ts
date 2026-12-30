export interface WorkspaceMeta {
  tasksMaxUpdatedAt: string | null;
  activeTasksCount: number;
  projectsMaxUpdatedAt: string | null;
  projectsCount: number;
  etag: string;
}

export interface SyncMeta {
  etag: string | null;
  checkedAt: number;
}
