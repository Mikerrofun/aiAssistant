import { create } from "zustand";
import { getTodayKey, shiftDateKey } from "@/shared/lib/date";
import { makeId } from "@/shared/lib/id";
import type { Idea, OwnMaterialInput, Post, PostVersion, Source, SourceChannelKind } from "./types";

function nextVersionNumber(post: Post): number {
  return post.versions.reduce((max, version) => Math.max(max, version.version), 0) + 1;
}

interface MarketingState {
  ideas: Idea[];
  posts: Post[];
  sources: Source[];
  lastDigestDate: string;
  rejectIdea: (id: string) => void;
  deferIdea: (id: string, days: number) => void;
  deferIdeaUntil: (id: string, dateKey: string) => void;
  createPostFromIdea: (ideaId: string) => string | null;
  createPostFromOwn: (input: OwnMaterialInput) => string;
  revisePost: (postId: string, remark: string) => void;
  updatePostText: (postId: string, text: string) => void;
  regenerateImage: (postId: string) => void;
  approvePost: (postId: string) => void;
  rejectPost: (postId: string) => void;
  addSource: (input: { kind: SourceChannelKind; title: string; handle: string }) => void;
  toggleSource: (id: string) => void;
}

export const useMarketingStore = create<MarketingState>((set, get) => ({
  ideas: [],
  posts: [],
  sources: [],
  lastDigestDate: getTodayKey(),

  rejectIdea: (id) => {
    set((state) => ({
      ideas: state.ideas.map((idea) => (idea.id === id ? { ...idea, status: "REJECTED" } : idea)),
    }));
  },

  deferIdea: (id, days) => {
    get().deferIdeaUntil(id, shiftDateKey(getTodayKey(), days));
  },

  deferIdeaUntil: (id, dateKey) => {
    set((state) => ({
      ideas: state.ideas.map((idea) =>
        idea.id === id
          ? { ...idea, status: "DEFERRED", deferredUntil: dateKey, deferredByUser: true }
          : idea,
      ),
    }));
  },

  createPostFromIdea: (ideaId) => {
    const idea = get().ideas.find((item) => item.id === ideaId);
    if (!idea) return null;

    if (idea.postId) {
      const existing = get().posts.find((post) => post.id === idea.postId);
      if (existing && existing.status !== "REJECTED") return existing.id;
    }

    const now = new Date().toISOString();
    const postId = makeId("post");
    const text = idea.summary.trim();
    const post: Post = {
      id: postId,
      ideaId,
      title: idea.title,
      status: "GENERATED",
      text,
      imageUrl: "",
      imageOptions: [],
      imageVersion: 1,
      sourceLabel: idea.sourceLabel,
      versions: [
        {
          id: `${postId}-v1`,
          version: 1,
          text,
          note: "Черновик по идее",
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    set((state) => ({
      posts: [post, ...state.posts],
      ideas: state.ideas.map((item) =>
        item.id === ideaId ? { ...item, status: "GENERATED", postId } : item,
      ),
    }));

    return postId;
  },

  createPostFromOwn: ({ title, notes, sourceLabel }) => {
    const now = new Date().toISOString();
    const postId = makeId("post");
    const text = notes.trim();
    const post: Post = {
      id: postId,
      title: title.trim(),
      status: "GENERATED",
      text,
      imageUrl: "",
      imageOptions: [],
      imageVersion: 1,
      sourceLabel: sourceLabel ?? "Свои материалы",
      versions: [
        {
          id: `${postId}-v1`,
          version: 1,
          text,
          note: sourceLabel ? "Черновик по ссылке" : "Черновик по своим материалам",
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    set((state) => ({ posts: [post, ...state.posts] }));
    return postId;
  },

  revisePost: (postId, remark) => {
    const post = get().posts.find((item) => item.id === postId);
    if (!post) return;
    const now = new Date().toISOString();
    const version: PostVersion = {
      id: `${postId}-v${nextVersionNumber(post)}`,
      version: nextVersionNumber(post),
      text: post.text,
      note: remark.trim(),
      createdAt: now,
    };
    set((state) => ({
      posts: state.posts.map((item) =>
        item.id === postId
          ? {
              ...item,
              versions: [...item.versions, version],
              updatedAt: now,
            }
          : item,
      ),
    }));
  },

  updatePostText: (postId, text) => {
    const post = get().posts.find((item) => item.id === postId);
    if (!post) return;
    const now = new Date().toISOString();
    const version: PostVersion = {
      id: `${postId}-v${nextVersionNumber(post)}`,
      version: nextVersionNumber(post),
      text,
      note: "Ручная правка",
      createdAt: now,
    };
    set((state) => ({
      posts: state.posts.map((item) =>
        item.id === postId ? { ...item, text, versions: [...item.versions, version], updatedAt: now } : item,
      ),
    }));
  },

  regenerateImage: (postId) => {
    set((state) => ({
      posts: state.posts.map((post) => {
        if (post.id !== postId || post.imageOptions.length === 0) return post;
        const nextVersion = post.imageVersion + 1;
        const nextImage = post.imageOptions[nextVersion % post.imageOptions.length] ?? post.imageUrl;
        return { ...post, imageUrl: nextImage, imageVersion: nextVersion, updatedAt: new Date().toISOString() };
      }),
    }));
  },

  approvePost: (postId) => {
    const post = get().posts.find((item) => item.id === postId);
    if (!post) return;
    const now = new Date().toISOString();
    set((state) => ({
      posts: state.posts.map((item) =>
        item.id === postId ? { ...item, status: "APPROVED", updatedAt: now } : item,
      ),
      ideas: post.ideaId
        ? state.ideas.map((idea) => (idea.id === post.ideaId ? { ...idea, status: "APPROVED" } : idea))
        : state.ideas,
    }));
  },

  rejectPost: (postId) => {
    const post = get().posts.find((item) => item.id === postId);
    if (!post) return;
    const now = new Date().toISOString();
    set((state) => ({
      posts: state.posts.map((item) =>
        item.id === postId ? { ...item, status: "REJECTED", updatedAt: now } : item,
      ),
      ideas: post.ideaId
        ? state.ideas.map((idea) => (idea.id === post.ideaId ? { ...idea, status: "REJECTED" } : idea))
        : state.ideas,
    }));
  },

  addSource: ({ kind, title, handle }) => {
    const source: Source = {
      id: makeId("source"),
      kind,
      title: title.trim(),
      handle: handle.trim(),
      enabled: true,
    };
    set((state) => ({ sources: [...state.sources, source] }));
  },

  toggleSource: (id) => {
    set((state) => ({
      sources: state.sources.map((source) =>
        source.id === id ? { ...source, enabled: !source.enabled } : source,
      ),
    }));
  },
}));
