"use client";

import { useZamaSDK } from "@zama-fhe/react-sdk";
import { useVaultClient } from "@zama-fhe/react-sdk/vaults";
import { isEncryptedValueZero, SigningRejectedError } from "@zama-fhe/sdk";
import { isAddress, type Address, type Hex } from "viem";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { batchOf, isPaidOut, type RunEntry } from "@/utils/recording";
import { runStore } from "@/stores/run-store";
import type { Viewer } from "@/utils/visibility";
import { errorText } from "@/utils/format";
import { AUDIT_CONTRACTS, CSHARE } from "@/config/contracts";
import { ActionForm, type Progress } from "@/components/action-form";
import { Value } from "@/components/value";

export function Auditor({ viewer, entries }: { viewer: Viewer; entries: RunEntry[] }) {
  const sdk = useZamaSDK();
  const vaults = useVaultClient();
  const known = entries.find((e) => e.role === "custody" && typeof e.from === "string")?.from as string | undefined;

  async function read(custody: string, at: Progress) {
    if (!isAddress(custody)) throw new Error("Enter the custody account's address (0x…).");
    at(0);
    const targets: { label: string; unit: string; contract: Address; handle: Hex }[] = [
      { label: "share balance", unit: "cShare", contract: CSHARE, handle: await sdk.createToken(CSHARE).confidentialBalanceOf(custody) },
    ];
    for (const e of entries.filter((x) => (x.kind === "deposit" || x.kind === "redeem") && x.role === "custody")) {
      const batch = batchOf(e);
      // A paid-out batch holds only the encrypted zero the claim left behind, which would read as a confusing 0.
      if (isPaidOut(entries, batch, custody)) continue;
      const { deposit } = await vaults.readBatch(batch, custody);
      if (deposit) {
        targets.push({ label: `position in ${e.kind} batch #${batch.batchId}`, unit: e.kind === "deposit" ? "cUSDC" : "cShare", contract: batch.batcher, handle: deposit });
      }
    }
    at(1);
    // A wallet without a delegation fails here or at the decrypt; either way each value is recorded as refused.
    let permitError: unknown;
    try {
      if (!(await sdk.permits.hasDelegationPermit(custody, AUDIT_CONTRACTS))) {
        await sdk.permits.grantDelegationPermit(custody, AUDIT_CONTRACTS);
      }
    } catch (error) {
      // Declining the signature in the wallet is not a refusal by the access list, so it is not recorded as one.
      if (error instanceof SigningRejectedError) throw error;
      permitError = error;
    }
    at(2);
    for (const { handle, contract, ...rest } of targets.filter((t) => !isEncryptedValueZero(t.handle))) {
      try {
        if (permitError) throw permitError;
        const clear = (await sdk.decryption.delegatedDecryptValues([{ contractAddress: contract, encryptedValue: handle }], custody))[handle];
        runStore.add("delegated:read", { ...rest, delegator: custody, contract, handle, clear });
      } catch (error) {
        runStore.add("denied:read", { ...rest, delegator: custody, contract, handle, error: errorText(error) });
      }
    }
  }

  const results = entries.filter((e) => (e.kind === "delegated:read" || e.kind === "denied:read") && e.role === runStore.role);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Read the custody account&apos;s holdings</CardTitle>
        <CardDescription>
          The connected wallet signs a permit of its own and sends no transaction, so it needs no ETH. It can decrypt only
          what the custody account has delegated to it, and it can never move funds.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <ActionForm
          title="Read holdings"
          hint="Works only for a wallet the custody account has granted read access to. Any other wallet is refused, and the refusal is recorded."
          field="Custody account address, 0x…"
          button="Read holdings"
          defaultValue={known ?? ""}
          steps={[
            "Find the custody account's encrypted values on-chain",
            "Sign a permit for the delegated contracts",
            "Decrypt each value through the delegation",
          ]}
          done="Finished. Each value is listed below, decrypted or refused."
          run={read}
        />
        {results.length > 0 && (
          <ul className="grid gap-3 border-t pt-4">
            {results.map((e) => (
              <li key={`${e.at}:${String(e.handle)}`} className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <strong>Custody {String(e.label)}</strong>
                  <span className="ml-2 text-sm text-muted-foreground tabular-nums">read at {e.at.slice(11, 19)} UTC</span>
                  {e.kind === "denied:read" && <p className="text-sm wrap-break-word text-destructive">Refused: {String(e.error)}</p>}
                </div>
                <Value
                  val={{ label: String(e.label), unit: String(e.unit), clear: e.clear as string | undefined, handle: String(e.handle), readers: e.kind === "delegated:read" ? ["custody", "auditor"] : ["custody"] }}
                  viewer={viewer}
                />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
