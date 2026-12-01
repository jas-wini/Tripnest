import "server-only";
import { createHash } from "node:crypto";
import { ObjectId, type Document, type Db } from "mongodb";
import { taskIdPattern, type Task, type TaskFilters } from "@/lib/tasks";
import { isCalendarDate } from "@/lib/trip-calendar";
import { getDatabase, getMongoClient } from "./database";

type Row = Omit<Task, "id" | "itineraryItemId" | "completedAt"> & {
  _id: ObjectId;
  tripId: ObjectId;
  itineraryItemId?: ObjectId;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};
type Changes = { title?: string; assigneeId?: string | null; dueDate?: string | null; itineraryItemId?: string | null };
type Operation = { kind: "create"; changes: Changes; key: string } |
  { kind: "edit"; id: string; changes: Changes } |
  { kind: "complete"; id: string; note?: string };
type Receipt = { _id: string; tripId: ObjectId; request: Changes; result: Task };

export class TaskProblem extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const limits = { title: 120, assigneeId: 128, dueDate: 10, itineraryItemId: 24 };

function invalid(message: string): never {
  throw new TaskProblem(422, "VALIDATION_FAILED", message);
}

export function taskChanges(value: unknown, create: boolean): Changes {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Enter task details.");
  const entries = Object.entries(value) as [keyof Changes, unknown][];
  if (!entries.length || entries.some(([key]) => !Object.hasOwn(limits, key))) invalid("Enter supported task fields.");
  const changes: Changes = {};
  for (const [key, raw] of entries) {
    if (key !== "title" && raw === null && !create) {
      changes[key] = null;
      continue;
    }
    if (typeof raw !== "string" || !raw.trim() || raw.trim().length > limits[key]) invalid(`Enter a valid ${key}.`);
    const text = raw.trim();
    if (key === "dueDate" && !isCalendarDate(text)) invalid("Enter a valid due date.");
    if (key === "itineraryItemId" && !taskIdPattern.test(text)) invalid("Choose a valid itinerary item.");
    changes[key] = key === "itineraryItemId" ? text.toLowerCase() : text;
  }
  if (create && !changes.title) invalid("Enter a task title.");
  return changes;
}

export function taskCompletion(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Enter completion details.");
  const input = value as Record<string, unknown>;
  if (input.status !== "done" || Object.keys(input).some(key => key !== "status" && key !== "completionNote")) {
    invalid("Choose Done to complete a task.");
  }
  if (input.completionNote === undefined) return undefined;
  if (typeof input.completionNote !== "string" || input.completionNote.trim().length > 2000) {
    invalid("Enter a completion note of up to 2,000 characters.");
  }
  return input.completionNote.trim();
}

function serialize(row: Row): Task {
  const { title, status, assigneeId, assigneeName, dueDate, itineraryItemId, activity, completionNote, completedAt, completedBy, completedByName } = row;
  return {
    id: row._id.toHexString(), title, status,
    ...(assigneeId ? { assigneeId } : {}), ...(assigneeName ? { assigneeName } : {}),
    ...(dueDate ? { dueDate } : {}), ...(itineraryItemId ? { itineraryItemId: itineraryItemId.toHexString() } : {}),
    ...(activity ? { activity } : {}), ...(completionNote ? { completionNote } : {}),
    ...(completedAt ? { completedAt: completedAt.toISOString() } : {}),
    ...(completedBy ? { completedBy } : {}), ...(completedByName ? { completedByName } : {}),
  };
}

function details(tripId: ObjectId): Document[] {
  return [
    { $lookup: { from: "users", localField: "assigneeId", foreignField: "_id", as: "assignee", pipeline: [{ $project: { displayName: 1 } }] } },
    { $lookup: { from: "users", localField: "completedBy", foreignField: "_id", as: "completer", pipeline: [{ $project: { displayName: 1 } }] } },
    { $lookup: {
      from: "itineraryItems", localField: "itineraryItemId", foreignField: "_id", as: "linked",
      pipeline: [{ $match: { tripId } }, { $project: { _id: 0, title: 1, date: 1 } }],
    } },
    { $set: {
      assigneeName: { $first: "$assignee.displayName" },
      completedByName: { $first: "$completer.displayName" },
      activity: { $first: "$linked" },
    } },
  ];
}

