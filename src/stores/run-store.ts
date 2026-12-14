import { toJson, type RunEntry } from "@/utils/recording";

const KEY = "custody-vault-run";
const EMPTY: RunEntry[] = [];
let cache: RunEntry[] | undefined;
const listeners = new Set<() => void>();

function load(): RunEntry[] {
  if (typeof window === "undefined") return EMPTY;
  if (!cache) {
    try {
      // A signature declined in the wallet was once recorded as a refused read. It is not one, so drop it.
      cache = (JSON.parse(localStorage.getItem(KEY) ?? "[]") as RunEntry[]).filter(
        (e) => !(e.kind === "denied:read" && String(e.error).startsWith("SigningRejectedError")),
      );
    } catch {
      cache = [];
    }
  }
  return cache;
}

function save(next: RunEntry[]) {
  cache = next;
  try {
    localStorage.setItem(KEY, toJson(next));
  } catch {
    // Storage full or blocked: the run then lasts until the page reloads.
  }
  listeners.forEach((l) => l());
}

export const runStore = {
  role: "custody",
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: load,
  getServer: () => EMPTY,
  add(kind: string, data: Record<string, unknown> = {}) {
    // Through JSON first, so bigints are already strings in memory as they will be after a reload.
    const entry = JSON.parse(toJson({ at: new Date().toISOString(), role: runStore.role, kind, ...data })) as RunEntry;
    save([...load(), entry]);
  },
  clear: () => save([]),
  merge(entries: RunEntry[]) {
    const have = new Set(load().map((e) => toJson(e)));
    save([...load(), ...entries.filter((e) => !have.has(toJson(e)))]);
  },
};
