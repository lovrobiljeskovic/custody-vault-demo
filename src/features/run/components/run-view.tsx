import type { Viewer } from "@/utils/visibility";
import type { Run } from "../utils/steps";
import { BatchDiagram } from "./batch-diagram";
import { Timeline } from "./timeline";

export function RunView({ run, viewer, upTo }: { run: Run; viewer: Viewer; upTo?: number }) {
  const shown = upTo ?? run.steps.length;
  return (
    <div className="grid grid-cols-1 gap-6">
      {run.batch && (
        <BatchDiagram
          batch={run.batch}
          viewer={viewer}
          shown={shown}
          finalized={run.batch.finalizedAt !== undefined && run.batch.finalizedAt < shown}
        />
      )}
      <Timeline
        steps={run.steps.slice(0, shown)}
        viewer={viewer}
        current={upTo === undefined ? undefined : shown - 1}
      />
    </div>
  );
}
