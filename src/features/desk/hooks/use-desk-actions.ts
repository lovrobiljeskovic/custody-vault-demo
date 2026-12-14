"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useGrantPermit, useHasPermit, useZamaSDK } from "@zama-fhe/react-sdk";
import { useDeposit, useRedeem, useVaultClient } from "@zama-fhe/react-sdk/vaults";
import { balanceOfContract } from "@zama-fhe/sdk";
import type { BatchRef } from "@zama-fhe/sdk/vaults";
import { isAddress, parseAbi, parseUnits, type Address, type Hex } from "viem";
import { usePublicClient, useReadContract, useWriteContract } from "wagmi";
import { batchOf, hasPosition, isPaidOut, type RunEntry } from "@/utils/recording";
import { runStore } from "@/stores/run-store";
import type { Val, Viewer } from "@/utils/visibility";
import { sameAddress } from "@/utils/format";
import { AUDIT_CONTRACTS, CSHARE, CUSDC, DECIMALS, PERMIT_CONTRACTS, SEPOLIA_ID, USDC, vault } from "@/config/contracts";
import { readBalance, readPosition } from "@/features/desk/api/read-vault";
import type { Progress } from "@/components/action-form";

const MINT_ABI = parseAbi(["function mint(address account, uint256 amount)"]);

let unshieldAmount: bigint | undefined;

function amountOf(input: string) {
  const amount = parseUnits(input, DECIMALS);
  if (amount <= 0n) throw new Error("Enter an amount above zero.");
  return amount;
}

