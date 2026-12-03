import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { getChatGPTUser } from "../../chatgpt-auth";
import { addMissing } from "../../../db/agenda-copy";
import { readAgendaCopy } from "../../../lib/agenda-copy";
import { getDb } from "../../../db";
import { integracoes } from "../../../db/schema";
import { setupKey, type HostedEnv } from "../../../db/integration";
import { validSettings } from "../../../lib/pluggy-settings";
import { seal } from "../../../lib/settings-crypto";
import { verifyCredentials } from "../../../lib/pluggy";

export const dynamic = "force-dynamic";
function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control":"private, no-store", "Vary":"Cookie" } });
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return reply({error:"Entre na sua conta de novo."},401);
  const key = setupKey(env as HostedEnv, user.email);
  if (!key) return reply({error:"Este acesso não permite alterar a integração."},403);
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("Origin") !== url.origin ||
    !request.headers.get("Content-Type")?.startsWith("application/json") ||
    request.headers.get("Sec-Fetch-Site") === "cross-site") {
    return reply({error:"Abra o endereço privado diretamente no navegador."},403);
  }
  const invalid = () => reply({error:"Revise o arquivo de configuração."},400);
  const limit = 3 * 1024 * 1024 + 128;
  if (Number(request.headers.get("Content-Length")) > limit) return invalid();
  let body: Record<string,unknown>;
  try {
    const raw = await request.text();
    if (raw.length > limit) return invalid();
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || (body.action !== "agenda-copy" && raw.length > 8192)) return invalid();
  } catch { return invalid(); }
  const owner = user.userId;
  if (body.action === "agenda-copy") {
    const copy = readAgendaCopy(body.copy);
    if (!copy) return reply({error:"Arquivo de agenda inválido."},400);
    try {
      await addMissing(getDb(),owner,copy);
      return reply({ok:true});
    } catch { return reply({error:"Não foi possível importar a agenda."},503); }
  }
  try {
    if (body.action === "remove") {
      await getDb().delete(integracoes).where(eq(integracoes.owner,owner));
      return reply({ok:true});
    }
    if (body.action !== "save" || !validSettings(body.settings)) return invalid();
    await verifyCredentials(body.settings);
    const sealed = await seal(body.settings, key, owner);
    await getDb().insert(integracoes).values({owner,sealed})
      .onConflictDoUpdate({target:integracoes.owner,set:{sealed}});
    return reply({ok:true});
  } catch {
    return reply({error:"Não foi possível alterar as conexões. Confira as credenciais e tente novamente."},503);
  }
}
