"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuditStore } from "@/entities/audit/model/store";
import { useMarketingStore } from "@/entities/marketing/model/store";

export function usePostEditor(postId: string) {
  const router = useRouter();

  const post = useMarketingStore((state) => state.posts.find((item) => item.id === postId));
  const revisePost = useMarketingStore((state) => state.revisePost);
  const updatePostText = useMarketingStore((state) => state.updatePostText);
  const regenerateImage = useMarketingStore((state) => state.regenerateImage);
  const approvePost = useMarketingStore((state) => state.approvePost);
  const rejectPost = useMarketingStore((state) => state.rejectPost);
  const logAudit = useAuditStore((state) => state.log);

  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [remark, setRemark] = useState("");
  const [revisionNotice, setRevisionNotice] = useState<string | null>(null);
  const [revising, setRevising] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const startEdit = () => {
    if (!post) return;
    setDraftText(post.text);
    setEditing(true);
  };

  const saveText = () => {
    if (!post) return;
    const nextText = draftText.trim();
    if (nextText && nextText !== post.text) {
      updatePostText(postId, nextText);
      logAudit({
        category: "CONTENT",
        title: "Текст поста изменён вручную",
        detail: `«${post.title}»`,
      });
    }
    setEditing(false);
  };

  const revise = (value: string) => {
    if (revising || !post) return;
    setRevising(true);
    setRevisionNotice(null);

    window.setTimeout(() => {
      revisePost(postId, value);
      setRevising(false);
      setRevisionNotice("Готова новая версия — проверьте текст выше.");
      logAudit({
        category: "CONTENT",
        title: "Запрошена новая версия текста",
        detail: `«${post.title}» · ${value}`,
      });
    }, 700);
  };

  const submitRemark = () => {
    const value = remark.trim();
    if (value.length < 2) return;
    setRemark("");
    revise(value);
  };

  const changeRemark = (value: string) => {
    setRemark(value);
    if (revisionNotice) setRevisionNotice(null);
  };

  const handleRegenerateImage = () => {
    if (imageBusy || !post) return;
    setImageBusy(true);

    window.setTimeout(() => {
      regenerateImage(postId);
      setImageBusy(false);
      logAudit({
        category: "CONTENT",
        title: "Обложка перегенерирована",
        detail: `«${post.title}»`,
      });
    }, 650);
  };

  const approve = () => {
    if (!post) return;
    approvePost(postId);
    logAudit({
      category: "CONTENT",
      title: "Пост утверждён",
      detail: `«${post.title}»`,
    });
  };

  const reject = () => {
    if (!post) return;
    rejectPost(postId);
    logAudit({
      category: "CONTENT",
      title: "Черновик отклонён",
      detail: `«${post.title}»`,
      outcome: "CANCELLED",
    });
    router.push("/content");
  };

  const copy = async () => {
    if (!post) return;
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(`${post.title}\n\n${post.text}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFailed(true);
    }
  };

  const goBack = () => router.push("/content");

  return {
    post,
    approved: post?.status === "APPROVED",
    editable: post?.status === "GENERATED",
    editing,
    draftText,
    remark,
    revisionNotice,
    revising,
    imageBusy,
    copied,
    copyFailed,
    setDraftText,
    startEdit,
    saveText,
    cancelEdit: () => setEditing(false),
    revise,
    submitRemark,
    changeRemark,
    handleRegenerateImage,
    approve,
    reject,
    copy,
    goBack,
  };
}
