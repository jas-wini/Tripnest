export const maxMinorAmount = BigInt("9223372036854775807");

export function currencyDigits(currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

export function decimalToMinor(value: string, currency: string) {
  const digits = currencyDigits(currency);
  if (!/^\d{1,19}(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > digits) return null;
  const minor = BigInt(whole + fraction.padEnd(digits, "0"));
  return minor <= maxMinorAmount ? minor.toString() : null;
}

export function minorToDecimal(value: string, currency: string) {
  const digits = currencyDigits(currency);
  const padded = value.padStart(digits + 1, "0");
  return digits ? `${padded.slice(0, -digits)}.${padded.slice(-digits)}` : padded;
}

export function minorAmount(value: string, currency: string) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(minorToDecimal(value, currency) as `${number}`);
}
