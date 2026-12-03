import { eq } from "drizzle-orm";
import { getDb } from ".";
import { integracoes } from "./schema";
import { ownsIntegration, type FinanceEnv } from "../lib/pluggy";
import { unseal } from "../lib/settings-crypto";

export type HostedEnv = FinanceEnv & { FINANCE_SETTINGS_KEY?: string };

// Explicit server credentials always win. The local setup needs no extra database or key.
export function setupKey(env: HostedEnv, email: string): string | undefined {
  if (!ownsIntegration(env, email) || env.PLUGGY_CLIENT_SECRET || env.PLUGGY_CLIENT_ID) return;
  return env.FINANCE_SETTINGS_KEY;
}

export async function loadSettings(env: HostedEnv, user: { email: string; userId: string }): Promise<FinanceEnv> {
  const key = setupKey(env, user.email);
  if (!key) return env;
  const [row] = await getDb().select().from(integracoes).where(eq(integracoes.owner,user.userId));
  if (!row) return {};
  const values = await unseal(row.sealed, key, user.userId);
  return { ...values, FINANCE_OWNER_EMAIL: env.FINANCE_OWNER_EMAIL };
}
