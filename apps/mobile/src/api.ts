import type { User } from "firebase/auth";

export type Trip = {
  id: string; name: string; destination: string; startDate: string; endDate: string; currency: string;
  role: "organizer" | "traveler"; cover?: "travel" | "goa" | "jaipur" | "kochi" | "upload";
};
export type TripPage = { items: Trip[]; nextCursor: string | null };
export type TripOverview = Trip & {
  nextActivity: { title: string; date: string; time?: string } | null;
  upcomingTasks: { id: string; title: string }[];
};

export function apiOrigin() {
  const origin = process.env.EXPO_PUBLIC_API_ORIGIN;
  if (__DEV__ && origin === "http://10.0.2.2:3000") return origin;
  if (!origin || !/^https:\/\/[^/?#]+\/?$/.test(origin)) throw new Error("Configure the HTTPS Tripnest API origin.");
  return origin.replace(/\/$/, "");
}

export class TripApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) {
    super(message);
  }
}

export async function tripApiResponse(user: User | null, path: string, init?: RequestInit) {
  const endpoint = apiOrigin() + path;
  const headers = new Headers(init?.headers);
  if (user) headers.set("Authorization", `Bearer ${await user.getIdToken()}`);
  const options = { ...init, headers, credentials: "omit" as const };
  let response = await fetch(endpoint, options);
  if (user && response.status === 401) {
    headers.set("Authorization", `Bearer ${await user.getIdToken(true)}`);
    response = await fetch(endpoint, options);
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new TripApiError(
      Object.values(payload?.error?.fields ?? {}).join(" ") || payload?.error?.message || "Tripnest is temporarily unavailable.",
      response.status, payload?.error?.code,
    );
  }
  return response;
}

export async function tripApi<T>(user: User | null, path: string, init?: RequestInit): Promise<T> {
  const response = await tripApiResponse(user, path, init);
  if (response.status === 204) return undefined as T;
  const payload = await response.json();
  return payload.data as T;
}
