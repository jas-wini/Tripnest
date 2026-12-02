import "server-only";
import { createHash } from "node:crypto";
import { Long, ObjectId, type ClientSession, type Db, type Document } from "mongodb";
import { expenseCategories, type ExpenseCategory, type Expense, type ExpenseLedgerKind } from "@/lib/expenses";
import { maxMinorAmount } from "@/lib/money";
import { isCalendarDate } from "@/lib/trip-calendar";
import { getDatabase, getMongoClient } from "./database";

type LedgerTrip = {
  archivedAt?: Date;
  _id: ObjectId; name: string; destination: string; startDate: string; endDate: string; currency: string;
};
type Membership = { status: "active" | "left" | "archived"; role: "organizer" | "traveler" };
type Row = Omit<Expense, "id" | "amountMinor" | "itineraryItemId" | "createdBy" | "payerId" | "payerDisplayName"> & {
  _id: ObjectId; tripId: ObjectId; ownerId?: string; createdBy?: string; payerId?: string; payerDisplayName?: string; amountMinor: Long;
  itineraryItemId?: ObjectId; createdAt: Date; updatedAt: Date;
};
type Changes = Partial<Omit<Expense, "id" | "activity" | "itineraryItemId" | "createdBy" | "payerId" | "payerDisplayName">> & { itineraryItemId?: string | null; payerId?: string };
type Receipt = { _id: string; tripId: ObjectId; ownerId: string; request: Changes; result: Expense };
type Operation = { kind: "create"; changes: Changes; key: string } |
  { kind: "edit"; id: string; changes: Changes } | { kind: "delete"; id: string };

const idPattern = /^[0-9a-f]{24}$/i;
const fields = { description: 160, amountMinor: 19, category: 20, paymentDate: 10, itineraryItemId: 24, payerId: 128 };

export class ExpenseProblem extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

function invalid(message: string): never {
  throw new ExpenseProblem(422, "VALIDATION_FAILED", message);
}

function missing(): never {
  throw new ExpenseProblem(404, "NOT_FOUND", "Expense ledger or entry not found.");
}

export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return typeof value === "string" && Object.hasOwn(expenseCategories, value);
}

export function parseExpense(value: unknown, create: boolean, kind: ExpenseLedgerKind = "personal"): Changes {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Enter expense details.");
  const entries = Object.entries(value) as [keyof Changes, unknown][];
  if (!entries.length || entries.some(([key]) => !Object.hasOwn(fields, key) || (key === "payerId" && kind !== "group"))) invalid("Enter supported expense fields.");
  const changes: Changes = {};
  for (const [key, raw] of entries) {
    if (key === "itineraryItemId" && raw === null && !create) {
      changes.itineraryItemId = null;
      continue;
    }
    if (typeof raw !== "string" || !raw.trim() || (key === "payerId" ? raw.length : raw.trim().length) > fields[key]) invalid(`Enter a valid ${key}.`);
    const text = key === "payerId" ? raw : raw.trim();
    if (key === "category") {
      if (!isExpenseCategory(text)) invalid("Choose an expense category.");
      changes.category = text;
    } else if (key === "amountMinor") {
      if (!/^\d+$/.test(text) || BigInt(text) <= BigInt(0) || BigInt(text) > maxMinorAmount) invalid("Enter a positive amount.");
      changes.amountMinor = BigInt(text).toString();
    } else if (key === "itineraryItemId") {
      if (!idPattern.test(text)) invalid("Choose a valid itinerary activity.");
      changes.itineraryItemId = text.toLowerCase();
    } else {
      if (key === "paymentDate" && !isCalendarDate(text)) invalid("Enter a valid payment date.");
      changes[key] = text;
    }
  }
  if (create && (!changes.description || !changes.amountMinor || !changes.category || !changes.paymentDate)) {
    invalid("Enter a description, amount, category, and payment date.");
  }
  if (create && kind === "group" && !changes.payerId) invalid("Choose who paid.");
  return changes;
}

