import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Step } from "@/features/run/utils/steps";
import type { Viewer } from "@/utils/visibility";
import { addressUrl, txUrl } from "@/config/contracts";
import { cn } from "@/lib/utils";
import { short } from "@/utils/format";
import { Value } from "@/components/value";

const LINK = "block font-mono text-xs text-sealed underline";

export function Timeline({ steps, viewer, current }: { steps: Step[]; viewer: Viewer; current?: number }) {
  if (steps.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing recorded yet. Each action in the portal adds a step here.</p>;
  }
  return (
    <div className="rounded-lg border bg-card">
      <Table className="whitespace-normal">
        <TableHeader>
          <TableRow>
            <TableHead className="w-10" />
            <TableHead className="min-w-56">Step</TableHead>
            <TableHead className="min-w-40">Sent by</TableHead>
            <TableHead className="min-w-52">Access granted</TableHead>
            <TableHead className="min-w-52">Who can decrypt</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {steps.map((step, index) => (
            <TableRow key={step.key} className={cn("align-top", index === current && "shadow-[inset_4px_0_0_var(--sealed)]")}>
              <TableCell className="font-bold text-muted-foreground tabular-nums">{index + 1}</TableCell>
              <TableCell className="whitespace-normal">
                <div className="grid justify-items-start gap-1.5">
                <span className="font-semibold">{step.title}</span>
                {/* UTC, as Etherscan shows it, and the same on the server and in the browser. */}
                <span className="text-xs text-muted-foreground tabular-nums">{step.at.slice(11, 19)} UTC</span>
                {step.values.map((val) => (
                  <span key={val.label}>
                    {val.label}: <Value val={val} viewer={viewer} txHash={step.txHash} shown={steps.length} />
                  </span>
                ))}
                {step.txs.map((tx, n) => (
                  <a key={tx.hash} className={LINK} href={txUrl(tx.hash)} target="_blank" rel="noreferrer">
                    {step.txs.length > 1 && `Transaction ${n + 1} of ${step.txs.length}, `}
                    {tx.label} {short(tx.hash)}
                  </a>
                ))}
                </div>
              </TableCell>
              <TableCell className="whitespace-normal">
                {step.sender.who}
                {step.sender.address && (
                  <a className={cn(LINK, "mt-1")} href={addressUrl(step.sender.address)} target="_blank" rel="noreferrer">
                    {short(step.sender.address)}
                  </a>
                )}
              </TableCell>
              <TableCell className="whitespace-normal">{step.access}</TableCell>
              <TableCell className="whitespace-normal">{step.decrypt}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
