import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { RunEntry } from "./recorder.ts";
import { buildRun, canRead, type Viewer } from "./steps.ts";

const batch = { batcher: "0xBa7c", batchId: "7", chainId: 1 };
const at = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, "0")}Z`;
const entries: RunEntry[] = [
  { at: at(1), role: "custody", kind: "deposit", from: "0xC", amount: "37", txHashes: ["0x1"], batch },
  { at: at(2), role: "custody", kind: "position", batch, handle: "0xh1", clear: "37" },
  { at: at(3), role: "depositor2", kind: "deposit", from: "0xD", amount: "5", txHashes: ["0x2"], batch },
  { at: at(4), role: "custody", kind: "batch:tx", batch, event: "finalized", txHash: "0x3", from: "0xK", assets: "42" },
  { at: at(5), role: "depositor2", kind: "batch:tx", batch, event: "finalized", txHash: "0x3", from: "0xK", assets: "42" },
  { at: at(6), role: "custody", kind: "batch:tx", batch, event: "claimed", txHash: "0x4", from: "0xK", account: "0xc", handle: "0xh2" },
];

const sees = (viewer: Viewer, run = buildRun(entries)) =>
  run.steps.flatMap((s) => s.values).filter((v) => canRead(v, viewer)).map((v) => v.label);

test("each viewer reads only what the access list allows", () => {
  assert.deepEqual(sees("public"), ["Batch total"]);
  assert.deepEqual(sees("custody"), ["Custody account's deposit", "Batch total", "Paid"]);
  assert.deepEqual(sees("depositor2"), ["Other depositor's deposit", "Batch total"]);
  assert.deepEqual(sees("auditor"), ["Batch total"]);
});

test("a delegation adds the auditor to the delegated contract's values only", () => {
  const withDelegation = buildRun([
    ...entries,
    { at: at(7), role: "custody", kind: "delegation", from: "0xC", contracts: ["0xba7c"], txHashes: ["0x5"] },
  ]);
  assert.deepEqual(sees("auditor", withDelegation), ["Custody account's deposit", "Batch total"]);
  // Walking through the run, the auditor cannot read it before the delegation step has happened.
  const deposit = withDelegation.steps.flatMap((s) => s.values).find((v) => v.label === "Custody account's deposit")!;
  const delegationStep = withDelegation.steps.findIndex((s) => s.title.startsWith("Delegate"));
  assert.equal(canRead(deposit, "auditor", delegationStep), false);
  assert.equal(canRead(deposit, "auditor", delegationStep + 1), true);
  assert.equal(canRead(deposit, "custody", 1), true);
});

test("the diagram gets both depositors and a total that differs from either", () => {
  const { batch: b, steps } = buildRun(entries);
  assert.equal(b?.depositors.length, 2);
  assert.equal(b?.total?.clear, "42");
  assert.equal(steps[b!.finalizedAt!]?.title, "Batch #7 finalized");
  // The keeper's finalize is recorded by both watchers but shown once.
  assert.equal(steps.filter((s) => s.title.includes("finalized")).length, 1);
});

test("the real recording is a full round trip in which the public total hides the custody deposit", () => {
  const run = buildRun(JSON.parse(readFileSync(new URL("../../recording/run.json", import.meta.url), "utf8")));
  assert.ok(run.steps.every((s) => !s.sender.address || s.txHash), "every on-chain step has a transaction");
  assert.deepEqual(run.batch?.depositors.map((d) => d.role), ["custody", "depositor2"]);
  assert.equal(run.batch?.total?.clear, "55000000");
  assert.equal(run.batch?.depositors[0]?.position.clear, "40000000");
  for (const title of ["Join redeem batch", "Auditor reads", "is refused", "Unshield"]) {
    assert.ok(run.steps.some((s) => s.title.includes(title)), `has a step: ${title}`);
  }
  // Public sees no individual amount: only shield, mint and unshield amounts and the batch totals.
  const publicLabels = new Set(run.steps.flatMap((s) => s.values).filter((v) => canRead(v, "public")).map((v) => v.label));
  assert.deepEqual([...publicLabels].sort(), ["Batch total", "Minted", "Shielded", "Unshielded"]);
});
