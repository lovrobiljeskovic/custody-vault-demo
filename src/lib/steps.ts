import type { RunEntry } from "./recorder.ts";
import { sameAddress, short } from "./utils.ts";
import { CONTRACT_NAMES } from "./vault.ts";

export type Viewer = "public" | "custody" | "auditor" | "depositor2";

export const VIEWERS: Record<Viewer, string> = {
  public: "Public",
  custody: "Custody",
  auditor: "Auditor",
  depositor2: "Other depositor",
};

export interface Val {
  label: string;
  unit: string;
  clear?: string;
  handle?: string;
  readers: "everyone" | Viewer[];
  delegator?: string;
  auditorFrom?: number;
}

export interface Step {
  key: string;
  at: string;
  title: string;
  sender: { who: string; address?: string };
  access: string;
  decrypt: string;
  /** The step's main transaction: the one that creates the values shown. */
  txHash?: string;
  /** Every transaction the step sent, in order. */
  txs: Tx[];
  values: Val[];
  role?: string;
}

export interface Tx {
  label: string;
  hash: string;
}

export interface Run {
  steps: Step[];
  batch?: {
    id: string;
    depositors: { role: Viewer; address: string; position: Val }[];
    total?: Val;
    finalizedAt?: number;
  };
}

export function canRead(val: Val, viewer: Viewer, shown = Infinity): boolean {
  if (val.readers === "everyone") return true;
  if (!val.readers.includes(viewer)) return false;
  return viewer !== "auditor" || val.auditorFrom === undefined || shown > val.auditorFrom;
}

const WHO: Record<string, string> = {
  custody: "Custody account",
  depositor2: "Other depositor",
  auditor: "Auditor",
};
const who = (role: string) => WHO[role] ?? role;
const str = (v: unknown) => (v === undefined || v === null ? undefined : String(v));
const lower = (v: unknown) => String(v).toLowerCase();

type BatchField = { batcher: string; batchId: string };
const batchKey = (b: BatchField) => `${lower(b.batcher)}:${b.batchId}`;