async function ledgerAccess(db: Db, uid: string, tripId: ObjectId, kind: ExpenseLedgerKind, session?: ClientSession) {
  const member = await db.collection<Membership>("memberships").findOne(
    { tripId, userId: uid, status: kind === "group" ? "active" : { $in: ["active", "left", "archived"] } }, { session },
  );
  if (!member) missing();
  const trip = await db.collection<LedgerTrip>("trips").findOne({ _id: tripId, deletedAt: { $exists: false } }, { session });
  if (!trip || (kind === "group" && trip.archivedAt)) missing();
  const active = member.status === "active" && !trip.archivedAt;
  return {
    id: trip._id.toHexString(), name: trip.name, startDate: trip.startDate, endDate: trip.endDate, currency: trip.currency,
    active,
    archived: member.status !== "left" && Boolean(trip.archivedAt),
    ...(active ? { destination: trip.destination, role: member.role } : {}),
  };
}

function serialize(row: Row, active: boolean): Expense {
  return {
    id: row._id.toHexString(), description: row.description, amountMinor: row.amountMinor.toString(),
    category: row.category, paymentDate: row.paymentDate,
    ...(active && row.itineraryItemId ? { itineraryItemId: row.itineraryItemId.toHexString() } : {}),
    ...(row.createdBy && row.payerId ? { createdBy: row.createdBy, payerId: row.payerId, payerDisplayName: row.payerDisplayName || "Tripnest traveler" } : {}),
    ...(active && row.activity ? { activity: row.activity } : {}),
  };
}

function activityDetails(tripId: ObjectId): Document[] {
  return [
    { $lookup: {
      from: "itineraryItems", localField: "itineraryItemId", foreignField: "_id", as: "linked",
      pipeline: [{ $match: { tripId } }, { $project: { _id: 0, title: 1, date: 1 } }],
    } },
    { $set: { activity: { $first: "$linked" } } },
  ];
}

const expenseCollections = {
  personal: { rows: "personalExpenses", receipts: "personalExpenseCreations" },
  group: { rows: "groupExpenses", receipts: "groupExpenseCreations" },
} as const;

function payerDetails(): Document[] {
  return [
    { $lookup: { from: "users", localField: "payerId", foreignField: "_id", as: "payer" } },
    { $set: { payerDisplayName: { $first: "$payer.displayName" } } },
  ];
}

function ledgerFilter(tripId: ObjectId, uid: string, kind: ExpenseLedgerKind) {
  return kind === "personal" ? { tripId, ownerId: uid } : { tripId };
}

export async function readExpenseReport(uid: string, tripId: string, kind: ExpenseLedgerKind) {
  if (!idPattern.test(tripId)) missing();
  const id = new ObjectId(tripId);
  const client = await getMongoClient();
  const db = await getDatabase();
  return client.withSession({ snapshot: true }, async session => {
    const trip = await ledgerAccess(db, uid, id, kind, session);
    const rows = await db.collection<Row>(expenseCollections[kind].rows).aggregate<Row>([
      { $match: ledgerFilter(id, uid, kind) },
      { $sort: { paymentDate: 1, _id: 1 } },
      ...(kind === "group" ? payerDetails() : []),
      { $project: { description: 1, amountMinor: 1, category: 1, paymentDate: 1, payerDisplayName: 1 } },
    ], { session, promoteLongs: false }).toArray();
    return {
      trip,
      rows: rows.map(({ description, amountMinor, category, paymentDate, payerDisplayName }) => ({
        description, amountMinor: amountMinor.toString(), category, paymentDate,
        ...(kind === "group" ? { payerDisplayName: payerDisplayName || "Tripnest traveler" } : {}),
      })),
    };
  });
}

