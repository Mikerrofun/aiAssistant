import { AgentPage } from "@/views/agent/ui/agent-page";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ runId?: string | string[] }>;
}) {
  const params = await searchParams;
  const raw = params.runId;
  const runId = Array.isArray(raw) ? raw[0] : raw;
  return <AgentPage initialRunId={runId} />;
}
