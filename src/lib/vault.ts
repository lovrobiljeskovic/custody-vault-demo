import type { Address, Hex } from "viem";
import { isEncryptedValueZero, type ZamaSDK } from "@zama-fhe/sdk";
import { defineVault, type BatchRef, type VaultClient } from "@zama-fhe/sdk/vaults";

export const USDC: Address = "0x9b5Cd13b8eFbB58Dc25A05CF411D8056058aDFfF";
export const CUSDC: Address = "0x7c5BF43B851c1dff1a4feE8dB225b87f2C223639";
export const CSHARE: Address = "0x16F928eb87505eDD08554aa8B28c30f46F7B0c66";
export const DEPOSIT_BATCHER: Address = "0x3bF788Df17883354e36ce484666AEDF480eC830E";
export const REDEEM_BATCHER: Address = "0x348c6057d679C5F6Fab034d38872E40394B06849";

export const CONTRACT_NAMES: Record<string, string> = {
  [CUSDC.toLowerCase()]: "cUSDC token",
  [CSHARE.toLowerCase()]: "cShare token",
  [DEPOSIT_BATCHER.toLowerCase()]: "Deposit batcher",
  [REDEEM_BATCHER.toLowerCase()]: "Redeem batcher",
};

export const DECIMALS = 6;
export const SEPOLIA_ID = 11155111;

export const PERMIT_CONTRACTS: Address[] = [CUSDC, CSHARE, DEPOSIT_BATCHER, REDEEM_BATCHER];
export const AUDIT_CONTRACTS: Address[] = [CSHARE, DEPOSIT_BATCHER, REDEEM_BATCHER];

export const vault = defineVault({
  id: "gauntlet-usdc-frontier-v2",
  chainId: SEPOLIA_ID,
  batchers: { deposit: DEPOSIT_BATCHER, redeem: REDEEM_BATCHER },
});

export async function readBalance(sdk: ZamaSDK, token: Address, account: Address) {
  const handle = await sdk.createToken(token).confidentialBalanceOf(account);
  const clear = isEncryptedValueZero(handle)
    ? 0n
    : (await sdk.decryption.decryptValues([{ contractAddress: token, encryptedValue: handle }]))[handle];
  return { handle, clear };
}

export async function readPosition(sdk: ZamaSDK, vaults: VaultClient, batch: BatchRef, account: Address) {
  // Right after the join is mined, a load-balanced RPC node can still be a block behind and return no handle.
  let handle: Hex | null = null;
  for (let attempt = 0; attempt < 6 && (!handle || isEncryptedValueZero(handle)); attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 5_000));
    handle = (await vaults.readBatch(batch, account)).deposit;
  }
  if (!handle || isEncryptedValueZero(handle)) throw new Error("Joined, but the position could not be read back yet.");
  // The same lag hits the SDK's access-list check, which then refuses a value this account may read.
  for (let attempt = 0; ; attempt++) {
    try {
      const clear = (await sdk.decryption.decryptValues([{ contractAddress: batch.batcher, encryptedValue: handle }]))[handle];
      return { handle, clear };
    } catch (error) {
      if (attempt >= 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
  }
}

export const txUrl = (hash: string) => `https://sepolia.etherscan.io/tx/${hash}`;
export const addressUrl = (address: string) => `https://sepolia.etherscan.io/address/${address}`;
