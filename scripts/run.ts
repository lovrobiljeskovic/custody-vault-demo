// One real deposit into a confidential vault batch on Sepolia, recorded to recording/run.json.
//
//   pnpm script check     read-only: addresses, balances, the open batch. Sends nothing.
//   pnpm script deposit   mint (if needed), shield (if needed), permit, join the batch, decrypt the position.
//   pnpm script position  re-read and decrypt the position in the last joined batch. Sends nothing.
//   pnpm script watch    poll the joined batch until it settles, then decrypt the share balance.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  fallback,
  formatEther,
  formatUnits,
  http,
  parseAbi,
  parseUnits,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia as viemSepolia } from "viem/chains";
import { balanceOfContract, MemoryStorage, ZamaSDK } from "@zama-fhe/sdk";
import { sepolia } from "@zama-fhe/sdk/chains";
import { node } from "@zama-fhe/sdk/node";
import { createVaultClient, type BatchRef } from "@zama-fhe/sdk/vaults";
import { createConfig } from "@zama-fhe/sdk/viem";
import { readBatchTxs } from "../src/features/desk/api/batch-logs.ts";
import { appendEntry, batchOf, type RunEntry } from "../src/utils/recording.ts";
import { CSHARE, CUSDC, DECIMALS, PERMIT_CONTRACTS, USDC, vault } from "../src/config/contracts.ts";
import { readBalance, readPosition } from "../src/features/desk/api/read-vault.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
process.loadEnvFile(`${root}.env`);

const KEYS = { custody: "CUSTODY_PRIVATE_KEY", depositor2: "DEPOSITOR2_PRIVATE_KEY" } as const;
const role = (process.env.ROLE ?? "custody") as keyof typeof KEYS;
if (!(role in KEYS)) throw new Error(`ROLE must be one of: ${Object.keys(KEYS).join(", ")}`);
const amount = parseUnits(process.env.AMOUNT ?? "10", DECIMALS);
if (amount <= 0n) throw new Error("AMOUNT must be positive");
const rpcUrl = process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL;
if (!rpcUrl) throw new Error("Missing env: NEXT_PUBLIC_SEPOLIA_RPC_URL");

function accountFor(r: keyof typeof KEYS) {
  const key = process.env[KEYS[r]];
  if (!key) throw new Error(`Missing env: ${KEYS[r]}`);
  return privateKeyToAccount(key as Hex);
}

const usdc = (v: bigint) => `${formatUnits(v, DECIMALS)} USDC`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// RUN_FILE keeps a second depositor's run out of the committed recording until it is merged in the app.
const runFile = `${root}recording/${process.env.RUN_FILE ?? "run.json"}`;
function record(kind: string, data: Record<string, unknown> = {}) {
  const entry: RunEntry = { at: new Date().toISOString(), role, kind, ...data };
  mkdirSync(`${root}recording`, { recursive: true });
  writeFileSync(runFile, appendEntry(existsSync(runFile) ? readFileSync(runFile, "utf8") : undefined, entry));
}

const account = accountFor(role);
const transport = fallback([http("https://ethereum-sepolia-rpc.publicnode.com"), http(rpcUrl)]);
const publicClient = createPublicClient({ chain: viemSepolia, transport });
const walletClient = createWalletClient({ account, chain: viemSepolia, transport });
const sdk = new ZamaSDK(
  createConfig({
    chains: [sepolia],
    publicClient,
    walletClient,
    storage: new MemoryStorage(),
    relayers: { [sepolia.id]: node() },
    onEvent: (event) => record(`sdk:${event.type}`, { ...event }),
  }),
);
const vaults = createVaultClient(sdk);

async function check() {
  for (const r of Object.keys(KEYS) as (keyof typeof KEYS)[]) {
    const address = accountFor(r).address;
    const [eth, erc20] = await Promise.all([
      publicClient.getBalance({ address }),
      publicClient.readContract(balanceOfContract(USDC, address)),
    ]);
    console.log(`${r.padEnd(10)} ${address}  ${formatEther(eth)} ETH  ${usdc(erc20)}${r === role ? "  (acting)" : ""}`);
  }
  for (const side of ["deposit", "redeem"] as const) {
    const [open] = await vaults.readOpenBatches(vault, side);
    if (!open) continue;
    const waitMin = (Number(open.dispatchableAt - open.observedAt) / 60).toFixed(1);
    console.log(`Open ${side} batch ${open.batchId}: dispatchable in ${waitMin} min, paused=${open.paused}`);
  }
}

