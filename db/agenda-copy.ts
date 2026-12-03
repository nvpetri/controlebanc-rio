import { getDb } from ".";
import { classificacoes, compromissos } from "./schema";
import type { AgendaCopy } from "../lib/agenda-copy";

export async function addMissing(db: ReturnType<typeof getDb>, owner: string, copy: AgendaCopy) {
  const flags = Object.entries(copy.overrides);
  const batches = [];
  // D1 accepts at most 100 parameters per statement. Commit all rows together.
  for (let i=0; i<copy.due.length; i+=10) {
    const chunk = copy.due.slice(i,i+10).map(x=>({...x,owner}));
    batches.push(db.insert(compromissos).values(chunk).onConflictDoNothing());
  }
  for (let i=0; i<flags.length; i+=30) {
    const chunk = flags.slice(i,i+30).map(([id,internal])=>({owner,id,internal}));
    batches.push(db.insert(classificacoes).values(chunk).onConflictDoNothing());
  }
  if (batches.length) await db.batch([batches[0],...batches.slice(1)]);
}