export async function listExpenses(uid: string, tripId: string, {
  category, cursor, expenseId, kind = "personal", limit = 20,
}: { category?: ExpenseCategory; cursor?: string; expenseId?: string; kind?: ExpenseLedgerKind; limit?: number } = {}) {
  if (!idPattern.test(tripId) || (expenseId !== undefined && !idPattern.test(expenseId))) missing();
  const id = new ObjectId(tripId);
  const db = await getDatabase();
  const trip = await ledgerAccess(db, uid, id, kind);
  const cursorParts = [trip.id, uid, category ?? ""];
  if (kind === "group") cursorParts.push(kind);
  const scope = createHash("sha256").update(JSON.stringify(cursorParts)).digest("hex");
  const pageFilter: Document = expenseId ? { _id: new ObjectId(expenseId) } : category ? { category } : {};
  if (cursor !== undefined) {
    const [savedScope, date, expenseId, ...extra] = cursor.split(".");
    if (extra.length || savedScope !== scope || !isCalendarDate(date ?? "") || !idPattern.test(expenseId ?? "")) {
      throw new ExpenseProblem(400, "INVALID_CURSOR", "The expense cursor is invalid.");
    }
    pageFilter.$or = [{ paymentDate: { $lt: date } }, { paymentDate: date, _id: { $lt: new ObjectId(expenseId) } }];
  }

  const [result] = await db.collection<Row>(expenseCollections[kind].rows).aggregate<{
    page: Row[];
    categories: { category: ExpenseCategory; totalMinor: string; count: number }[];
  }>([
    { $match: ledgerFilter(id, uid, kind) },
    { $sort: { paymentDate: -1, _id: -1 } },
    { $facet: {
      categories: [
        { $group: { _id: "$category", total: { $sum: { $toDecimal: "$amountMinor" } }, count: { $sum: 1 } } },
        { $project: { _id: 0, category: "$_id", totalMinor: { $toString: "$total" }, count: 1 } },
        { $sort: { category: 1 } },
      ],
      page: [{ $match: pageFilter }, { $limit: limit + 1 }, ...(trip.active ? activityDetails(id) : []), ...(kind === "group" ? payerDetails() : [])],
    } },
  ], { promoteLongs: false }).toArray();
  const page = result.page.slice(0, limit);
  const last = page.at(-1);
  const categories = result.categories.map(entry => ({ ...entry, count: Number(entry.count) }));
  return {
    trip,
    items: page.map(row => serialize(row, trip.active)),
    nextCursor: result.page.length > limit && last ? [scope, last.paymentDate, last._id.toHexString()].join(".") : null,
    count: categories.reduce((sum, entry) => sum + entry.count, 0),
    summary: {
      currency: trip.currency,
      totalMinor: categories.reduce((sum, item) => sum + BigInt(item.totalMinor), BigInt(0)).toString(),
      byCategory: categories,
    },
  };
}

export async function getExpense(uid: string, tripId: string, expenseId: string, kind: ExpenseLedgerKind = "personal") {
  if (!idPattern.test(tripId) || !idPattern.test(expenseId)) missing();
  const db = await getDatabase();
  const trip = new ObjectId(tripId);
  const access = await ledgerAccess(db, uid, trip, kind);
  const [row] = await db.collection<Row>(expenseCollections[kind].rows).aggregate<Row>([
    { $match: { _id: new ObjectId(expenseId), ...ledgerFilter(trip, uid, kind) } },
    ...(access.active ? activityDetails(trip) : []),
    ...(kind === "group" ? payerDetails() : []),
  ], { promoteLongs: false }).toArray();
  if (!row) missing();
  return serialize(row, access.active);
}

const indexes: Partial<Record<ExpenseLedgerKind, Promise<unknown>>> = {};

