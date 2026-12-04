import { photoError, photoUser } from "@/server/photo-api";
import { finalizePhoto } from "@/server/photos";
import { privateHeaders } from "@/server/trip-api";

export async function POST(request: Request, { params }: { params: Promise<{ tripId: string; photoId: string }> }) {
  try {
    const user = await photoUser(request, true);
    const { tripId, photoId } = await params;
    const photo = await finalizePhoto(user.uid, tripId, photoId);
    return Response.json({ data: photo ?? { status: "processing" } }, {
      status: photo ? 200 : 202, headers: photo ? privateHeaders : { ...privateHeaders, "Retry-After": "2" },
    });
  } catch (error) {
    return photoError(error);
  }
}
