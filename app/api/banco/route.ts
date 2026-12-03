import { env } from "cloudflare:workers";
import { loadSettings, type HostedEnv } from "../../../db/integration";
import { getChatGPTUser } from "../../chatgpt-auth";
import { emptyBank, isBank } from "../../../lib/finance";
import { hasCredentials, itemFor, loanItemFor, ownsIntegration, readBank, type FinanceEnv } from "../../../lib/pluggy";

export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store","Vary":"Cookie"}});
export async function GET(request:Request) {
  const user=await getChatGPTUser();
  if(!user) return reply({error:"Entre no aplicativo para abrir suas contas."},401);
  const params=new URL(request.url).searchParams;
  const bank=params.get("bank"), month=params.get("month")??"";
  if(!isBank(bank) || !/^(20\d{2})-(0[1-9]|1[0-2])$/.test(month)) return reply({error:"Banco ou mês inválido."},400);
  let config: FinanceEnv;
  try { config=await loadSettings(env as HostedEnv,user); }
  catch {return reply(emptyBank(bank,"error",["Não foi possível ler as conexões salvas. Tente novamente."]));}
  if(!hasCredentials(config) || (!itemFor(config,bank) && !loanItemFor(config,bank))) return reply(emptyBank(bank));
  if(!ownsIntegration(config,user.email)) return reply(emptyBank(bank,"error",["A integração pessoal ainda não está habilitada para este acesso."]));
  return reply(await readBank(config,bank,month));
}
