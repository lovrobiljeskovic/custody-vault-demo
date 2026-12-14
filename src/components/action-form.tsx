"use client";

import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Circle, LoaderCircle, Minus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { txUrl } from "@/config/contracts";
import { cn } from "@/lib/utils";
import { errorText } from "@/utils/format";

/** Report progress: `at(2)` starts step 2, `at(2, hash)` attaches its transaction. */
export type Progress = (index: number, txHash?: string) => void;

type Status = "todo" | "active" | "done" | "skipped" | "error";

const ICONS: Record<Status, ReactNode> = {
  todo: <Circle className="size-4 text-muted-foreground/50" />,
  active: <LoaderCircle className="size-4 animate-spin text-sealed motion-reduce:animate-none" />,
  done: <Check className="size-4 text-success" />,
  skipped: <Minus className="size-4 text-muted-foreground" />,
  error: <X className="size-4 text-destructive" />,
};
const NOTES: Partial<Record<Status, string>> = { active: "in progress", skipped: "not needed", error: "failed here" };

export function ActionForm(props: {
  title: string;
  hint: ReactNode;
  field: string;
  button: string;
  steps: string[];
  done: string;
  disabled?: string;
  defaultValue?: string;
  run: (input: string, at: Progress) => Promise<void>;
  retry?: { label: string; run: (at: Progress) => Promise<void> } | "" | false;
}) {
  const [typed, setTyped] = useState<string>();
  const input = typed ?? props.defaultValue ?? "";
  const [current, setCurrent] = useState(-1);
  const [visited, setVisited] = useState<Record<number, string | true>>({});
  const at: Progress = (index, txHash) => {
    setCurrent(index);
    setVisited((v) => ({ ...v, [index]: txHash ?? v[index] ?? true }));
  };
  const action = useMutation({
    mutationFn: (job: (at: Progress) => Promise<void>) => {
      // The job reports each step it actually performs; a step it never reports shows as "not needed".
      setVisited({});
      setCurrent(-1);
      return job(at);
    },
    onSuccess: () => props.defaultValue === undefined && setTyped(""),
  });
  const id = `field-${props.title.replace(/\W+/g, "-")}`;
  const started = !action.isIdle;

  const statusOf = (index: number): Status => {
    if (!started) return "todo";
    if (action.isSuccess) return visited[index] ? "done" : "skipped";
    if (index < current) return visited[index] ? "done" : "skipped";
    if (index === current) return action.isError ? "error" : "active";
    return "todo";
  };

  return (
    <form
      className="grid gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (input) action.mutate((at) => props.run(input, at));
      }}
    >
      <div>
        <h3 className="font-semibold">{props.title}</h3>
        <p className="text-sm text-muted-foreground">{props.hint}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Label className="sr-only" htmlFor={id}>
          {props.field}
        </Label>
        <Input id={id} className="min-w-40 flex-1 bg-card" value={input} placeholder={props.field} disabled={action.isPending} onChange={(e) => setTyped(e.target.value)} />
        <Button type="submit" disabled={action.isPending || Boolean(props.disabled) || !input}>
          {action.isPending ? "Working…" : (props.disabled ?? props.button)}
        </Button>
      </div>
      <ol className="grid gap-1.5 text-sm" aria-label={`Steps of ${props.title}`}>
        {props.steps.map((label, index) => {
          const status = statusOf(index);
          const tx = visited[index];
          return (
            <li key={label} className={cn("flex items-start gap-2", status === "todo" && "text-muted-foreground")}>
              <span className="mt-0.5 flex-none">{ICONS[status]}</span>
              <span>
                <span className={cn(status === "active" && "font-medium")}>
                  {index + 1}. {label}
                </span>
                {NOTES[status] && <span className="text-muted-foreground"> ({NOTES[status]})</span>}
                {typeof tx === "string" && (
                  <a className="ml-2 font-mono text-xs text-sealed underline" href={txUrl(tx)} target="_blank" rel="noreferrer">
                    {tx.slice(0, 10)}…
                  </a>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {action.error && (
        <p className="text-sm wrap-break-word text-destructive" role="alert">
          {errorText(action.error)}
        </p>
      )}
      {props.retry && !action.isPending && (
        <Button type="button" variant="outline" className="justify-self-start" onClick={() => props.retry && action.mutate(props.retry.run)}>
          {props.retry.label}
        </Button>
      )}
      {action.isSuccess && (
        <p className="text-sm text-success" role="status">
          {props.done}
        </p>
      )}
    </form>
  );
}
