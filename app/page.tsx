import { env } from "cloudflare:workers";
import Dashboard from "./dashboard";
import { localDay } from "../lib/finance";
import { setupKey, type HostedEnv } from "../db/integration";
import { getChatGPTUser } from "./chatgpt-auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getChatGPTUser();
  const ownerSetup = !!(user && setupKey(env as HostedEnv, user.email));
  return <Dashboard today={localDay()} ownerSetup={ownerSetup} />;
}
