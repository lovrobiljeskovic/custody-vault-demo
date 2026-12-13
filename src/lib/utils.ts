export { cn } from "cn";

export const short = (hex: string) => `${hex.slice(0, 6)}…${hex.slice(-4)}`;

/** Addresses compare case-insensitively: recordings and wallets disagree on checksum casing. */
export const sameAddress = (a: unknown, b: unknown) => String(a).toLowerCase() === String(b).toLowerCase();

export const errorText = (e: unknown) =>
  (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).split("\n")[0]!.slice(0, 220);
