import "server-only";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { invitePath } from "@/lib/trip-invite";
import { getDatabase, getMongoClient } from "./database";
import { getActiveInvite } from "./trips";

type SendRecord = {
  _id: string;
  tripId: ObjectId;
  inviteId: ObjectId;
  requestedBy: string;
  requestId: string;
  recipientDigest: string;
  payloadDigest: string;
  status: "pending" | "accepted" | "failed";
  createdAt: Date;
  updatedAt: Date;
  retryUntil: Date;
  attemptLeaseUntil?: Date;
  lease?: string;
  providerMessageId?: string;
};

export class InviteEmailProblem extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number) {
    super(message);
  }
}

const hour = 60 * 60 * 1000;
let rateIndex: Promise<string> | undefined;

function inviteEmailConfig() {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.TRIPNEST_INVITE_FROM;
  const digestKey = process.env.TRIPNEST_INVITE_KEY;
  return key && from && digestKey ? { key, from, digestKey } : null;
}

export function inviteEmailEnabled() {
  return Boolean(inviteEmailConfig());
}

export async function sendInviteEmail(uid: string, id: string, email: string, requestId: string, version: string, origin: string) {
  const result = await getActiveInvite(uid, id);
  if (result.access === "missing") throw new InviteEmailProblem(404, "NOT_FOUND", "Trip not found.");
  if (result.access === "forbidden") throw new InviteEmailProblem(403, "FORBIDDEN", "Only the organizer can email an invite.");
  const invite = result.invite;
  const changed = () => new InviteEmailProblem(409, "INVITE_CHANGED", "The invite link changed. Refresh it before sending.");
  if (!invite?.token || invite.version !== version) throw changed();

  const config = inviteEmailConfig();
  if (!config) {
    throw new InviteEmailProblem(503, "INVITE_EMAIL_UNAVAILABLE", "Email invitations are unavailable. You can copy the invite link.");
  }

  const { key, from, digestKey } = config;
  const tripId = new ObjectId(id);
  const inviteId = new ObjectId(version);
  const db = await getDatabase();
  const client = await getMongoClient();
  const requests = db.collection<SendRecord>("inviteEmailRequests");
  rateIndex ??= requests.createIndex({ requestedBy: 1, createdAt: -1 }).catch(error => {
    rateIndex = undefined;
    throw error;
  });
  await rateIndex;

  const recordId = createHash("sha256").update(JSON.stringify([id.toLowerCase(), uid, requestId])).digest("hex");
  const recipientDigest = createHmac("sha256", digestKey).update("invite-email:" + email).digest("hex");
  const url = new URL(invitePath(invite.token), origin).href;
  const payload = JSON.stringify({
    from, to: [email], subject: "You’re invited to a trip on Tripnest",
    text: `You’ve been invited to join a trip on Tripnest. Open the link to view the trip and join.\n\n${url}`,
  });
  const payloadDigest = createHmac("sha256", digestKey).update("invite-payload:" + payload).digest("hex");
  const lease = randomUUID();

  const state = await client.withSession(session => session.withTransaction(async () => {
    const now = new Date();
    // The same organizer can send invitations for different trips.
    const organizer = await db.collection<{ _id: string }>("users").updateOne(
      { _id: uid }, { $inc: { inviteEmailRevision: 1 } }, { session },
    );
    if (!organizer.matchedCount) throw new Error("Organizer profile unavailable.");
    const active = await db.collection("invites").updateOne(
      { _id: inviteId, tripId, status: "active" }, { $inc: { writeRevision: 1 } }, { session },
    );
    if (!active.matchedCount) throw changed();

    const existing = await requests.findOne({ _id: recordId }, { session });
    if (existing) {
      if (existing.recipientDigest !== recipientDigest || !existing.inviteId.equals(inviteId) || existing.payloadDigest !== payloadDigest) {
        throw new InviteEmailProblem(409, "IDEMPOTENCY_CONFLICT", "This email request was used with different invite details.");
      }
      if (existing.status === "accepted") return "accepted";
      if (existing.retryUntil <= now) {
        throw new InviteEmailProblem(409, "INVITE_EMAIL_EXPIRED", "This email attempt expired. Start a new send if needed.");
      }
      if (existing.attemptLeaseUntil && existing.attemptLeaseUntil > now) return "pending";
    } else {
      const recent = { requestedBy: uid, createdAt: { $gt: new Date(now.getTime() - hour) } };
      const lastTen = await requests.find(recent, { session, projection: { createdAt: 1 } })
        .sort({ createdAt: -1 }).limit(10).toArray();
      if (lastTen.length === 10) {
        const retryAfter = Math.max(1, Math.ceil((lastTen[9].createdAt.getTime() + hour - now.getTime()) / 1000));
        throw new InviteEmailProblem(429, "RATE_LIMITED", "Too many invitations. Try again later.", retryAfter);
      }
    }
    const attempt = { status: "pending" as const, lease, attemptLeaseUntil: new Date(now.getTime() + 30_000), updatedAt: now };
    if (existing) await requests.updateOne({ _id: recordId }, { $set: attempt }, { session });
    else await requests.insertOne({
      _id: recordId, tripId, inviteId, requestedBy: uid, requestId, recipientDigest, payloadDigest,
      createdAt: now, retryUntil: new Date(now.getTime() + 23 * hour), ...attempt,
    }, { session });
    return "claimed";
  }, { writeConcern: { w: "majority" } }));

  if (state !== "claimed") return state;

  let providerMessageId: string;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `tripnest-invite/${recordId}` },
      body: payload,
    });
    const data = await response.json();
    if (!response.ok || typeof data?.id !== "string" || !data.id) throw new Error("Provider did not confirm acceptance.");
    providerMessageId = data.id;
  } catch {
    await requests.updateOne({ _id: recordId, lease }, {
      $set: { status: "failed", updatedAt: new Date() }, $unset: { lease: "" },
    });
    throw new InviteEmailProblem(503, "INVITE_EMAIL_FAILED", "Email acceptance could not be confirmed. Retry the same send.");
  }
  const saved = await requests.updateOne({ _id: recordId, lease }, {
    $set: { status: "accepted", providerMessageId, updatedAt: new Date() }, $unset: { lease: "", attemptLeaseUntil: "" },
  });
  return saved.matchedCount ? "accepted" : "pending";
}
