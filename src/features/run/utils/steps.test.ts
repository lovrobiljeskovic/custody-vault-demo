import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { RunEntry } from "../../../utils/recording.ts";
import { buildRun, depositStory } from "./steps.ts";
import { canRead, type Viewer } from "../../../utils/visibility.ts";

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
  const run = buildRun(JSON.parse(readFileSync(new URL("../../../../recording/run.json", import.meta.url), "utf8")));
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
  // 34 steps were recorded; the four balance reads that found nothing new are not shown.
  assert.equal(run.steps.length, 30);
  const links = (title: string) => run.steps.filter((s) => s.title.includes(title)).map((s) => s.txs.map((t) => t.label));
  assert.deepEqual(links("Shield"), [["Approve", "Wrap"], ["Approve", "Wrap"]]);
  assert.deepEqual(links("Delegate"), [["cShare token", "Deposit batcher", "Redeem batcher"]]);
  assert.deepEqual(links("Unshield"), [["Unwrap request", "Finalize"]]);
  assert.equal(new Set(run.steps.flatMap((s) => s.txs.map((t) => t.hash))).size, 20);
});

test("a balance read is shown only when the value changed since that account's last read of that token", () => {
  const read = (n: number, handle: string, role = "custody"): RunEntry =>
    ({ at: at(n), role, kind: "balance", account: role, contract: "0xT", unit: "cUSDC", handle, clear: "1" });
  const { steps } = buildRun([read(1, "0xa"), read(2, "0xa"), read(3, "0xa", "depositor2"), read(4, "0xb"), read(5, "0xb")]);
  assert.deepEqual(steps.map((s) => `${s.title.split(" ")[0]} ${s.values[0]?.handle}`), ["Custody 0xa", "Other 0xa", "Custody 0xb"]);
});

test("a step made of several transactions links every one of them", () => {
  const sdk = (n: number, type: string, txHash: string, role = "custody"): RunEntry => ({ at: at(n), role, kind: `sdk:${type}:submitted`, txHash, tokenAddress: "0xT" });
  const { steps } = buildRun([
    sdk(1, "approveUnderlying", "0xother", "depositor2"),
    sdk(2, "approveUnderlying", "0xa1"),
    { at: at(3), role: "custody", kind: "tx:shield", txHash: "0xa2", from: "0xC", amount: "5" },
    // Enough allowance left: this shield has no approve of its own, and must not pick up anyone else's.
    { at: at(4), role: "custody", kind: "tx:shield", txHash: "0xa3", from: "0xC", amount: "5" },
    sdk(5, "delegation", "0xd1"),
    sdk(6, "delegation", "0xd2"),
    { at: at(7), role: "custody", kind: "delegation", from: "0xC", contracts: ["0xT", "0xU"], txHashes: ["0xd1", "0xd2"] },
    sdk(8, "unwrap", "0xu1"),
    { at: at(9), role: "custody", kind: "tx:unshield", txHash: "0xu2", from: "0xC", amount: "5" },
  ]);
  assert.deepEqual(steps.map((s) => s.txs.map((t) => t.hash)), [["0xa1", "0xa2"], ["0xa3"], ["0xd1", "0xd2"], ["0xu1", "0xu2"]]);
});

test("the deposit view keeps only the steps of the custody deposit, and the auditor still gains access at the delegation", () => {
  const all: RunEntry[] = JSON.parse(readFileSync(new URL("../../../../recording/run.json", import.meta.url), "utf8"));
  const run = buildRun(depositStory(all));
  assert.deepEqual(run.steps.map((s) => s.title), [
    "Mint test USDC",
    "Shield USDC into cUSDC",
    "Encrypt the deposit amount",
    "Join deposit batch #689",
    "Shield USDC into cUSDC",
    "Encrypt the deposit amount",
    "Join deposit batch #689",
    "Batch #689 dispatched",
    "Batch #689 finalized",
    "cShare paid to custody account",
    "Custody account decrypts its cShare balance",
    "Delegate read access to the auditor",
    "Auditor reads the custody share balance",
    "Other depositor tries to read the custody share balance and is refused",
  ]);
  assert.equal(run.batch?.total?.clear, "55000000");
  assert.equal(run.steps[run.batch!.finalizedAt!]?.title, "Batch #689 finalized");
  const deposit = run.steps[3]!.values[0]!;
  assert.equal(canRead(deposit, "auditor", 11), false);
  assert.equal(canRead(deposit, "auditor", 12), true);
  assert.deepEqual(run.steps[4]!.txs.map((t) => t.label), ["Approve", "Wrap"]);
  // A run with no withdrawal yet is left whole apart from the same rules.
  assert.equal(buildRun(depositStory(entries)).steps.length, buildRun(entries).steps.length);
});
