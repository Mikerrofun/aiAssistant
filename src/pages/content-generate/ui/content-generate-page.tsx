import { GenerateForm, type GenerateMode } from "@/features/content-generation/ui/generate-form";

export function ContentGeneratePage({ initialMode }: { initialMode?: GenerateMode }) {
  return <GenerateForm initialMode={initialMode} />;
}
