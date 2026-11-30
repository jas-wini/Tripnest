export type Idea = {
  id: string;
  authorId: string;
  authorName?: string;
  title: string;
  location?: string;
  notes?: string;
  estimatedCostMinor?: string;
  bookingUrl?: string;
  voteCount: number;
  votedByMe: boolean;
  createdAt: string;
  scheduled?: { id: string; date: string };
};

export const maxEstimatedCostMinor = BigInt("9223372036854775807");

export function currencyDigits(currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

export function decimalToMinor(value: string, currency: string) {
  const digits = currencyDigits(currency);
  if (!/^\d{1,19}(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > digits) return null;
  const minor = BigInt(whole + fraction.padEnd(digits, "0"));
  return minor <= maxEstimatedCostMinor ? minor.toString() : null;
}

export function minorAmount(value: string, currency: string) {
  const digits = currencyDigits(currency);
  const padded = value.padStart(digits + 1, "0");
  const decimal = digits ? `${padded.slice(0, -digits)}.${padded.slice(-digits)}` : padded;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(decimal as `${number}`);
}
