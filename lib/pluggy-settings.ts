import { bankIds, type Bank } from "./finance";
import type { FinanceEnv } from "./pluggy";

export type Settings = Omit<FinanceEnv, "FINANCE_OWNER_EMAIL">;

function fields(bank: Bank) {
  const name = bank.toUpperCase() as Uppercase<Bank>;
  return [`PLUGGY_${name}_ITEM_ID`, `PLUGGY_${name}_LOANS_ITEM_ID`] as const;
}
const credentials = ["PLUGGY_CLIENT_ID", "PLUGGY_CLIENT_SECRET"] as const;
const permitted = new Set<string>([...credentials, ...bankIds.flatMap(fields)]);
const itemId = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export const configLimit = 64 * 1024;

export function connectedBanks(settings: Settings) {
  return bankIds.filter(bank => fields(bank).some(field => settings[field]));
}

export function validSettings(raw: unknown): raw is Settings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  if (!credentials.every(k => Object.hasOwn(raw, k))) return false;
  if (!Object.entries(raw).every(([k,v]) => permitted.has(k) && typeof v === "string"
    && (k.endsWith("_ITEM_ID") ? itemId.test(v) : /^[!-~]{1,512}$/.test(v)))) return false;
  const settings = raw as Settings;
  const seen = new Set<string>();
  for (const bank of bankIds) {
    for (const id of new Set(fields(bank).map(k => settings[k]?.toLowerCase()))) {
      if (!id) continue;
      if (seen.has(id)) return false;
      seen.add(id);
    }
  }
  return seen.size > 0;
}

// Read only the named variables. No interpolation or evaluation of shell commands.
export function parseLocalSettings(file: string): Settings | null {
  if (file.length > configLimit) return null;
  const values: Record<string,string> = {};
  for (const line of file.split(/\r?\n/)) {
    const assignment = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!assignment || !permitted.has(assignment[1])) continue;
    const [,field,raw] = assignment;
    const match = /^(?:"([^"]*)"|'([^']*)'|([^#'"\s]*))\s*(?:#.*)?$/.exec(raw);
    if (!match || Object.hasOwn(values, field)) return null;
    const value = (match[1] ?? match[2] ?? match[3]).trim();
    if (value) values[field] = value;
  }
  return validSettings(values) ? values : null;
}
