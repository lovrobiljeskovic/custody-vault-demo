"use client";

import { useQuery } from "@tanstack/react-query";
import { useBatch, useClaim, useDispatch, useFinalize, useQuit } from "@zama-fhe/react-sdk/vaults";
import type { BatchRef } from "@zama-fhe/sdk/vaults";
import { formatUnits, type Address, type Hex } from "viem";
import { usePublicClient } from "wagmi";
import { Button } from "@/components/ui/button";
import { readBatchTxs } from "@/features/desk/api/batch-logs";
import { runStore } from "@/stores/run-store";
import { errorText, sameAddress } from "@/utils/format";
import { SEPOLIA_ID } from "@/config/contracts";

const STATUS = {
  pending: "Queued",
  dispatched: "Settling",
  finalized: "Settled, delivery pending",
  canceled: "Cancelled, the amount can be taken back",
} as const;

export function BatchRow({ kind, batch, joinTx, account }: { kind: "deposit" | "redeem"; batch: BatchRef; joinTx: Hex; account: Address }) {
  const publicClient = usePublicClient({ chainId: SEPOLIA_ID })!;
  const { data } = useBatch(batch, { account, refetchInterval: 20_000 });
  const txs = useQuery({
    queryKey: ["batch-txs", batch.batcher, batch.batchId.toString(), account],
    refetchInterval: (query) => (query.state.data?.some((t) => t.event === "claimed" || t.event === "canceled") ? false : 20_000),
    queryFn: async () => {
      const { blockNumber } = await publicClient.getTransactionReceipt({ hash: joinTx });
      const found = await readBatchTxs(publicClient, batch, account, blockNumber);
      for (const tx of found) {
        const known = runStore.get().some((e) => e.kind === "batch:tx" && e.txHash === tx.txHash && e.event === tx.event && sameAddress(e.account, tx.account));
        if (!known) runStore.add("batch:tx", { batch, ...tx });
      }
      return found;
    },
  });
  const dispatch = useDispatch();
  const finalize = useFinalize();
  const claim = useClaim();
  const quit = useQuit();
  const delivered = txs.data?.some((t) => t.event === "claimed") ?? false;
  const busy = dispatch.isPending || finalize.isPending || claim.isPending || quit.isPending;
  const error = dispatch.error ?? finalize.error ?? claim.error ?? quit.error ?? txs.error;

  const offers = {
    dispatch: ["Dispatch now", () => dispatch.mutate(batch)],
    finalize: ["Finalize now", () => finalize.mutate(batch)],
    claim: ["Claim now", () => claim.mutate(batch)],
    quit: ["Take it back", () => quit.mutate(batch)],
  } as const;
  // A claim leaves a non-zero handle behind, so the SDK still lists "claim" after delivery.
  const actions = delivered ? [] : (data?.actions ?? []);
  const wait = data?.state === "pending" ? Number(data.dispatchableAt - data.observedAt) : 0;

  return (
    <li className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <strong>
          {kind === "deposit" ? "Allocation" : "Withdrawal"}, batch #{batch.batchId.toString()}
        </strong>
        <p className="text-sm text-muted-foreground">
          {delivered ? "Delivered" : data ? STATUS[data.state] : "Loading…"}
          {wait > 0 && `, can be dispatched in about ${Math.ceil(wait / 60)} min`}
          {data?.state === "finalized" && `, rate ${formatUnits(data.exchangeRate.rate, data.exchangeRate.decimals)}`}
        </p>
        {actions.some((a) => a !== "quit") && (
          <p className="text-sm text-muted-foreground">A keeper normally sends this. Anyone may, so a withdrawal never depends on it.</p>
        )}
        {error && (
          <p className="text-sm wrap-break-word text-destructive" role="alert">
            {errorText(error)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button key={action} variant="outline" disabled={busy} onClick={offers[action][1]}>
            {offers[action][0]}
          </Button>
        ))}
      </div>
    </li>
  );
}
