import { and, eq, like, sql } from "drizzle-orm";
import { getDb } from "../../../db";
import { compromissos, classificacoes } from "../../../db/schema";
import {validContractRecords} from "../../../lib/contract-pdf";
import { bankSourceId, isBank, validateDue } from "../../../lib/finance";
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
    if(body.action==="settle-contract" && isBank(body.bank) && typeof body.key==="string" && /^[a-f0-9]{64}$/.test(body.key)) {
      await db.update(compromissos).set({paid:true}).where(and(eq(compromissos.owner,owner),
        eq(compromissos.bank,body.bank),like(compromissos.id,"pdf:"+body.bank+":"+body.key+":%")));
      return reply({ok:true});
    }
    if(body.action==="contract") {
      const rows=body.records;
      if(!validContractRecords(rows)) return reply({error:"Cronograma inválido."},400);
      // D1 executes the batch atomically. Ten rows fit within its parameter limit.
      const insert=(chunk:typeof rows)=>db.insert(compromissos).values(chunk.map(({id,bank,title,kind,date,cents,paid})=>
        ({owner,id,bank,title,kind,date,cents,paid}))).onConflictDoUpdate({
          target:[compromissos.owner,compromissos.id],set:{title:sql`excluded.title`,date:sql`excluded.date`,
            cents:sql`excluded.cents`,paid:sql`max(excluded.paid, compromissos.paid)`}});
      const first=insert(rows.slice(0,10)), more:typeof first[]=[];
      for(let index=10;index<rows.length;index+=10) more.push(insert(rows.slice(index,index+10)));
      const prefix=rows[0].id.slice(0,rows[0].id.lastIndexOf(":")+1);
      const existing=await db.select({id:compromissos.id}).from(compromissos).where(and(eq(compromissos.owner,owner),like(compromissos.id,prefix+"%")));
      if(existing.some(r=>Number(r.id.slice(prefix.length))>rows.length))
        return reply({error:"A agenda já contém mais parcelas para este contrato. Importe o cronograma completo."},409);
      await db.batch([first,...more]);
      return reply({ok:true});
    }
    if(["save","edit","import","link","confirm"].includes(String(body.action)) && validateDue(body.record)) {
      const {id,bank,title,kind,date,cents}=body.record;
      const fields={bank,title:title.trim(),kind,date,cents};
      if(body.action==="confirm") {
        if (!bankSourceId(id,bank)) return reply({error:"Vencimento bancário inválido."},400);
        await db.insert(compromissos).values({owner,id,...fields,paid:true})
          .onConflictDoUpdate({target:[compromissos.owner,compromissos.id],set:{paid:true}});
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
