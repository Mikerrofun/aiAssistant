import { getPublicModelSettings } from "../../../../../../api/src/features/assistant/models/registry";

export async function GET() {
  return Response.json(getPublicModelSettings(), {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
