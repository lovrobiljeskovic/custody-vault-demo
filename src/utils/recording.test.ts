import assert from "node:assert/strict";
import { test } from "node:test";
import { appendEntry, type RunEntry } from "./recording.ts";

test("entries append and bigints survive as strings", () => {
  const first: RunEntry = { at: "t0", role: "custody", kind: "deposit", batchId: 666n };
  const second: RunEntry = { at: "t1", role: "custody", kind: "decrypt", nested: { value: 2n ** 64n } };
  const stored = JSON.parse(appendEntry(appendEntry(undefined, first), second)) as RunEntry[];
  assert.equal(stored.length, 2);
  assert.equal(stored[0]?.batchId, "666");
  assert.equal(BigInt(stored[0]?.batchId as string), 666n);
  assert.deepEqual(stored[1]?.nested, { value: "18446744073709551616" });
});
