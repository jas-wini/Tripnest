import { photoError, photoUser } from "@/server/photo-api";
import { removePhoto } from "@/server/photos";
import { privateHeaders } from "@/server/trip-api";

export async function DELETE(request: Request, { params }: { params: Promise<{ tripId: string; photoId: string }> }) {
  try {
    const user = await photoUser(request, true);
    const { tripId, photoId } = await params;
    await removePhoto(user.uid, tripId, photoId);
    return new Response(null, { status: 204, headers: privateHeaders });
  } catch (error) {
    return photoError(error);
  }
}