const noDueDate = "9999-12-32";
const sort = { sortDate: 1, _id: 1 } as const;

export async function listTasks(tripId: string, uid: string, { mine, status, limit = 20, cursor }: TaskFilters = {}) {
  const id = new ObjectId(tripId);
  const scope = createHash("sha256").update(JSON.stringify([tripId, uid, !!mine, status ?? ""])).digest("hex");
  const pageFilter: Document = { ...(mine && { assigneeId: uid }), ...(status && { status }) };
  if (cursor !== undefined) {
    const [savedScope, date, taskId, ...extra] = cursor.split(".");
    if (extra.length || savedScope !== scope || !taskIdPattern.test(taskId ?? "") ||
      (date !== noDueDate && !isCalendarDate(date ?? ""))) {
      throw new TaskProblem(400, "INVALID_CURSOR", "The Tasks cursor is invalid.");
    }
    pageFilter.$or = [{ sortDate: { $gt: date } }, { sortDate: date, _id: { $gt: new ObjectId(taskId) } }];
  }
  const db = await getDatabase();
  const [result] = await db.collection<Row>("tasks").aggregate<{
    page: (Row & { sortDate: string })[];
    progress: { total: number; done: number; mine: number }[];
  }>([
    { $match: { tripId: id } },
    { $facet: {
      progress: [{ $group: {
        _id: null, total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ["$status", "done"] }, 1, 0] } },
        mine: { $sum: { $cond: [{ $eq: ["$assigneeId", { $literal: uid }] }, 1, 0] } },
      } }],
      page: [
        { $set: { sortDate: { $ifNull: ["$dueDate", noDueDate] } } },
        { $match: pageFilter }, { $sort: sort }, { $limit: limit + 1 },
        ...details(id),
      ],
    } },
  ]).toArray();
  const page = result.page.slice(0, limit);
  const last = page.at(-1);
  const progress = result.progress[0] ?? { total: 0, done: 0, mine: 0 };
  return {
    items: page.map(serialize),
    progress: { total: progress.total, done: progress.done },
    mineCount: progress.mine,
    nextCursor: result.page.length > limit && last ? [scope, last.sortDate, last._id.toHexString()].join(".") : null,
  };
}

export async function upcomingTasks(tripId: string, uid: string) {
  const db = await getDatabase();
  const id = new ObjectId(tripId);
  const rows = await db.collection<Row>("tasks").aggregate<Row>([
    { $match: { tripId: id, assigneeId: uid, status: "todo" } },
    { $set: { sortDate: { $ifNull: ["$dueDate", noDueDate] } } },
    { $sort: sort }, { $limit: 3 }, ...details(id),
  ]).toArray();
  return rows.map(serialize);
}

let taskIndex: Promise<string[]> | undefined;
let receiptIndex: Promise<string> | undefined;

async function ensureIndexes(db: Db, create: boolean) {
  taskIndex ??= db.collection("tasks").createIndexes([
    { key: { tripId: 1, status: 1, dueDate: 1, _id: 1 } },
    { key: { tripId: 1, assigneeId: 1, status: 1, dueDate: 1, _id: 1 } },
    { key: { tripId: 1, itineraryItemId: 1 } },
  ]).catch(error => { taskIndex = undefined; throw error; });
  await taskIndex;
  if (create) {
    receiptIndex ??= db.collection("taskCreations").createIndex({ tripId: 1 })
      .catch(error => { receiptIndex = undefined; throw error; });
    await receiptIndex;
  }
}

