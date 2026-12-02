import "server-only";
import { MongoClient, MongoServerSelectionError } from "mongodb";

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
    const servers = error instanceof MongoServerSelectionError
      ? [...(error.reason?.servers.values() ?? [])].map(({ error: failure }) => ({
        name: failure?.name,
        code: typeof failure?.code === "number" ? failure.code : undefined,
        cause: failure?.cause instanceof Error ? failure.cause.name : undefined,
        networkCode: failure?.cause && typeof failure.cause === "object" && "code" in failure.cause &&
          typeof failure.cause.code === "string" && /^[A-Z][A-Z0-9_]+$/.test(failure.cause.code) ? failure.cause.code : undefined,
      }))
      : [];
    console.error("MongoDB connection failed", {
      name: error instanceof Error ? error.name : "UnknownError",
      servers,
    });
    throw error;
  });

  return connections.tripnestMongoConnection;
}

export async function getDatabase() {
  const client = await getMongoClient();
  return client.db(process.env.MONGODB_DATABASE || "tripnest");
}
