import { GenerateForm, type GenerateMode } from "@/features/content-generation";

export function ContentGeneratePage({ initialMode }: { initialMode?: GenerateMode }) {
  return <GenerateForm initialMode={initialMode} />;
}