export async function writeTask(uid: string, tripId: string, operation: Operation) {
  if (!taskIdPattern.test(tripId) || ("id" in operation && !taskIdPattern.test(operation.id))) {
    throw new TaskProblem(404, "NOT_FOUND", "Task not found.");
  }
  const db = await getDatabase();
  const client = await getMongoClient();
  const trip = new ObjectId(tripId);
  const tasks = db.collection<Row>("tasks");
  const members = db.collection("memberships");
  const receipts = db.collection<Receipt>("taskCreations");
  await ensureIndexes(db, operation.kind === "create");

  return client.withSession(session => session.withTransaction(async () => {
    const membership = { tripId: trip, userId: uid, status: "active" };
    // Completion notes on already completed tasks also respect concurrent departures.
    const member = operation.kind === "complete"
      ? await members.findOneAndUpdate(membership, { $inc: { writeRevision: 1 } }, { session })
      : await members.findOne(membership, { session });
    if (!member) throw new TaskProblem(404, "NOT_FOUND", "Trip not found.");
    if (operation.kind !== "complete" && member.role !== "organizer") {
      throw new TaskProblem(403, "FORBIDDEN", "Only the organizer can create or edit tasks.");
    }

    if (operation.kind === "complete") {
      const selector = { tripId: trip, _id: new ObjectId(operation.id) };
      const task = await tasks.findOne(selector, { session });
      if (!task) throw new TaskProblem(404, "NOT_FOUND", "Task not found.");
      if (member.role !== "organizer" && task.assigneeId !== uid) {
        throw new TaskProblem(403, "FORBIDDEN", "Only the assignee or organizer can complete this task.");
      }
      if (task.status === "done" && (operation.note === undefined || operation.note === (task.completionNote ?? ""))) {
        return serialize(task);
      }
      const now = new Date();
      const updated = await tasks.findOneAndUpdate(selector, {
        $set: {
          status: "done" as const, updatedAt: now,
          ...(task.status !== "done" ? { completedAt: now, completedBy: uid } : {}),
          ...(operation.note ? { completionNote: operation.note } : {}),
        },
        ...(operation.note === "" ? { $unset: { completionNote: "" as const } } : {}),
      }, { session, returnDocument: "after" });
      if (!updated) throw new TaskProblem(404, "NOT_FOUND", "Task not found.");
      return serialize(updated);
    }

    // Itinerary deletion takes the same lock before clearing linked tasks.
    const locked = await db.collection("trips").updateOne({ _id: trip }, { $inc: { planningRevision: 1 } }, { session });
    if (!locked.matchedCount) throw new TaskProblem(404, "NOT_FOUND", "Trip not found.");
    const receiptId = operation.kind === "create" ? JSON.stringify([trip.toHexString(), uid, operation.key]) : null;
    if (receiptId) {
      const receipt = await receipts.findOne({ _id: receiptId }, { session });
      if (receipt) {
        if ((Object.keys(limits) as (keyof Changes)[]).some(field => receipt.request[field] !== operation.changes[field])) {
          throw new TaskProblem(409, "IDEMPOTENCY_CONFLICT", "That submission key was already used for different task details.");
        }
        return receipt.result;
      }
    }

    const { itineraryItemId, assigneeId } = operation.changes;
    if (assigneeId) {
      const assignee = await members.updateOne(
        { tripId: trip, userId: assigneeId, status: "active" },
        { $inc: { writeRevision: 1 } }, { session },
      );
      if (!assignee.matchedCount) invalid("Choose an active trip member.");
    }
    if (itineraryItemId && !(await db.collection("itineraryItems").findOne({ _id: new ObjectId(itineraryItemId), tripId: trip }, { session }))) {
      invalid("Choose an activity from this trip.");
    }

    const now = new Date();
    const set = Object.fromEntries(Object.entries(operation.changes).filter(([, value]) => value !== null).map(([key, value]) =>
      [key, key === "itineraryItemId" && typeof value === "string" ? new ObjectId(value) : value]));
    if (operation.kind === "create") {
      if (!receiptId || !operation.changes.title) invalid("Enter a task title.");
      const row: Row = { _id: new ObjectId(), tripId: trip, ...set, title: operation.changes.title, status: "todo", createdAt: now, updatedAt: now };
      await tasks.insertOne(row, { session });
      const result = serialize(row);
      await receipts.insertOne({ _id: receiptId, tripId: trip, request: operation.changes, result }, { session });
      return result;
    }

    const unset = Object.fromEntries(Object.entries(operation.changes).filter(([, value]) => value === null).map(([key]) => [key, "" as const]));
    const updated = await tasks.findOneAndUpdate({ tripId: trip, _id: new ObjectId(operation.id) }, {
      $set: { ...set, updatedAt: now }, ...(Object.keys(unset).length ? { $unset: unset } : {}),
    }, { session, returnDocument: "after" });
    if (!updated) throw new TaskProblem(404, "NOT_FOUND", "Task not found.");
    return serialize(updated);
  }, { writeConcern: { w: "majority" } }));
}
