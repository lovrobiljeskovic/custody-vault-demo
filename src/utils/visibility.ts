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

export function canRead(val: Val, viewer: Viewer, shown = Infinity): boolean {
  if (val.readers === "everyone") return true;
  if (!val.readers.includes(viewer)) return false;
  return viewer !== "auditor" || val.auditorFrom === undefined || shown > val.auditorFrom;
}