export async function writeExpense(uid: string, tripId: string, operation: Operation, kind: ExpenseLedgerKind = "personal") {
  if (!idPattern.test(tripId) || ("id" in operation && !idPattern.test(operation.id))) missing();
  const trip = new ObjectId(tripId);
  const db = await getDatabase();
  const client = await getMongoClient();
  const expenses = db.collection<Row>(expenseCollections[kind].rows);
  const receipts = db.collection<Receipt>(expenseCollections[kind].receipts);
  indexes[kind] ??= Promise.all([
    expenses.createIndexes([
      { key: kind === "personal" ? { ownerId: 1, tripId: 1, paymentDate: -1, _id: -1 } : { tripId: 1, paymentDate: -1, _id: -1 } },
      { key: { tripId: 1, itineraryItemId: 1 } },
    ]),
    receipts.createIndex({ tripId: 1, ownerId: 1 }),
  ]).catch(error => { delete indexes[kind]; throw error; });
  await indexes[kind];

  return client.withSession(session => session.withTransaction(async () => {
    const access = await ledgerAccess(db, uid, trip, kind, session);
    if (!access.active) throw new ExpenseProblem(403, "FORBIDDEN", "This personal expense ledger is read-only.");

    // Lock the trip first when coordinating itinerary or multiple membership writes.
    if (kind === "group" || (operation.kind !== "delete" && operation.changes.itineraryItemId)) {
      const locked = await db.collection("trips").updateOne({ _id: trip }, { $inc: { planningRevision: 1 } }, { session });
      if (!locked.matchedCount) missing();
    }
    const membership = await db.collection("memberships").updateOne(
      { tripId: trip, userId: uid, status: "active" }, { $inc: { writeRevision: 1 } }, { session },
    );
    if (!membership.matchedCount) missing();

    const scope = { tripId: trip, ownerId: uid };
    const writeScope = kind === "personal" ? scope : { tripId: trip };
    if (kind === "group" && "id" in operation) {
      const row = await expenses.findOne({ ...writeScope, _id: new ObjectId(operation.id) }, { session });
      if (!row) missing();
      if (access.role !== "organizer" && row.createdBy !== uid) {
        throw new ExpenseProblem(403, "FORBIDDEN", "Only the organizer or the member who added this expense can change it.");
      }
    }
    if (operation.kind === "delete") {
      const deleted = await expenses.deleteOne({ ...writeScope, _id: new ObjectId(operation.id) }, { session });
      if (!deleted.deletedCount) missing();
      return null;
    }

    const receiptId = operation.kind === "create" ? JSON.stringify([access.id, uid, operation.key]) : null;
    if (receiptId) {
      const existing = await receipts.findOne({ _id: receiptId }, { session });
      if (existing) {
        if ((Object.keys(fields) as (keyof Changes)[]).some(field => existing.request[field] !== operation.changes[field])) {
          throw new ExpenseProblem(409, "IDEMPOTENCY_CONFLICT", "That submission key was already used for different expense details.");
        }
        return existing.result;
      }
    }

    const { description, amountMinor, category, paymentDate, itineraryItemId, payerId } = operation.changes;
    if (kind === "group" && payerId && payerId !== uid) {
      const payer = await db.collection("memberships").updateOne(
        { tripId: trip, userId: payerId, status: "active" }, { $inc: { writeRevision: 1 } }, { session },
      );
      if (!payer.matchedCount) invalid("Choose a current member of this trip as payer.");
    }
    const activityId = itineraryItemId ? new ObjectId(itineraryItemId) : undefined;
    if (activityId && !(await db.collection("itineraryItems").findOne({ _id: activityId, tripId: trip }, { session }))) {
      invalid("Choose an activity from this trip.");
    }
    async function mutationResult(row: Row) {
      if (row.payerId) {
        const payer = await db.collection<{ _id: string; displayName: string }>("users").findOne(
          { _id: row.payerId }, { session, projection: { displayName: 1 } },
        );
        row.payerDisplayName = payer?.displayName;
      }
      return serialize(row, true);
    }

    const now = new Date();
    if (operation.kind === "create") {
      if (!receiptId || !description || !amountMinor || !category || !paymentDate) invalid("Enter all required expense details.");
      if (kind === "group" && !payerId) invalid("Choose who paid.");
      const row: Row = {
        _id: new ObjectId(), ...writeScope,
        ...(kind === "group" ? { createdBy: uid, payerId } : {}), description, amountMinor: Long.fromString(amountMinor), category, paymentDate,
        ...(activityId ? { itineraryItemId: activityId } : {}), createdAt: now, updatedAt: now,
      };
      await expenses.insertOne(row, { session });
      const result = await mutationResult(row);
      await receipts.insertOne({ _id: receiptId, ...scope, request: operation.changes, result }, { session });
      return result;
    }

    const row = await expenses.findOneAndUpdate({ ...writeScope, _id: new ObjectId(operation.id) }, {
      $set: {
        ...(description !== undefined ? { description } : {}), ...(amountMinor !== undefined ? { amountMinor: Long.fromString(amountMinor) } : {}),
        ...(category !== undefined ? { category } : {}), ...(paymentDate !== undefined ? { paymentDate } : {}),
        ...(activityId ? { itineraryItemId: activityId } : {}),
        ...(kind === "group" && payerId ? { payerId } : {}), updatedAt: now,
      },
      ...(itineraryItemId === null ? { $unset: { itineraryItemId: "" as const } } : {}),
    }, { session, returnDocument: "after", promoteLongs: false });
    if (!row) missing();
    return mutationResult(row);
  }, { writeConcern: { w: "majority" } }));
}
