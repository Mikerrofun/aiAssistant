"use client";

import { useRouter } from "next/navigation";
import { useTaskStore } from "@/entities/task/model/store";
import { VoiceRecorder } from "@/features/voice-recording/ui/voice-recorder";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";

export function VoicePage() {
  const router = useRouter();
  const resetVoiceDraft = useTaskStore((state) => state.resetVoiceDraft);

  const handleStop = () => {
    resetVoiceDraft();
    router.push("/voice/review");
  };

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Голосовой ввод"
        description="Назовите задачу, проект и срок, если он известен."
      />

      <VoiceRecorder onStop={handleStop} onCancel={() => router.push("/")} />

      <InfoNote>Можно надиктовать задачи для разных проектов за одну запись.</InfoNote>
    </div>
  );
}
