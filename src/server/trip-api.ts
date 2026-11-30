import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

export const privateHeaders = { "Cache-Control": "private, no-store" };

export function tripProblem(status: number, code: string, message: string, headers?: Record<string, string>) {
  return NextResponse.json({ error: { code, message, requestId: randomUUID() } }, {
    status, headers: { ...privateHeaders, ...headers },
  });
}
