"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useConnect, useConnection, useDisconnect, useSwitchChain } from "wagmi";
import { injected } from "wagmi/connectors/injected";
import { Auditor } from "@/components/Auditor";
import { BatchDiagram } from "@/components/BatchDiagram";
import { Desk } from "@/components/Desk";
import { Timeline } from "@/components/Timeline";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Legend } from "@/components/Value";
import { runStore, toJson, type RunEntry } from "@/lib/recorder";
import { buildRun, depositStory, VIEWERS, type Run, type Viewer } from "@/lib/steps";
import { short } from "@/lib/utils";
import { SEPOLIA_ID } from "@/lib/vault";
import recording from "../../recording/run.json";

const recorded = buildRun(recording as RunEntry[]);
const recordedDeposit = buildRun(depositStory(recording as RunEntry[]));
const TABS = { replay: "Demo: recorded run", desk: "Client portal", audit: "Auditor view" } as const;

type Tab = keyof typeof TABS;
type Role = Exclude<Viewer, "public">;
const ROLES_KEY = "custody-vault-roles";
const savedRoles = () => JSON.parse(localStorage.getItem(ROLES_KEY) ?? "{}") as Record<string, Role>;
const ROLES: { value: Role; label: string }[] = [
  { value: "custody", label: "Custody" },
  { value: "auditor", label: "Auditor" },
  { value: "depositor2", label: "Other depositor" },
];

function RunView({ run, viewer, upTo }: { run: Run; viewer: Viewer; upTo?: number }) {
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

export default function Page() {
  const [viewer, setViewer] = useState<Viewer>("public");
  const [tab, setTab] = useState<Tab>("replay");
  const [upTo, setUpTo] = useState<number>();
  const [depositOnly, setDepositOnly] = useState(false);
  const [role, setRole] = useState<Role>("custody");
  const [erasing, setErasing] = useState(false);

  const { address, chainId } = useConnection();
  const connect = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const { mutate: switchChain } = useSwitchChain();

  // Each wallet keeps the role it was given, so switching accounts mid-run restores it.
  useEffect(() => {
    if (!address) return;
    const saved = savedRoles()[address.toLowerCase()] ?? "custody";
    setRole(saved);
    setViewer(saved);
  }, [address]);
  runStore.role = role;
  const chooseRole = (next: Role) => {
    setRole(next);
    setViewer(next);
    if (!address) return;
    localStorage.setItem(ROLES_KEY, JSON.stringify({ ...savedRoles(), [address.toLowerCase()]: next }));
  };

  const entries = useSyncExternalStore(runStore.subscribe, runStore.get, runStore.getServer);
  const live = useMemo(() => buildRun(entries), [entries]);
  const replayed = depositOnly ? recordedDeposit : recorded;
  const steps = replayed.steps.length;

  const download = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([toJson(entries)], { type: "application/json" }));
    link.download = "run.json";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <main className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-5 pt-10 pb-20">
      <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div>
          <h1 className="text-4xl leading-tight font-bold tracking-tight [font-stretch:85%]">
            Confidential yield for custody clients
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {address ? (
            <>
              <span className="text-sm text-muted-foreground">{short(address)} acts as</span>
              <Select items={ROLES} value={role} onValueChange={(next) => next && chooseRole(next as Role)}>
                <SelectTrigger aria-label="This wallet acts as" className="bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" onClick={() => disconnect({})}>
                Disconnect
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              disabled={connect.isPending}
              onClick={() => connect.mutate({ connector: injected() })}
            >
              {connect.isPending ? "Connecting…" : "Connect a wallet"}
            </Button>
          )}
        </div>
      </header>

      <Card>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold" id="view-as">
              View as
            </span>
            <ToggleGroup
              aria-labelledby="view-as"
              className="max-w-full flex-wrap"
              variant="outline"
              value={[viewer]}
              onValueChange={(next) => next[0] && setViewer(next[0] as Viewer)}
            >
              {(Object.keys(VIEWERS) as Viewer[]).map((v) => (
                <ToggleGroupItem
                  key={v}
                  value={v}
                  className="bg-card aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                >
                  {VIEWERS[v]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <Legend />
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={(next) => setTab(next as Tab)}>
        <TabsList variant="line" className="h-auto! max-w-full flex-wrap justify-start gap-x-4 gap-y-1">
          {(Object.keys(TABS) as Tab[]).map((t) => (
            <TabsTrigger key={t} value={t} className="h-8 flex-none text-base">
              {TABS[t]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {tab === "replay" ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold" id="replay-scope">
              Show
            </span>
            <ToggleGroup
              aria-labelledby="replay-scope"
              className="max-w-full flex-wrap"
              variant="outline"
              value={[depositOnly ? "deposit" : "all"]}
              onValueChange={(next) => {
                if (!next[0]) return;
                setDepositOnly(next[0] === "deposit");
                setUpTo(undefined);
              }}
            >
              {(
                [
                  ["all", `The whole run, ${recorded.steps.length} steps`],
                  ["deposit", `Only the deposit, ${recordedDeposit.steps.length} steps`],
                ] as const
              ).map(([value, label]) => (
                <ToggleGroupItem
                  key={value}
                  value={value}
                  className="bg-card aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                >
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" disabled={upTo === 1} onClick={() => setUpTo(Math.max(1, (upTo ?? steps) - 1))}>
                Previous step
              </Button>
              <span className="tabular-nums">
                Step {upTo ?? steps} of {steps}
              </span>
              <Button
                variant="outline"
                disabled={(upTo ?? steps) >= steps}
                onClick={() => setUpTo(Math.min(steps, (upTo ?? steps) + 1))}
              >
                Next step
              </Button>
              <Button variant="outline" onClick={() => setUpTo(upTo === undefined ? 1 : undefined)}>
                {upTo === undefined ? "Walk through from step 1" : "Show the whole run"}
              </Button>
            </div>
          </div>
          <RunView run={replayed} viewer={viewer} upTo={upTo} />
        </>
      ) : !address ? (
        <Alert>
          <AlertDescription>
            Connect a wallet on Sepolia to use this section. The demo needs none.
          </AlertDescription>
        </Alert>
      ) : chainId !== SEPOLIA_ID ? (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            This wallet is on another network.
            <Button onClick={() => switchChain({ chainId: SEPOLIA_ID })}>Switch to Sepolia</Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {tab === "audit" ? (
            <Auditor viewer={viewer} entries={entries} />
          ) : role === "auditor" ? (
            <Alert>
              <AlertDescription>
                This wallet acts as the auditor, which signs no transactions. Its work is in the &quot;Auditor
                view&quot; section.
              </AlertDescription>
            </Alert>
          ) : (
            <Desk account={address} viewer={viewer} entries={entries} />
          )}
          <section className="mt-4 grid grid-cols-1 gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">This session&apos;s run</h2>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={download}>
                  Export run.json
                </Button>
                <label className={buttonVariants({ variant: "outline" })}>
                  Import a recording
                  <input
                    type="file"
                    accept="application/json"
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (file) runStore.merge(JSON.parse(await file.text()) as RunEntry[]);
                      e.target.value = "";
                    }}
                  />
                </label>
                <Button
                  variant={erasing ? "destructive" : "outline"}
                  onBlur={() => setErasing(false)}
                  onClick={() => {
                    if (erasing) runStore.clear();
                    setErasing(!erasing);
                  }}
                >
                  {erasing ? "Click again to erase the run" : "Erase the run"}
                </Button>
              </div>
            </div>
            <RunView run={live} viewer={viewer} />
          </section>
        </>
      )}
    </main>
  );
}
