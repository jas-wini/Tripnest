import { tripSubmissionKeyPattern } from "@/lib/trip-input";
import { NextResponse } from "next/server";
import { createIdea, listIdeas, validateIdea } from "@/server/ideas";
import { ideaError, requireIdeaMember } from "@/server/ideas-api";
import { privateHeaders, tripProblem } from "@/server/trip-api";

type Context = { params: Promise<{ tripId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { user, trip } = await requireIdeaMember(request, (await params).tripId);
    const query = new URL(request.url).searchParams;
    const rawLimit = query.get("limit") ?? "20";
    const limit = Number(rawLimit);
    if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 100) {
      return tripProblem(400, "INVALID_REQUEST", "Enter a limit from 1 to 100.");
    }
    return NextResponse.json({ data: await listIdeas(trip.id, user.uid, limit, query.get("cursor") ?? undefined) }, { headers: privateHeaders });
  } catch (error) {
    return ideaError(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { user, trip } = await requireIdeaMember(request, (await params).tripId, true);
    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return tripProblem(400, "INVALID_REQUEST", "A JSON request is required.");
    }
    const submissionKey = request.headers.get("Idempotency-Key")?.toLowerCase();
    if (!submissionKey || !tripSubmissionKeyPattern.test(submissionKey)) {
      return tripProblem(400, "INVALID_REQUEST", "A valid Idempotency-Key is required.");
    }
    const input = validateIdea(await request.json().catch(() => null));
    if (!input) return tripProblem(422, "VALIDATION_FAILED", "Check the title, estimated cost, and booking URL.");
    return NextResponse.json({ data: await createIdea(user.uid, trip.id, input, submissionKey) }, { status: 201, headers: privateHeaders });
  } catch (error) {
    return ideaError(error);
  }
}
