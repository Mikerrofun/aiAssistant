import type { ProjectPriority } from "@/entities/project/model/types";

export type TaskStatus = "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type TaskPriority = "NORMAL" | "URGENT";

export type TaskRecord = {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  owner: string | null;
  assignee: string | null;
  nextStep: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dateApproximate: boolean;
  priority: TaskPriority;
  status: TaskStatus;
  completedAt: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type TaskWithProjectRecord = TaskRecord & {
  projectName: string;
  projectPriority: ProjectPriority;
  parentProjectId: string | null;
  parentProjectName: string | null;
  parentProjectPriority: ProjectPriority | null;
};

export type SimilarActiveTask = {
  id: string;
  projectId: string;
  title: string;
  assignee: string | null;
  dueDate: string | null;
  dueTime: string | null;
  status: TaskStatus;
  score: number;
};

export type FindSimilarTasksInput = {
  query: string;
  projectId?: string | null;
  projectIds?: string[];
  limit?: number;
  minTrgmSimilarity?: number;
};

export type ListTasksFilter = {
  projectId?: string;
  includeSubprojects?: boolean;
  status?: TaskStatus;
  assignee?: string;
  dateFrom?: string;
  dateTo?: string;
  includeArchivedProjects?: boolean;
};

export type CreateTaskInput = {
  projectId: string;
  title: string;
  description?: string | null;
  owner?: string | null;
  assignee?: string | null;
  nextStep?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
  dateApproximate?: boolean;
  priority?: TaskPriority;
  status?: TaskStatus;
};

export type UpdateTaskInput = {
  projectId?: string;
  title?: string;
  description?: string | null;
  owner?: string | null;
  assignee?: string | null;
  nextStep?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
  dateApproximate?: boolean;
  priority?: TaskPriority;
  status?: TaskStatus;
};
