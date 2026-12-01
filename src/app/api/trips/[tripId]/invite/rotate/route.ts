import { changeInvite } from "@/server/invite-api";

export async function POST(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  return changeInvite(request, (await params).tripId, "rotate");
}
