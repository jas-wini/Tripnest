import { photoError, photoUser } from "@/server/photo-api";
import { getPhotoContent } from "@/server/photos";
import { privateHeaders } from "@/server/trip-api";

export async function GET(request: Request, { params }: { params: Promise<{ tripId: string; photoId: string }> }) {
  try {
    const user = await photoUser(request);
    const { tripId, photoId } = await params;
    const thumbnail = new URL(request.url).searchParams.get("size") === "thumbnail";
    const photo = await getPhotoContent(user.uid, tripId, photoId, thumbnail);
    return new Response(photo.body, { headers: {
      ...privateHeaders, "Content-Type": photo.type, "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    } });
  } catch (error) {
    return photoError(error);
  }
}
