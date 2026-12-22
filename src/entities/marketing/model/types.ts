export type IdeaStatus = "IDEA" | "DEFERRED" | "GENERATED" | "APPROVED" | "REJECTED";
export type SourceKind = "TELEGRAM" | "MAX" | "WEB" | "OWN";
export type PostStatus = "GENERATED" | "APPROVED" | "REJECTED";

export const IDEA_STATUS_LABELS: Record<IdeaStatus, string> = {
  IDEA: "Идея",
  DEFERRED: "Отложено",
  GENERATED: "Сгенерировано",
  APPROVED: "Утверждено",
  REJECTED: "Отклонено",
};

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  TELEGRAM: "Telegram-канал",
  MAX: "MAX-канал",
  WEB: "Сайт или медиа",
  OWN: "Свои материалы",
};

export interface Idea {
  id: string;
  title: string;
  summary: string;
  sourceKind: SourceKind;
  sourceLabel: string;
  sourceUrl?: string;
  discoveredAt: string;
  status: IdeaStatus;
  deferredUntil?: string;
  deferredByUser?: boolean;
  postId?: string;
}

export interface PostVersion {
  id: string;
  version: number;
  text: string;
  note?: string;
  createdAt: string;
}

export interface Post {
  id: string;
  ideaId?: string;
  title: string;
  status: PostStatus;
  text: string;
  imageUrl: string;
  imageOptions: string[];
  imageVersion: number;
  sourceLabel?: string;
  versions: PostVersion[];
  createdAt: string;
  updatedAt: string;
}

export type SourceChannelKind = Exclude<SourceKind, "OWN">;

export interface Source {
  id: string;
  kind: SourceChannelKind;
  title: string;
  handle: string;
  enabled: boolean;
}

export interface OwnMaterialInput {
  title: string;
  notes: string;
  sourceLabel?: string;
}
