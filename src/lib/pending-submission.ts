export async function pendingSubmission(kind: "itinerary" | "idea" | "task" | "personalExpense" | "groupExpense" | "inviteEmail", tripId: string, body: string, memory: Map<string, string>) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  const storageKey = `tripnest.${kind}Submission.${tripId}.` + Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  let key = memory.get(storageKey);
  if (!key) {
    try {
      key = sessionStorage.getItem(storageKey) ?? undefined;
    } catch {
      // Keep retries available in memory when browser storage is disabled.
    }
    key ??= crypto.randomUUID();
    memory.set(storageKey, key);
    try {
      sessionStorage.setItem(storageKey, key);
    } catch {
      // The memory key is available as long as the form remains open.
    }
  }
  return {
    key,
    clear() {
      memory.delete(storageKey);
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // A blocked storage write cannot affect the saved item.
      }
    },
  };
}
