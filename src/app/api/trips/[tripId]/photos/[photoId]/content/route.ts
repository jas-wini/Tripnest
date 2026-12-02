import { photoError, photoUser } from "@/server/photo-api";
import { getPhotoContent } from "@/server/photos";
import { privateHeaders } from "@/server/trip-api";

export async function GET(_request: Request, { params }: { params: Promise<{ tripId: string; photoId: string }> }) {
  try {
    const user = await photoUser();
    const { tripId, photoId } = await params;
    const photo = await getPhotoContent(user.uid, tripId, photoId);
    return new Response(photo.stream, { headers: {
      ...privateHeaders, "Content-Type": photo.type, "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    } });
  } catch (error) {
    return photoError(error);
  }
}
