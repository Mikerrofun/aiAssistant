import { PostDraftPage } from "@/views/post-draft/ui/post-draft-page";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PostDraftPage postId={id} />;
}
