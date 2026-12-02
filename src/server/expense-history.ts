import "server-only";
import { createHash } from "node:crypto";
import { ObjectId, type Document } from "mongodb";
import { isCalendarDate } from "@/lib/trip-calendar";
import { getDatabase } from "./database";
import { ExpenseProblem } from "./expenses";

type HistoryRow = {
  tripId: ObjectId;
  name: string;
  startDate: string;
  endDate: string;
  currency: string;
  role: "organizer" | "traveler";
  status: "active" | "left" | "archived";
  paymentCount: number;
  totalMinor: string;
};

export async function listExpenseHistory(uid: string, limit: number, cursor?: string) {
  const scope = createHash("sha256").update(uid).digest("hex");
  const position: Document = {};
  if (cursor !== undefined) {
    const match = /^([a-f0-9]{64})\.(\d{4}-\d{2}-\d{2})\.([a-f0-9]{24})$/.exec(cursor);
    if (!match || match[1] !== scope || !isCalendarDate(match[2])) {
      throw new ExpenseProblem(400, "INVALID_CURSOR", "The expense history cursor is invalid.");
    }
    const [, , endDate, id] = match;
    position.$or = [{ endDate: { $lt: endDate } }, { endDate, tripId: { $lt: new ObjectId(id) } }];
  }

  const db = await getDatabase();
  const [result] = await db.collection("memberships").aggregate<{
    page: HistoryRow[];
    totals: { currency: string; totalMinor: string }[];
    counts: { tripCount: number; recordedTripCount: number }[];
  }>([
    { $match: { userId: uid, status: { $in: ["active", "left", "archived"] } } },
    { $lookup: {
      from: "trips", localField: "tripId", foreignField: "_id", as: "trip",
      pipeline: [{ $match: { deletedAt: { $exists: false } } }, { $project: { name: 1, startDate: 1, endDate: 1, currency: 1 } }],
    } },
    { $unwind: "$trip" },
    { $lookup: {
      from: "personalExpenses", localField: "tripId", foreignField: "tripId", as: "expense",
      pipeline: [
        { $match: { ownerId: uid } },
        { $group: { _id: null, count: { $sum: 1 }, total: { $sum: { $toDecimal: "$amountMinor" } } } },
      ],
    } },
    { $set: {
      paymentCount: { $ifNull: [{ $first: "$expense.count" }, 0] },
      total: { $ifNull: [{ $first: "$expense.total" }, 0] },
      name: "$trip.name", startDate: "$trip.startDate", endDate: "$trip.endDate", currency: "$trip.currency",
    } },
    { $match: { $or: [{ status: "active" }, { paymentCount: { $gt: 0 } }] } },
    { $facet: {
      page: [
        { $match: position }, { $sort: { endDate: -1, tripId: -1 } }, { $limit: limit + 1 },
        { $project: {
          _id: 0, tripId: 1, name: 1, startDate: 1, endDate: 1, currency: 1, role: 1, status: 1, paymentCount: 1,
          totalMinor: { $toString: "$total" },
        } },
      ],
      counts: [{ $group: {
        _id: null, tripCount: { $sum: 1 },
        recordedTripCount: { $sum: { $cond: [{ $gt: ["$paymentCount", 0] }, 1, 0] } },
      } }],
      totals: [
        { $match: { paymentCount: { $gt: 0 } } },
        { $group: { _id: "$currency", total: { $sum: "$total" } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, currency: "$_id", totalMinor: { $toString: "$total" } } },
      ],
    } },
  ]).toArray();
  const items = result.page.slice(0, limit).map(({ tripId, ...row }) => ({ id: tripId.toHexString(), ...row }));
  const last = items.at(-1);
  const { tripCount, recordedTripCount } = result.counts[0] ?? { tripCount: 0, recordedTripCount: 0 };
  return {
    items, tripCount, recordedTripCount, totals: result.totals,
    nextCursor: last && result.page.length > limit ? `${scope}.${last.endDate}.${last.id}` : null,
  };
}
