import "server-only";
import { MongoClient } from "mongodb";

const connections = globalThis as typeof globalThis & {
  tripnestMongoConnection?: Promise<MongoClient>;
};

export async function getMongoClient() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is required for database access.");
  }

  connections.tripnestMongoConnection ??= new MongoClient(uri).connect().catch((error: unknown) => {
    delete connections.tripnestMongoConnection;
    throw error;
  });

  return connections.tripnestMongoConnection;
}

export async function getDatabase() {
  const client = await getMongoClient();
  return client.db(process.env.MONGODB_DATABASE || "tripnest");
}
