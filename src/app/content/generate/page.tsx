import { ContentGeneratePage } from "@/pages/content-generate/ui/content-generate-page";
import type { GenerateMode } from "@/features/content-generation/ui/generate-form";

const MODE_MAP: Record<string, GenerateMode> = {
  sources: "SOURCES",
  link: "LINK",
  own: "OWN",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string | string[] }>;
}) {
  const { mode } = await searchParams;
  const modeValue = typeof mode === "string" ? mode : undefined;
  const initialMode = modeValue ? MODE_MAP[modeValue] : undefined;
  return <ContentGeneratePage initialMode={initialMode} />;
}
