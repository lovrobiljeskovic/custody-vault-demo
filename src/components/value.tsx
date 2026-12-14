import { Lock, LockOpen } from "lucide-react";
import { formatUnits } from "viem";
import { Badge } from "@/components/ui/badge";
import { canRead, type Val, type Viewer } from "@/utils/visibility";
import { short } from "@/utils/format";
import { DECIMALS, txUrl } from "@/config/contracts";

const BASE = "h-auto gap-1.5 rounded-md border-0 px-2 py-0.5 text-sm font-semibold tabular-nums";
const PUBLIC = `${BASE} bg-public text-public-foreground`;
const SEALED = `${BASE} bg-sealed font-mono font-medium text-white`;
const OPENED = `${BASE} bg-sealed-soft text-sealed ring-[1.5px] ring-sealed ring-inset`;

export function Value({ val, viewer, txHash, shown }: { val: Val; viewer: Viewer; txHash?: string; shown?: number }) {
  const amount = val.clear === undefined ? undefined : `${formatUnits(BigInt(val.clear), DECIMALS)} ${val.unit}`;
  if (val.readers === "everyone") {
    return <Badge className={PUBLIC}>{amount ?? `public ${val.unit}`}</Badge>;
  }
  const readable = canRead(val, viewer, shown);
  if (readable && amount) {
    return (
      <Badge className={OPENED} title="Encrypted on-chain. Decrypted for this viewer.">
        <LockOpen aria-hidden="true" />
        {amount}
      </Badge>
    );
  }
  const handle = val.handle ? short(val.handle) : `encrypted ${val.unit}`;
  const title = readable
    ? "This viewer is on the access list and can decrypt this."
    : "This viewer is not on the access list. This handle is all they can see.";
  return (
    <Badge className={SEALED} title={title}>
      <Lock aria-hidden="true" />
      {txHash ? (
        <a className="underline" href={txUrl(txHash)} target="_blank" rel="noreferrer">
          {handle}
        </a>
      ) : (
        handle
      )}
    </Badge>
  );
}

export function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-8 gap-y-2 text-sm text-muted-foreground">
      <li className="flex items-center gap-2">
        <Badge className={PUBLIC}>Amount</Badge> Public: anyone reading the chain sees it.
      </li>
      <li className="flex items-center gap-2">
        <Badge className={SEALED}>
          <Lock aria-hidden="true" />
          0x… handle
        </Badge>
        Encrypted: the chain holds only this handle.
      </li>
      <li className="flex items-center gap-2">
        <Badge className={OPENED}>
          <LockOpen aria-hidden="true" />
          Amount
        </Badge>
        Encrypted, and decrypted for the current viewer.
      </li>
    </ul>
  );
}
