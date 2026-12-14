import { sameAddress } from "./format.ts";

export interface RunEntry {
  at: string;
  role: string;
  kind: string;
  [field: string]: unknown;
}

export const toJson = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => (typeof v === "bigint" ? v.toString() : v), 2);

export const appendEntry = (existingJson: string | undefined, entry: RunEntry): string =>
  toJson([...(existingJson ? (JSON.parse(existingJson) as RunEntry[]) : []), entry]);

type Hex = `0x${string}`;
export interface BatchId {
  batcher: Hex;
  batchId: bigint;
  chainId: number;
}

export function batchOf(entry: RunEntry): BatchId {
  const b = entry.batch as { batcher: Hex; batchId: string; chainId: number };
  return { batcher: b.batcher, chainId: b.chainId, batchId: BigInt(b.batchId) };
}

const inBatch = (entry: RunEntry, batch: BatchId) =>
  entry.batch !== undefined && batchOf(entry).batchId === batch.batchId && sameAddress(batchOf(entry).batcher, batch.batcher);

export const hasPosition = (entries: RunEntry[], batch: BatchId, account: string, since: string) =>
  entries.some((e) => e.kind === "position" && inBatch(e, batch) && sameAddress(e.account, account) && e.at >= since);

export const isPaidOut = (entries: RunEntry[], batch: BatchId, account: string) =>
  entries.some((e) => e.kind === "batch:tx" && e.event === "claimed" && inBatch(e, batch) && sameAddress(e.account, account));
