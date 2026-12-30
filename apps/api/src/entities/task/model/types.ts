export type TaskStatus = "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type TaskPriority = "NORMAL" | "URGENT";

export type SimilarActiveTask = {
  id: string;
  projectId: string;
  title: string;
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
