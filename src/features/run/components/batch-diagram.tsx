import { ArrowDown, ArrowRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { VIEWERS, type Val, type Viewer } from "@/utils/visibility";
import { type Run } from "@/features/run/utils/steps";
import { cn } from "@/lib/utils";
import { short } from "@/utils/format";
import { Value } from "@/components/value";

const BOX = "grid flex-1 justify-items-start gap-1 rounded-lg border bg-background px-4 py-3";

function Arrow() {
  return (
    <>
      <ArrowRight className="mx-2 hidden size-6 flex-none md:block" aria-hidden="true" />
      <ArrowDown className="mx-auto my-1 size-6 flex-none md:hidden" aria-hidden="true" />
    </>
  );
}

export function BatchDiagram(props: { batch: NonNullable<Run["batch"]>; viewer: Viewer; finalized: boolean; shown?: number }) {
  const { batch, viewer, finalized, shown } = props;
  const sealedTotal: Val = { label: "Batch total", unit: "cUSDC", readers: [] };
  // A total that differs from the one recorded deposit means other depositors joined from elsewhere.
  const unrecorded = batch.depositors.length === 1 && finalized && batch.total !== undefined && batch.total.clear !== batch.depositors[0]!.position.clear;
  return (
    <Card>
      <CardContent className="grid gap-4">
        <div className="flex flex-col md:flex-row md:items-center">
          <ul className="grid flex-1 gap-3">
            {batch.depositors.map((d) => (
              <li key={d.address} className={BOX}>
                <strong>{VIEWERS[d.role] ?? d.role}</strong>
                <span className="text-sm text-muted-foreground">{short(d.address)}, a public address</span>
                <Value val={d.position} viewer={viewer} shown={shown} />
              </li>
            ))}
          </ul>
          <Arrow />
          <div className={cn(BOX, "border-2 border-sealed bg-card")}>
            <strong>Batch #{batch.id}</strong>
            <span className="text-sm text-muted-foreground">
              {finalized ? "finalized: the total is revealed" : "open: the total is still encrypted"}
            </span>
            <Value val={finalized && batch.total ? batch.total : sealedTotal} viewer={viewer} />
          </div>
          <Arrow />
          <div className={BOX}>
            <strong>Public vault</strong>
            <span className="text-sm text-muted-foreground">ERC-4626, takes plain amounts only</span>
          </div>
        </div>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {unrecorded
            ? "Only one depositor is in this recording, but the public total is not their deposit, so others joined the same batch. Import their recording to show them here."
            : batch.depositors.length === 1
            ? "This batch has a single depositor, so once the total is revealed it equals their deposit. Batching only hides amounts when several depositors share a batch."
            : "The vault only ever learns the total. With several depositors in the batch, the total does not reveal any single deposit."}
        </p>
      </CardContent>
    </Card>
  );
}
