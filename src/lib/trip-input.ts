export type TripInput = {
  name: string;
  destination: string;
  startDate: string;
  endDate: string;
  currency: string;
};

export function normalizeTripInput(raw: Record<string, unknown>): TripInput {
  function text(field: keyof TripInput) {
    const value = raw[field];
    return typeof value === "string" ? value.trim() : "";
  }

  return {
    name: text("name"),
    destination: text("destination"),
    startDate: text("startDate"),
    endDate: text("endDate"),
    currency: text("currency").toUpperCase(),
  };
}

export const tripSubmissionKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const maxPendingTripKeys = 50;
