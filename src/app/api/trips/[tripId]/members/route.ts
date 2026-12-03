import { NextResponse } from "next/server";
import { getTripApiUser } from "@/server/auth";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { getTripForMember, tripMembers } from "@/server/trips";

export async function GET(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to view trip members.");
    const { tripId } = await params;
    const query = new URL(request.url).searchParams;
    const rawLimit = query.get("limit") ?? "50";
    const limit = Number(rawLimit);
    const cursor = query.get("cursor");
    if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 100) {
      return tripProblem(400, "INVALID_REQUEST", "Enter a limit from 1 to 100.");
    }
    let after: string | undefined;
    if (cursor !== null) {
      const [scope, key] = cursor.split(".");
      if (scope !== tripId || !key || !/^[A-Za-z0-9_-]{1,684}$/.test(key) || cursor !== `${scope}.${key}`) {
        return tripProblem(400, "INVALID_CURSOR", "The member cursor is invalid.");
      }
      const bytes = Buffer.from(key, "base64url");
      after = bytes.toString();
      if (bytes.toString("base64url") !== key || !after || after.length > 128) {
        return tripProblem(400, "INVALID_CURSOR", "The member cursor is invalid.");
      }
    }

    const members = await tripMembers(user.uid, tripId, { limit, after });
    if (!members.length && !(after && await getTripForMember(user.uid, tripId))) {
      return tripProblem(404, "NOT_FOUND", "Trip not found.");
    }
    const items = members.slice(0, limit);
    const last = items.at(-1);
    const nextCursor = last && members.length > limit
      ? `${tripId}.${Buffer.from(last.userId).toString("base64url")}`
      : null;
    return NextResponse.json({ data: { items, nextCursor }, headers: privateHeaders });
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "Trip members are temporarily unavailable.");
  }
}
