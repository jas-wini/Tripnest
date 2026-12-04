import { maxPhotoBytes, photoTypes, type PhotoType } from "@/lib/photos";
import { photoError, photoUser } from "@/server/photo-api";
import { initializePhoto, PhotoProblem } from "@/server/photos";
import { privateHeaders } from "@/server/trip-api";

export async function POST(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  try {
    const user = await photoUser(request, true);
    const body = await request.json().catch(() => null);
    const contentType = body?.contentType as PhotoType;
    const sizeBytes = body?.sizeBytes;
    const caption = body?.caption;
    if (!photoTypes.includes(contentType)) throw new PhotoProblem(415, "UNSUPPORTED_IMAGE", "Choose a JPEG, PNG or WebP photo.");
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) throw new PhotoProblem(422, "INVALID_PHOTO_SIZE", "Choose a nonempty photo.");
    if (sizeBytes > maxPhotoBytes) throw new PhotoProblem(413, "PHOTO_TOO_LARGE", "Choose a photo no larger than 15 MB.");
    if (caption !== undefined && (typeof caption !== "string" || caption.trim().length > 240)) {
      throw new PhotoProblem(422, "VALIDATION_FAILED", "Enter a caption of up to 240 characters.");
    }
    const data = await initializePhoto(user.uid, (await params).tripId, contentType, sizeBytes, caption?.trim() || undefined);
    return Response.json({ data }, { status: 201, headers: privateHeaders });
  } catch (error) {
    return photoError(error);
  }
}
