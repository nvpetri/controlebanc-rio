import { and, eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { compromissos, classificacoes } from "../../../db/schema";
import { bankSourceId, validateDue } from "../../../lib/finance";
import { getChatGPTUser } from "../../chatgpt-auth";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store","Vary":"Cookie"}});
export async function GET() {
  const user=await getChatGPTUser();
  if(!user) return reply({error:"Entre na sua conta para consultar a agenda."},401);
  try {
    const db=getDb();
    const [rows,flags]=await Promise.all([
      db.select().from(compromissos).where(eq(compromissos.owner,user.userId)),
      db.select().from(classificacoes).where(eq(classificacoes.owner,user.userId)),
    ]);
    return reply({due:rows.map(({owner,...record})=>record),overrides:Object.fromEntries(flags.map(r=>[r.id,r.internal]))});
  } catch {return reply({error:"Sua agenda está indisponível. Tente novamente."},503);}
}
export async function POST(request:Request) {
  const user=await getChatGPTUser();
  if(!user) return reply({error:"Entre na sua conta para salvar."},401);
  if(!request.headers.get("Content-Type")?.startsWith("application/json") || request.headers.get("Sec-Fetch-Site")==="cross-site") return reply({error:"Requisição inválida."},403);
  let raw:unknown;
  try{raw=await request.json();}catch{return reply({error:"Dados inválidos."},400);}
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return reply({error:"Dados inválidos."},400);
  const body=raw as Record<string,unknown>;
  const owner=user.userId;
  try {
    const db=getDb();
    if(["save","edit","import","link","settle"].includes(String(body.action)) && validateDue(body.record)) {
      const {id,bank,title,kind,date,cents}=body.record;
      const fields={bank,title:title.trim(),kind,date,cents};
      if(body.action==="settle") {
        if(!bankSourceId(id,bank) || !body.record.paid) return reply({error:"Vencimento bancário inválido."},400);
        await db.insert(compromissos).values({owner,id,...fields,paid:true}).onConflictDoUpdate({
          target:[compromissos.owner,compromissos.id],set:{paid:true}
        });
        return reply({ok:true});
      }
      if(body.action==="link") {
        const target=body.target;
        if(typeof target!=="string" || target.includes(":") || !bankSourceId(id,bank)) return reply({error:"Vínculo inválido."},400);
        try {
          const result=await db.update(compromissos).set({id}).where(and(eq(compromissos.owner,owner),
            eq(compromissos.id,target),eq(compromissos.bank,bank),eq(compromissos.paid,false))).returning({id:compromissos.id});
          if(!result.length) return reply({error:"O vencimento mudou. Consulte novamente."},409);
        } catch {return reply({error:"Não foi possível vincular. Atualize a agenda e confira o compromisso."},409);}
        return reply({ok:true});
      }
      if(body.action==="import") {
        const inserted=await db.insert(compromissos).values({owner,id,...fields,paid:false}).onConflictDoNothing().returning({id:compromissos.id});
        if(!inserted.length) return reply({error:"Este compromisso já está na agenda. Atualize o painel."},409);
        return reply({ok:true});
      }
      if(body.action==="edit") {
        const changed=await db.update(compromissos).set(fields).where(and(eq(compromissos.owner,owner),eq(compromissos.id,id))).returning({id:compromissos.id});
        if(!changed.length) return reply({error:"O vencimento mudou. Atualize o painel."},409);
        return reply({ok:true});
      }
      await db.insert(compromissos).values({owner,id,...fields,paid:false}).onConflictDoUpdate({target:[compromissos.owner,compromissos.id],set:fields});
    } else if(body.action==="paid" && typeof body.id==="string" && typeof body.paid==="boolean") {
      const res=await db.update(compromissos).set({paid:body.paid}).where(and(eq(compromissos.owner,owner),eq(compromissos.id,body.id))).returning({id:compromissos.id});
      if(!res.length) return reply({error:"Vencimento não encontrado."},404);
    } else if(body.action==="transfer" && typeof body.id==="string" && body.id.length>1 && body.id.length<=220 && typeof body.internal==="boolean") {
      await db.insert(classificacoes).values({owner,id:body.id,internal:body.internal}).onConflictDoUpdate({target:[classificacoes.owner,classificacoes.id],set:{internal:body.internal}});
    } else return reply({error:"Confira o valor, a data e a descrição."},400);
    return reply({ok:true});
  } catch {return reply({error:"A alteração não foi salva. Tente novamente."},503);}
}
