import { type Due, validateDue } from "./finance";

export type AgendaCopy = { due: Due[]; overrides: Record<string, boolean> };

// Allow the same format as GET /api/carteira, including older Windows installs.
// Keep only user-managed values. No credentials, statements, PDFs or owner IDs.
export function readAgendaCopy(data: unknown): AgendaCopy | null {
  if (!data || typeof data !== "object") return null;
  const {due, overrides} = data as Record<string,unknown>;
  if (!Array.isArray(due) || due.length > 2000 || !due.every(validateDue) ||
      !overrides || typeof overrides !== "object" || Array.isArray(overrides)) return null;
  const flags = Object.entries(overrides);
  if (flags.length > 2500 || (!flags.length && !due.length) ||
    new Set(due.map(row => row.id)).size !== due.length ||
    flags.some(([id,flag]) => id.length < 2 || id.length > 220 || typeof flag !== "boolean")) return null;
  return {
    due: due.map(({id,bank,kind,date,cents,title,paid})=>({id,bank,kind,date,cents,title:title.trim(),paid})),
    overrides: Object.fromEntries(flags),
  };
}
