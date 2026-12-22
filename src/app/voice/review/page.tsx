import { VoiceReviewPage } from "@/views/voice-review/ui/voice-review-page";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ runId?: string | string[] }>;
}) {
  const params = await searchParams;
  const runId = Array.isArray(params.runId) ? params.runId[0] : params.runId;
  return <VoiceReviewPage runId={runId} />;
}
