import "server-only";
import { MongoClient } from "mongodb";

const connections = globalThis as typeof globalThis & {
  tripnestMongoConnection?: Promise<MongoClient>;
};

export async function getDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is required for database access.");
  }

  connections.tripnestMongoConnection ??= new MongoClient(uri).connect().catch((error: unknown) => {
    delete connections.tripnestMongoConnection;
    throw error;
  });

  const client = await connections.tripnestMongoConnection;
  return client.db(process.env.MONGODB_DATABASE || "tripnest");
}