async function deposit() {
  await check();
  const me = account.address;

  const erc20 = await publicClient.readContract(balanceOfContract(USDC, me));
  await sdk.permits.grantPermit(PERMIT_CONTRACTS);
  const cusdc = sdk.createWrappedToken(CUSDC);
  let shielded = await cusdc.balanceOf(me);
  console.log(`Shielded balance: ${usdc(shielded)}`);

  if (shielded < amount) {
    if (erc20 < amount) {
      console.log(`Minting ${usdc(amount)}`);
      const hash = await walletClient.writeContract({
        address: USDC,
        abi: parseAbi(["function mint(address account, uint256 amount)"]),
        functionName: "mint",
        args: [me, amount],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      record("tx:mint", { txHash: hash, from: me, amount });
    }
    console.log(`Shielding ${usdc(amount)}`);
    const { txHash } = await cusdc.shield(amount);
    record("tx:shield", { txHash, from: me, amount });
    shielded = await cusdc.balanceOf(me);
    console.log(`Shielded balance: ${usdc(shielded)}`);
  }
  // A confidential transfer with too little balance moves an encrypted zero instead of reverting,
  // and the batch is then cancelled. So refuse to join without a confirmed balance.
  if (shielded < amount) throw new Error(`Shielded balance ${usdc(shielded)} is below ${usdc(amount)}`);

  console.log(`Joining the deposit batch with ${usdc(amount)} (encrypted)`);
  const outcome = await vaults.deposit(vault, { amount });
  const batch = outcome.batches[0];
  if (!batch) throw new Error("Deposit returned no batch");
  record("deposit", { from: me, amount, txHashes: outcome.txHashes, batch });
  console.log(`  Joined batch ${batch.batchId}, tx ${outcome.txHashes.join(", ")}`);

  await position(batch);
}

async function position(batch: BatchRef = lastDeposit().batch) {
  const me = account.address;
  const { handle, clear } = await readPosition(sdk, vaults, batch, me);
  record("position", { account: me, batch, handle, clear });
  console.log(`  Position handle ${handle}\n  Decrypted position: ${usdc(clear as bigint)}`);
  if (clear === 0n) throw new Error("Position decrypts to zero: the join moved nothing");
}

function lastDeposit() {
  const entries = existsSync(runFile) ? (JSON.parse(readFileSync(runFile, "utf8")) as RunEntry[]) : [];
  const last = entries.findLast((e) => e.kind === "deposit" && e.role === role);
  if (!last) throw new Error(`No recorded deposit for role ${role}: run "deposit" first`);
  const recorded = new Set(entries.filter((e) => e.kind === "batch:tx" && e.role === role).map((e) => e.txHash as string));
  return { batch: batchOf(last), joinTx: (last.txHashes as Hex[])[0]!, recorded };
}

/**
 * Follow the joined batch through dispatch, finalize and claim by its on-chain events. A claim
 * leaves a non-zero handle (an encrypted zero) in the batcher, so reading state cannot detect it.
 */
async function watch() {
  const { batch, joinTx, recorded } = lastDeposit();
  const me = account.address;
  const { blockNumber: fromBlock } = await publicClient.getTransactionReceipt({ hash: joinTx });
  for (; ;) {
    const txs = await readBatchTxs(publicClient, batch, me, fromBlock);
    for (const tx of txs.filter((t) => !recorded.has(t.txHash))) {
      recorded.add(tx.txHash);
      record("batch:tx", { batch, ...tx });
      const total = tx.assets === undefined ? "" : `, public total ${usdc(tx.assets)}`;
      console.log(`${new Date().toISOString()} batch ${batch.batchId}: ${tx.event} by ${tx.from}, tx ${tx.txHash}${total}`);
    }
    if (txs.some((t) => t.event === "canceled")) {
      console.log("Batch cancelled. The deposit can be taken back with quit; nothing was sent.");
      return;
    }
    if (txs.some((t) => t.event === "claimed")) break;
    await sleep(60_000);
  }
  await sdk.permits.grantPermit(PERMIT_CONTRACTS);
  const { handle, clear } = await readBalance(sdk, CSHARE, me);
  record("shares", { account: me, contract: CSHARE, handle, clear });
  console.log(`cShare balance handle ${handle}\nDecrypted cShare balance: ${clear} (raw units)`);
}

const commands = { check, deposit, position: () => position(), watch };
const command = (process.argv[2] ?? "check") as keyof typeof commands;
if (!(command in commands)) throw new Error(`Command must be one of: ${Object.keys(commands).join(", ")}`);
try {
  await commands[command]();
} finally {
  sdk.terminate();
}