export function buildRun(input: readonly RunEntry[]): Run {
  const entries = [...input].sort((a, b) => a.at.localeCompare(b.at));

  const delegated = new Map<string, Set<string>>();
  for (const e of entries) {
    if (e.kind !== "delegation") continue;
    const set = delegated.get(e.role) ?? new Set();
    for (const c of e.contracts as string[]) set.add(lower(c));
    delegated.set(e.role, set);
  }
  const readers = (role: string, contract: unknown): Pick<Val, "readers" | "delegator"> =>
    delegated.get(role)?.has(lower(contract)) ? { readers: [role as Viewer, "auditor"], delegator: role } : { readers: [role as Viewer] };

  const direction = new Map<string, "deposit" | "redeem">();
  const positions = new Map<string, RunEntry>();
  for (const e of entries) {
    if (e.kind === "deposit" || e.kind === "redeem") direction.set(lower((e.batch as BatchField).batcher), e.kind);
    if (e.kind === "position") positions.set(`${e.role}:${batchKey(e.batch as BatchField)}`, e);
  }

  const submitted = new Map<string, string>();
  const delegatedOn = new Map<string, string>();
  const takeSubmitted = (role: string, type: string, label: string, main: unknown, mainLabel: string): Tx[] => {
    const id = `${role}:sdk:${type}:submitted`;
    const first = submitted.get(id);
    submitted.delete(id);
    return [...(first && first !== main ? [{ label, hash: first }] : []), { label: mainLabel, hash: String(main) }];
  };
  const lastRead = new Map<string, string>();

  const steps: (Omit<Step, "txs"> & { txs?: Tx[] })[] = [];
  const seen = new Set<string>();
  let batch: Run["batch"];
  let depositBatch: string | undefined;

  for (const e of entries) {
    const base = { at: e.at, key: `${e.kind}:${steps.length}` };
    switch (e.kind) {
      case "sdk:approveUnderlying:submitted":
      case "sdk:unwrap:submitted":
        submitted.set(`${e.role}:${e.kind}`, String(e.txHash));
        break;
      case "sdk:delegation:submitted":
        delegatedOn.set(String(e.txHash), lower(e.tokenAddress));
        break;
      case "tx:mint":
        steps.push({
          ...base,
          title: "Mint test USDC",
          sender: { who: who(e.role), address: str(e.from) },
          access: "None. USDC is a plain public token.",
          decrypt: "Everyone: nothing here is encrypted.",
          txHash: str(e.txHash),
          values: [{ label: "Minted", unit: "USDC", clear: str(e.amount), readers: "everyone" }],
        });
        break;
      case "tx:shield":
        steps.push({
          ...base,
          title: "Shield USDC into cUSDC",
          sender: { who: who(e.role), address: str(e.from) },
          access: "The cUSDC contract grants the new encrypted balance to the holder and to itself.",
          decrypt: "The shielded amount is public. Only the holder can read the resulting balance.",
          txHash: str(e.txHash),
          txs: takeSubmitted(e.role, "approveUnderlying", "Approve", e.txHash, "Wrap"),
          values: [{ label: "Shielded", unit: "USDC", clear: str(e.amount), readers: "everyone" }],
        });
        break;
      case "deposit":
      case "redeem": {
        const b = e.batch as BatchField;
        const isDeposit = e.kind === "deposit";
        const unit = isDeposit ? "cUSDC" : "cShare";
        const pos = positions.get(`${e.role}:${batchKey(b)}`);
        const position: Val = {
          label: `${who(e.role)}'s ${isDeposit ? "deposit" : "redemption"}`,
          unit,
          clear: str(pos?.clear ?? e.amount),
          handle: str(pos?.handle),
          ...readers(e.role, b.batcher),
        };
        steps.push({
          ...base,
          key: `encrypt:${steps.length}`,
          title: `Encrypt the ${isDeposit ? "deposit" : "redemption"} amount`,
          sender: { who: "Nobody: this happens off-chain, in the app" },
          access: "None yet. The proof binds the ciphertext to this user and this token contract.",
          decrypt: "Nobody else. The amount never leaves the device in the clear.",
          values: [],
        });
        steps.push({
          ...base,
          title: `Join ${isDeposit ? "deposit" : "redeem"} batch #${b.batchId}`,
          sender: { who: who(e.role), address: str(e.from) },
          access: "The batcher grants the position to the user and to itself, and the batch total to itself only.",
          decrypt: "The user reads their own position. Nobody can read the total.",
          txHash: str((e.txHashes as string[]).at(-1)),
          values: [position],
        });
        if (isDeposit) {
          if (depositBatch !== batchKey(b)) {
            depositBatch = batchKey(b);
            batch = { id: b.batchId, depositors: [] };
          }
          batch!.depositors.push({ role: e.role as Viewer, address: String(e.from), position });
        }
        break;
      }
      case "batch:tx": {
        const b = e.batch as BatchField;
        const id = `${e.event}:${e.txHash}:${e.event === "claimed" ? lower(e.account) : ""}`;
        if (seen.has(id)) break;
        seen.add(id);
        const isDeposit = direction.get(lower(b.batcher)) !== "redeem";
        const sender = { who: "Keeper (anyone may send this)", address: str(e.from) };
        if (e.event === "dispatched") {
          steps.push({
            ...base,
            title: `Batch #${b.batchId} dispatched`,
            sender,
            access: "The batch total is marked publicly decryptable.",
            decrypt: "Anyone can read the total, once the KMS has answered. Positions stay private.",
            txHash: str(e.txHash),
            values: [],
          });
        } else if (e.event === "finalized") {
          const total: Val = {
            label: "Batch total",
            unit: isDeposit ? "USDC" : "USDC paid out",
            clear: str(e.assets),
            readers: "everyone",
          };
          steps.push({
            ...base,
            title: `Batch #${b.batchId} finalized`,
            sender,
            access: "None. The total and the exchange rate are now plain numbers, checked against KMS signatures.",
            decrypt: "Everyone sees the total and the rate.",
            txHash: str(e.txHash),
            values: [total],
          });
          if (isDeposit && batch && depositBatch === batchKey(b)) {
            batch.total = total;
            batch.finalizedAt = steps.length - 1;
          }
        } else if (e.event === "claimed") {
          const token = isDeposit ? "cShare" : "cUSDC";
          const role = entries.find((x) => (x.kind === "deposit" || x.kind === "redeem") && sameAddress(x.from, e.account))?.role ?? "custody";
          steps.push({
            ...base,
            title: `${token} paid to ${who(role).toLowerCase()}`,
            sender,
            access: `The ${token} contract grants the new balance to the user. The keeper is not on the list.`,
            decrypt: "The user only.",
            txHash: str(e.txHash),
            values: [{ label: "Paid", unit: token, handle: str(e.handle), readers: [role as Viewer] }],
          });
        } else {
          steps.push({
            ...base,
            title: `Batch #${b.batchId} cancelled`,
            sender,
            access: "None.",
            decrypt: "Each depositor can take their amount back with their own transaction.",
            txHash: str(e.txHash),
            values: [],
          });
        }
        break;
      }
      case "shares":
      case "balance": {
        const unit = e.kind === "shares" ? "cShare" : String(e.unit ?? "cUSDC");
        const read = `${lower(e.account)}:${lower(e.contract)}`;
        if (e.handle && lastRead.get(read) === e.handle) break;
        lastRead.set(read, String(e.handle));
        steps.push({
          ...base,
          title: `${who(e.role)} decrypts its ${unit} balance`,
          sender: { who: "Nobody: a signed permit, no transaction" },
          access: "None. The permit only proves who is asking.",
          decrypt: "The KMS re-encrypts the value to a key held by this user, after checking the access list.",
          values: [{ label: "Balance", unit, clear: str(e.clear), handle: str(e.handle), ...readers(e.role, e.contract) }],
        });
        break;
      }
      case "delegation":
        steps.push({
          ...base,
          role: e.role,
          title: "Delegate read access to the auditor",
          sender: { who: who(e.role), address: str(e.from) },
          access: "The ACL contract records that the auditor may decrypt this account's values on the named contracts.",
          decrypt: "The auditor as well, until the delegation expires or is revoked. No signing power is given.",
          txHash: str((e.txHashes as string[]).at(-1)),
          txs: (e.txHashes as string[]).map((hash) => {
            const contract = delegatedOn.get(hash);
            return { label: contract ? (CONTRACT_NAMES[contract] ?? short(contract)) : "Delegation", hash };
          }),
          values: [],
        });
        break;
      case "delegated:read":
        steps.push({
          ...base,
          title: `Auditor reads the custody ${String(e.label)}`,
          sender: { who: "Nobody: the auditor signs its own permit" },
          access: "None. The delegation was recorded earlier.",
          decrypt: "The auditor, through the delegation.",
          values: [{ label: String(e.label), unit: String(e.unit), clear: str(e.clear), handle: str(e.handle), ...readers("custody", e.contract) }],
        });
        break;
      case "denied:read":
        steps.push({
          ...base,
          title: `${who(e.role)} tries to read the custody ${String(e.label)} and is refused`,
          sender: { who: "Nobody: a signed permit, no transaction" },
          access: "None. This account was never granted access.",
          decrypt: `Refused: ${String(e.error)}`,
          values: [{ label: String(e.label), unit: String(e.unit), handle: str(e.handle), ...readers("custody", e.contract) }],
        });
        break;
      case "tx:unshield":
        steps.push({
          ...base,
          title: "Unshield cUSDC back to USDC",
          sender: { who: who(e.role), address: str(e.from) },
          access: "The cUSDC contract marks the amount publicly decryptable.",
          decrypt: "Everyone: leaving the confidential token makes the amount public.",
          txHash: str(e.txHash),
          txs: takeSubmitted(e.role, "unwrap", "Unwrap request", e.txHash, "Finalize"),
          values: [{ label: "Unshielded", unit: "USDC", clear: str(e.amount), readers: "everyone" }],
        });
        break;
    }
  }

  const delegatedAt = new Map<string, number>();
  steps.forEach((step, index) => {
    if (step.key.startsWith("delegation:") && !delegatedAt.has(step.role!)) delegatedAt.set(step.role!, index);
  });
  for (const val of steps.flatMap((step) => step.values)) {
    if (val.delegator) val.auditorFrom = delegatedAt.get(val.delegator);
  }
  return {
    steps: steps.map((step) => ({ ...step, txs: step.txs ?? (step.txHash ? [{ label: "View transaction", hash: step.txHash }] : []) })),
    batch,
  };
}

export function depositStory(entries: readonly RunEntry[]): RunEntry[] {
  const firstAt = (match: (e: RunEntry) => boolean) => entries.filter(match).map((e) => e.at).sort()[0];
  const redeemAt = firstAt((e) => e.kind === "redeem");
  const paidAt = firstAt((e) => e.kind === "batch:tx" && e.event === "claimed");
  return entries.filter((e) => {
    if (redeemAt && e.at >= redeemAt) return false;
    if (e.kind === "balance") return false;
    if (e.kind === "shares") return e.role === "custody" && paidAt !== undefined && e.at > paidAt;
    if (e.role !== "custody") return ["sdk:approveUnderlying:submitted", "tx:shield", "deposit", "position", "delegated:read", "denied:read"].includes(e.kind);
    return true;
  });
}
