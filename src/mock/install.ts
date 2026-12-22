import { useAuditStore } from "@/entities/audit/model/store";
import { useBillingStore } from "@/entities/billing/model/store";
import { useMarketingStore } from "@/entities/marketing/model/store";
import type { Post, PostVersion } from "@/entities/marketing/model/types";
import { useProjectStore } from "@/entities/project/model/store";
import { useSettingsStore } from "@/entities/settings/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import { getTodayKey, shiftDateKey } from "@/shared/lib/date";
import { makeId } from "@/shared/lib/id";
import { MOCK_ENABLED } from "./config";
import { createSeedEvents } from "./data/audit";
import { MOCK_BALANCE, MOCK_BILLING_OPERATIONS } from "./data/billing";
import { createSeedIdeas, createSeedPosts, createSeedSources } from "./data/marketing";
import { createSeedEntries, createSeedProjects } from "./data/projects";
import { MOCK_SETTINGS } from "./data/settings";
import { createSeedTasks } from "./data/tasks";
import { createSeedVoiceDraft, MOCK_RECORDING_SECONDS } from "./data/voice";
import { buildPostText, pickCoverImages, reviseText } from "./demo/content";

const INSTALL_FLAG = "__aiAssistantMockInstalled";

function nextVersionNumber(post: Post): number {
  return post.versions.reduce((max, version) => Math.max(max, version.version), 0) + 1;
}

function installMarketingDemo() {
  const nowIso = () => new Date().toISOString();

  useMarketingStore.setState({
    ideas: createSeedIdeas(),
    posts: createSeedPosts(),
    sources: createSeedSources(),
    lastDigestDate: getTodayKey(),

    createPostFromIdea: (ideaId) => {
      const { ideas, posts } = useMarketingStore.getState();
      const idea = ideas.find((item) => item.id === ideaId);
      if (!idea) return null;

      if (idea.postId) {
        const existing = posts.find((post) => post.id === idea.postId);
        if (existing && existing.status !== "REJECTED") return existing.id;
      }

      const now = nowIso();
      const postId = makeId("post");
      const text = buildPostText(idea.title, idea.summary);
      const imageOptions = pickCoverImages(`${idea.title} ${idea.summary}`);
      const post: Post = {
        id: postId,
        ideaId,
        title: idea.title,
        status: "GENERATED",
        text,
        imageUrl: imageOptions[0] ?? "",
        imageOptions,
        imageVersion: 1,
        sourceLabel: idea.sourceLabel,
        versions: [
          {
            id: `${postId}-v1`,
            version: 1,
            text,
            note: "Сгенерировано по идее",
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };

      useMarketingStore.setState((state) => ({
        posts: [post, ...state.posts],
        ideas: state.ideas.map((item) =>
          item.id === ideaId ? { ...item, status: "GENERATED", postId } : item,
        ),
      }));

      return postId;
    },

    createPostFromOwn: ({ title, notes, sourceLabel }) => {
      const now = nowIso();
      const postId = makeId("post");
      const text = buildPostText(title, notes);
      const imageOptions = pickCoverImages(`${title} ${notes}`);
      const post: Post = {
        id: postId,
        title: title.trim(),
        status: "GENERATED",
        text,
        imageUrl: imageOptions[0] ?? "",
        imageOptions,
        imageVersion: 1,
        sourceLabel: sourceLabel ?? "Свои материалы",
        versions: [
          {
            id: `${postId}-v1`,
            version: 1,
            text,
            note: sourceLabel ? "Сгенерировано по ссылке" : "Сгенерировано по своим материалам",
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };

      useMarketingStore.setState((state) => ({ posts: [post, ...state.posts] }));
      return postId;
    },

    revisePost: (postId, remark) => {
      const post = useMarketingStore.getState().posts.find((item) => item.id === postId);
      if (!post) return;

      const now = nowIso();
      const version: PostVersion = {
        id: `${postId}-v${nextVersionNumber(post)}`,
        version: nextVersionNumber(post),
        text: reviseText(post.text, remark),
        note: remark.trim(),
        createdAt: now,
      };

      useMarketingStore.setState((state) => ({
        posts: state.posts.map((item) =>
          item.id === postId
            ? {
                ...item,
                text: version.text,
                versions: [...item.versions, version],
                updatedAt: now,
              }
            : item,
        ),
      }));
    },
  });
}

export function installMockData() {
  if (!MOCK_ENABLED) return;

  const scope = globalThis as typeof globalThis & { [INSTALL_FLAG]?: boolean };
  if (scope[INSTALL_FLAG]) return;
  scope[INSTALL_FLAG] = true;

  useTaskStore.setState({
    tasks: createSeedTasks(),
    voiceDraft: createSeedVoiceDraft(),
    voiceRecordingSeconds: MOCK_RECORDING_SECONDS,
    resetVoiceDraft: () => {
      useTaskStore.setState({
        voiceDraft: createSeedVoiceDraft(),
        voiceRecordingSeconds: MOCK_RECORDING_SECONDS,
      });
    },
  });

  useProjectStore.setState({
    projects: createSeedProjects(),
    entries: createSeedEntries(),
  });

  useAuditStore.setState({ events: createSeedEvents() });
  useSettingsStore.setState(MOCK_SETTINGS);
  useBillingStore.setState({
    balance: MOCK_BALANCE,
    operations: MOCK_BILLING_OPERATIONS,
  });
  installMarketingDemo();

  const digestDate = shiftDateKey(getTodayKey(), 0);
  useMarketingStore.setState({ lastDigestDate: digestDate });
}
