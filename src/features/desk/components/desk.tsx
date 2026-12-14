"use client";

import type { Address, Hex } from "viem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { batchOf, type RunEntry } from "@/utils/recording";
import type { Viewer } from "@/utils/visibility";
import { errorText, sameAddress } from "@/utils/format";
import { CSHARE, CUSDC, PERMIT_CONTRACTS } from "@/config/contracts";
import { ActionForm } from "@/components/action-form";
import { BatchRow } from "./batch-row";
import { useDeskActions } from "../hooks/use-desk-actions";
import { Value } from "@/components/value";

const JOIN_STEPS = (what: string) => [
  `Encrypt the ${what} in this browser, then confirm the join in your wallet`,
  "Wait for the join transaction to be mined",
  "Read the position back from the batcher and decrypt it",
];

export function Desk({ account, viewer, entries }: { account: Address; viewer: Viewer; entries: RunEntry[] }) {
  const desk = useDeskActions(account, entries);
  const { usdc, permit, grantPermit, decryptBalances } = desk;
  const noPermit = permit.data ? undefined : "Sign the permit first";
  const errors = [decryptBalances.error, grantPermit.error, permit.error].filter(Boolean);
  const joined = entries.filter((e) => (e.kind === "deposit" || e.kind === "redeem") && sameAddress(e.from, account));

  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <div className="grid gap-5">
        <Card>
          <CardHeader>
            <CardTitle>Holdings</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
              <dt>Wallet USDC</dt>
              <dd>
                <Value val={{ label: "USDC", unit: "USDC", clear: usdc.data?.toString(), readers: "everyone" }} viewer={viewer} />
              </dd>
              <dt>Shielded cUSDC</dt>
              <dd>
                <Value val={desk.lastBalance(CUSDC, "cUSDC")} viewer={viewer} />
              </dd>
              <dt>Vault shares, cShare</dt>
              <dd>
                <Value val={desk.lastBalance(CSHARE, "cShare")} viewer={viewer} />
              </dd>
            </dl>
            {permit.data ? (
              <Button className="justify-self-start" disabled={decryptBalances.isPending} onClick={() => decryptBalances.mutate()}>
                {decryptBalances.isPending ? "Decrypting…" : "Decrypt balances"}
              </Button>
            ) : (
              <div className="grid justify-items-start gap-3 rounded-lg bg-sealed-soft p-4 text-sm">
                <p>
                  Reading an encrypted value needs a signed permit. This one lets this browser decrypt this account&apos;s
                  values on four contracts (cUSDC, cShare, the deposit batcher and the redeem batcher) for 30 days. It moves
                  no funds and sends no transaction.
                </p>
                <Button disabled={grantPermit.isPending} onClick={() => grantPermit.mutate(PERMIT_CONTRACTS)}>
                  {grantPermit.isPending ? "Sign in your wallet…" : "Sign the permit"}
                </Button>
              </div>
            )}
            {errors.map((error, i) => (
              <p key={i} className="text-sm wrap-break-word text-destructive" role="alert">
                {errorText(error)}
              </p>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Instructions in progress</CardTitle>
          </CardHeader>
          <CardContent>
            {joined.length === 0 ? (
              <p className="text-sm text-muted-foreground">No allocation or withdrawal yet.</p>
            ) : (
              <ul className="grid gap-4">
                {joined.map((e) => (
                  <BatchRow key={e.at} kind={e.kind as "deposit" | "redeem"} batch={batchOf(e)} joinTx={(e.txHashes as Hex[])[0]!} account={account} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Auditor access</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              title="Grant read access"
              hint="Lets another address decrypt this account's share balance and batch positions. It gives no power to move funds, and can be revoked."
              field="Auditor address, 0x…"
              button="Grant read access"
              steps={[
                "Delegate the share balance (cShare contract)",
                "Delegate positions in the deposit batcher",
                "Delegate positions in the redeem batcher",
              ]}
              done="This address has read access. A new grant can take a minute or two before the auditor can use it."
              run={desk.delegate}
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5">
      <Card>
        <CardHeader>
          <CardTitle>Instructions</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          <ActionForm
            title="Allocate to vault"
            hint="Joins the open deposit batch with an encrypted amount. Shares arrive when the batch settles, about hourly."
            field="Amount in cUSDC"
            button="Allocate"
            steps={JOIN_STEPS("deposit amount")}
            done="Joined the deposit batch. It is listed under Batches, and the shares arrive when it settles."
            disabled={noPermit}
            run={(input, at) => desk.join("deposit", input, at)}
            retry={desk.rereadJoin("deposit")}
          />
          <Separator />
          <ActionForm
            title="Request withdrawal"
            hint="Joins the open redeem batch with an encrypted share amount. cUSDC arrives when that batch settles."
            field="Amount in cShare"
            button="Request withdrawal"
            steps={JOIN_STEPS("share amount")}
            done="Joined the redeem batch. It is listed under Batches, and the cUSDC arrives when it settles."
            disabled={noPermit}
            run={(input, at) => desk.join("redeem", input, at)}
            retry={desk.rereadJoin("redeem")}
          />
          <Separator />
          <ActionForm
            title="Unshield"
            hint="Turns cUSDC back into plain USDC. The amount becomes public."
            field="Amount in cUSDC"
            button="Unshield"
            steps={[
              "Confirm the unwrap request in your wallet (transaction 1 of 2)",
              "Wait for the amount to be publicly decrypted, then confirm the finalize in your wallet (transaction 2 of 2)",
              "Wait for the finalize transaction to be mined",
            ]}
            done="Unshielded. The USDC is back in the wallet."
            disabled={noPermit}
            run={desk.unshield}
            retry={desk.finishUnshield}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Testnet funding</CardTitle>
          <CardDescription>
            Not part of the product. A client&apos;s stablecoins are already in custody; on Sepolia this stands in for
            that by minting mock USDC and shielding it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm
            title="Mint and shield"
            hint="Mints mock USDC, then wraps it into cUSDC. The shielded amount is public, so shield more than any one deposit, and well before it."
            field="Amount in USDC"
            button="Mint and shield"
            steps={["Mint mock USDC, if the wallet holds less than the amount", "Approve the cUSDC contract to take it", "Wrap the USDC into cUSDC"]}
            done="Minted and shielded. Decrypt balances to see the new cUSDC balance."
            run={desk.mintAndShield}
          />
        </CardContent>
      </Card>
      </div>
    </div>
  );
}