export function useDeskActions(account: Address, entries: RunEntry[]) {
  const sdk = useZamaSDK();
  const vaults = useVaultClient();
  const publicClient = usePublicClient({ chainId: SEPOLIA_ID })!;
  const { mutateAsync: writeContract } = useWriteContract();
  const usdc = useReadContract({ ...balanceOfContract(USDC, account), chainId: SEPOLIA_ID });
  const permit = useHasPermit({ contractAddresses: PERMIT_CONTRACTS });
  const grantPermit = useGrantPermit();
  const deposit = useDeposit();
  const redeem = useRedeem();
  const cusdc = () => sdk.createWrappedToken(CUSDC);

  const lastBalance = (token: Address, unit: string): Val => {
    const e = entries.findLast((x) => (x.kind === "balance" || x.kind === "shares") && sameAddress(x.account, account) && sameAddress(x.contract, token));
    return { label: unit, unit, clear: e?.clear as string | undefined, handle: e?.handle as string | undefined, readers: [runStore.role as Viewer] };
  };

  const decryptBalances = useMutation({
    mutationFn: async () => {
      for (const [contract, kind, unit] of [[CUSDC, "balance", "cUSDC"], [CSHARE, "shares", "cShare"]] as const) {
        runStore.add(kind, { account, contract, unit, ...(await readBalance(sdk, contract, account)) });
      }
    },
  });

  async function mintAndShield(input: string, at: Progress) {
    const amount = amountOf(input);
    // Mint only what the wallet lacks, so a run that failed after the mint can simply be sent again.
    const held = await publicClient.readContract(balanceOfContract(USDC, account));
    if (held < amount) {
      at(0);
      const hash = await writeContract({ address: USDC, abi: MINT_ABI, functionName: "mint", args: [account, amount - held], chainId: SEPOLIA_ID });
      at(0, hash);
      await publicClient.waitForTransactionReceipt({ hash });
      runStore.add("tx:mint", { txHash: hash, from: account, amount: amount - held });
      // A load-balanced RPC node can still be a block behind the receipt, and the shield's balance check then fails.
      for (let i = 0; i < 6 && (await publicClient.readContract(balanceOfContract(USDC, account))) < amount; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
    }
    at(2);
    const { txHash } = await cusdc().shield(amount, {
      onApprovalSubmitted: (tx) => at(1, tx),
      onShieldSubmitted: (tx) => at(2, tx),
    });
    runStore.add("tx:shield", { txHash, from: account, amount });
    void usdc.refetch();
  }

  async function recordPosition(batch: BatchRef, at: Progress) {
    at(2);
    const { handle, clear } = await readPosition(sdk, vaults, batch, account);
    runStore.add("position", { account, batch, handle, clear });
    if (clear === 0n) throw new Error("The position decrypts to zero: the join moved nothing. Check the shielded balance.");
  }

  async function join(kind: "deposit" | "redeem", input: string, at: Progress) {
    const amount = amountOf(input);
    at(0);
    const outcome = await (kind === "deposit" ? deposit : redeem).mutateAsync({ vault, amount, onJoinSubmitted: (tx) => at(1, tx) });
    const batch = outcome.batches[0];
    if (!batch) throw new Error("The join returned no batch.");
    runStore.add(kind, { from: account, amount, txHashes: outcome.txHashes, batch });
    await recordPosition(batch, at);
  }

  function rereadJoin(kind: "deposit" | "redeem") {
    const last = entries.findLast((e) => e.kind === kind && sameAddress(e.from, account));
    if (!last) return undefined;
    const batch = batchOf(last);
    if (hasPosition(entries, batch, account, last.at) || isPaidOut(entries, batch, account)) return undefined;
    return {
      label: "Read the position again (no new transaction)",
      run: async (at: Progress) => {
        at(0);
        at(1, (last.txHashes as Hex[])[0]);
        await recordPosition(batch, at);
      },
    };
  }

  const pendingUnshield = useQuery({
    queryKey: ["pending-unshield", account],
    queryFn: () => cusdc().getPendingUnshield(),
    refetchInterval: 15_000,
  });
  const [unshielding, setUnshielding] = useState(false);

  const stuck = !unshielding && pendingUnshield.data ? pendingUnshield.data : undefined;

  function recordUnshield(txHash: Hex, amount: bigint | undefined) {
    runStore.add("tx:unshield", { txHash, from: account, amount });
    void usdc.refetch();
  }

  async function unshield(input: string, at: Progress) {
    const amount = amountOf(input);
    unshieldAmount = amount;
    setUnshielding(true);
    at(0);
    try {
      const { txHash } = await cusdc().unshield(amount, {
        onUnwrapSubmitted: (tx) => at(0, tx),
        onFinalizing: () => at(1),
        onFinalizeSubmitted: (tx) => at(2, tx),
      });
      recordUnshield(txHash, amount);
    } finally {
      await pendingUnshield.refetch();
      setUnshielding(false);
    }
  }

  const finishUnshield = stuck && {
    label: "Retry the finalize (transaction 2 of 2)",
    run: async (at: Progress) => {
      at(0, stuck);
      const { txHash } = await cusdc().resumeUnshield(stuck, {
        onFinalizing: () => at(1),
        onFinalizeSubmitted: (tx) => at(2, tx),
      });
      // TODO: read the amount from the unwrap transaction. It is only remembered in the page load that started the unshield, so after a reload the recorded step shows no figure.
      recordUnshield(txHash, unshieldAmount);
      void pendingUnshield.refetch();
    },
  };

  async function delegate(input: string, at: Progress) {
    if (!isAddress(input)) throw new Error("Enter the auditor's address (0x…).");
    const txHashes: Hex[] = [];
    for (const [index, contractAddress] of AUDIT_CONTRACTS.entries()) {
      // Skip what is already delegated, so a grant that failed partway can simply be sent again.
      if (await sdk.delegations.isActive({ contractAddress, delegatorAddress: account, delegateAddress: input })) continue;
      at(index);
      const { txHash } = await sdk.delegations.delegateDecryption({ contractAddress, delegateAddress: input });
      at(index, txHash);
      txHashes.push(txHash);
    }
    if (txHashes.length > 0) runStore.add("delegation", { from: account, delegate: input, contracts: AUDIT_CONTRACTS, txHashes });
  }

  return { usdc, permit, grantPermit, decryptBalances, lastBalance, mintAndShield, join, rereadJoin, unshield, finishUnshield, delegate };
}
