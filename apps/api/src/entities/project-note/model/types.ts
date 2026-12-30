import type { ProjectNoteMetadata } from "@/shared/db/schema";

export type { ProjectNoteContour, ProjectNoteMetadata } from "@/shared/db/schema";

export type ProjectNoteType = "NOTE" | "DECISION" | "AGREEMENT" | "MATERIAL" | "CONTEXT";

export type AgreementStatus = "TENTATIVE" | "CONFIRMED" | "REVISED" | "CANCELLED";

export type ProjectNoteRecord = {
  id: string;
  projectId: string;
  runId: string | null;
  title: string;
  content: string;
  type: ProjectNoteType;
  agreementStatus: AgreementStatus | null;
  supersededById: string | null;
  isActive: boolean;
  archivedAt: Date | null;
  metadata: ProjectNoteMetadata | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ListProjectNotesOptions = {
  includeSubprojects?: boolean;
  includeArchived?: boolean;
  type?: ProjectNoteType;
  agreementStatus?: AgreementStatus;
};

export type CreateProjectNoteInput = {
  projectId: string;
  runId?: string | null;
  title: string;
  content: string;
  type?: ProjectNoteType;
  agreementStatus?: AgreementStatus | null;
  metadata?: ProjectNoteMetadata | null;
};

export type UpdateProjectNoteInput = {
  title?: string;
  content?: string;
  metadata?: ProjectNoteMetadata | null;
};

export type SupersedeProjectNoteInput = {
  title: string;
  content: string;
  type?: ProjectNoteType;
  agreementStatus?: AgreementStatus | null;
  metadata?: ProjectNoteMetadata | null;
};
