import { decodeEventLog, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { sameAddress } from "../../../utils/format.ts";

const BATCHER_EVENTS = parseAbi([
  "event BatchDispatched(uint256 indexed batchId)",
  "event BatchFinalized(uint256 indexed batchId, uint64 exchangeRate)",
  "event BatchCanceled(uint256 indexed batchId)",
  "event Claimed(uint256 indexed batchId, address indexed account, bytes32 amount)",
]);

const ERC4626_EVENTS = parseAbi([
  "event Deposit(address indexed sender, address indexed owner, uint256 assets, uint256 shares)",
  "event Withdraw(address indexed sender, address indexed receiver, address indexed owner, uint256 assets, uint256 shares)",
]);

export interface BatchTx {
  event: "dispatched" | "finalized" | "canceled" | "claimed";
  txHash: Hex;
  from: Address;
  blockNumber: bigint;
  /** Block time, so a step recorded late still shows when it happened on-chain. */
  at: string;
  assets?: bigint;
  shares?: bigint;
  exchangeRate?: bigint;
  account?: Address;
  handle?: Hex;
}

const NAMES = {
  BatchDispatched: "dispatched",
  BatchFinalized: "finalized",
  BatchCanceled: "canceled",
  Claimed: "claimed",
} as const;

export async function readBatchTxs(
  client: PublicClient,
  batch: { batcher: Address; batchId: bigint },
  account: Address,
  fromBlock: bigint,
): Promise<BatchTx[]> {
  const logs = await client.getLogs({
    address: batch.batcher,
    events: BATCHER_EVENTS,
    args: { batchId: batch.batchId } as never,
    fromBlock,
  });
  const out: BatchTx[] = [];
  for (const log of logs) {
    if (log.eventName === "Claimed" && !sameAddress(log.args.account, account)) continue;
    const receipt = await client.getTransactionReceipt({ hash: log.transactionHash });
    const block = await client.getBlock({ blockNumber: log.blockNumber });
    const tx: BatchTx = {
      event: NAMES[log.eventName],
      txHash: log.transactionHash,
      from: receipt.from,
      blockNumber: log.blockNumber,
      at: new Date(Number(block.timestamp) * 1000).toISOString(),
    };
    if (log.eventName === "Claimed") {
      tx.account = log.args.account;
      tx.handle = log.args.amount;
    }
    if (log.eventName === "BatchFinalized") {
      tx.exchangeRate = log.args.exchangeRate;
      for (const l of receipt.logs) {
        try {
          const { args } = decodeEventLog({ abi: ERC4626_EVENTS, data: l.data, topics: l.topics });
          if (sameAddress(args.sender, batch.batcher)) {
            tx.assets = args.assets;
            tx.shares = args.shares;
          }
        } catch {
        }
      }
    }
    out.push(tx);
  }
  return out;
}
