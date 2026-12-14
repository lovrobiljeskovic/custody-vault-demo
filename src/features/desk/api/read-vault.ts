import type { Address, Hex } from "viem";
import { isEncryptedValueZero, type ZamaSDK } from "@zama-fhe/sdk";
import type { BatchRef, VaultClient } from "@zama-fhe/sdk/vaults";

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
