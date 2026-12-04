import { photoError, photoUser } from "@/server/photo-api";
import { listPhotos, PhotoProblem } from "@/server/photos";
import { privateHeaders } from "@/server/trip-api";

export async function GET(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  try {
    const user = await photoUser(request);
    const query = new URL(request.url).searchParams;
    const size = query.get("limit") ?? "24";
    const limit = Number(size);
    if (!/^\d+$/.test(size) || limit < 1 || limit > 60) throw new PhotoProblem(400, "INVALID_REQUEST", "Enter a limit from 1 to 60.");
    const data = await listPhotos(user.uid, (await params).tripId, limit, query.get("cursor") ?? undefined);
    return Response.json({ data }, { headers: privateHeaders });
  } catch (error) {
    return photoError(error);
  }
}
