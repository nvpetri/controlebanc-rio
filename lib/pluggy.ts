import { banks, emptyBank, moveMonth, validDate, type Bank, type BankData, type Tx } from "./finance";

export type FinanceEnv = {
  FINANCE_OWNER_EMAIL?: string;
  PLUGGY_CLIENT_ID?: string;
  PLUGGY_CLIENT_SECRET?: string;
  PLUGGY_INFINITEPAY_ITEM_ID?: string;
  PLUGGY_ITAU_ITEM_ID?: string;
  PLUGGY_NUBANK_ITEM_ID?: string;
  PLUGGY_PICPAY_ITEM_ID?: string;
  PLUGGY_MERCADOPAGO_ITEM_ID?: string;
};
const itemNames = {infinitepay:"PLUGGY_INFINITEPAY_ITEM_ID",itau:"PLUGGY_ITAU_ITEM_ID",nubank:"PLUGGY_NUBANK_ITEM_ID",picpay:"PLUGGY_PICPAY_ITEM_ID",mercadopago:"PLUGGY_MERCADOPAGO_ITEM_ID"} as const;
type AccountRow = {id:string;type:string;subtype:string;currencyCode:string;balance:number|null;name:string;number?:string;creditData?:{creditLimit?:number;availableCreditLimit?:number;balanceDueDate?:string}};
type TransactionRow = {id:string;description?:string;date:string;currencyCode?:string;amount:number;type:string;status:string;category?:string;creditCardMetadata?:{installmentNumber?:number;totalInstallments?:number;billId?:string};paymentData?:{referenceNumber?:string;payer?:Person;receiver?:Person}};
type Person = {documentNumber?:{type?:string;value?:string}};
type BillRow = {id:string;dueDate:string;totalAmount:number;totalAmountCurrencyCode:string};
type LoanRow = {id:string;productName?:string;currencyCode:string;payments?:{contractOutstandingBalance?:number};installments?:{dueInstallments?:number;balloonPayments?:{dueDate?:string;amount?:{value?:number;currencyCode?:string}}[]};dueDate?:string};
type Page<T> = {results:T[];page?:number;totalPages?:number;next?:string|null};
export function itemFor(env:FinanceEnv, bank:Bank) {return env[itemNames[bank]]?.trim();}
export function hasCredentials(env:FinanceEnv) {return Boolean(env.PLUGGY_CLIENT_ID && env.PLUGGY_CLIENT_SECRET);}
export function ownsIntegration(env:FinanceEnv,email:string) {
  return Boolean(env.FINANCE_OWNER_EMAIL?.trim()) && env.FINANCE_OWNER_EMAIL!.trim().toLowerCase() === email.trim().toLowerCase();
}
class ProviderError extends Error {
  constructor(readonly status: number) {super("Falha na consulta ao provedor");}
}
const origin = "https://api.pluggy.ai";
export function asCents(value: unknown): number|null {
  if(typeof value !== "number" || !Number.isFinite(value)) return null;
  const cents=Math.sign(value)*Math.round((Math.abs(value)+Number.EPSILON)*100);
  return Number.isSafeInteger(cents) ? cents : null;
}
function calendarDate(raw: unknown): string | null {
  if(typeof raw!=="string") return null;
  const day=raw.slice(0,10);
  return validDate(day)?day:null;
}
function sameOwner(a?:Person,b?:Person) {
  const doc=(p?:Person) => {
    const value=p?.documentNumber?.value ?? "";
    if(!/^[\d./\s-]+$/.test(value)) return "";
    const raw=value.replace(/\D/g,"");
    const type=p?.documentNumber?.type;
    return ((type==="CPF" && raw.length===11)||(type==="CNPJ" && raw.length===14)) ? raw : "";
  };
  const left=doc(a);
  return !!left && left===doc(b);
}
export function normalizeTx(t:TransactionRow, bank:Bank, account: AccountRow):Tx|null {
  const currency=t.currencyCode??account.currencyCode;
  const day=calendarDate(t.date);
  const raw=asCents(t.amount);
  if(!day || !t.id || raw===null || currency!=="BRL") return null;
  const card=account.type==="CREDIT";
  const cents=t.type==="DEBIT" ? -Math.abs(raw) : t.type==="CREDIT" ? Math.abs(raw) : card ? -raw : raw;
  const p=t.paymentData;
  const ownCategory=/same person|mesma pessoa|mesma titularidade/i.test(t.category??"");
  const meta=card?t.creditCardMetadata:undefined;
  const number=meta?.installmentNumber, total=meta?.totalInstallments;
  const installment=typeof number==="number" && typeof total==="number" && Number.isSafeInteger(number) && Number.isSafeInteger(total) && number>=1 && number<=total && total>1 && cents<0 ? {number,total} : undefined;
  return {cardId:card?account.id:undefined,installment,billId:meta?.billId?bank+":bill:"+meta.billId:undefined,id:bank+":"+account.id+":"+t.id,bank,title:t.description?.trim()||"Movimentação",date:day,cents,
    rail:card?"card":"bank",scheduled:!card && t.status==="PENDING",pending:t.status!=="POSTED",internal:!card && (sameOwner(p?.payer,p?.receiver)||ownCategory),
    ref:p?.referenceNumber && p.referenceNumber.length>=12 ? p.referenceNumber : undefined};
}
async function auth(env:FinanceEnv, transport:typeof fetch) {
  const r=await transport(origin+"/auth",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({clientId:env.PLUGGY_CLIENT_ID,clientSecret:env.PLUGGY_CLIENT_SECRET}),signal:AbortSignal.timeout(12000)});
  if(!r.ok) throw new ProviderError(r.status);
  const result=await r.json() as {apiKey?:string};
  if(!result.apiKey) throw new ProviderError(502);
  return result.apiKey;
}
export async function readBank(env:FinanceEnv, bank:Bank, month:string, transport:typeof fetch=fetch):Promise<BankData> {
  const itemId=itemFor(env,bank);
  if(!itemId || !hasCredentials(env)) return emptyBank(bank);
  const data=emptyBank(bank,"ok");
  const notes=new Set<string>();
  try {
    const key=await auth(env,transport);
    async function get<T>(path:string, params:Record<string,string>={}):Promise<T> {
      const url=new URL(path,origin); url.search=new URLSearchParams(params).toString();
      const r=await transport(url,{headers:{"X-API-KEY":key,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
      if(!r.ok) throw new ProviderError(r.status);
      return await r.json() as T;
    }
    async function list<T>(path:string,params:Record<string,string>) {
      const seen=new Set<string>();
      const rows:T[]=[];
      let page=1;
      let cursor="";
      for(;;) {
        const query={...params};
        if(cursor) query.after=cursor;
        if(page>1 && !cursor) query.page=String(page);
        const result=await get<Page<T>>(path,query);
        if(!Array.isArray(result.results)) throw new ProviderError(502);
        rows.push(...result.results);
        if(path==="/v2/transactions") {
          if(!result.next) break;
          const next=new URL(result.next,origin+path).searchParams.get("after");
          if(!next || seen.has(next)) throw new ProviderError(502);
          seen.add(next);cursor=next;
        } else if(page>=(result.totalPages??1)) break;
        page++;
      }
      return rows;
    }
    const item=await get<{status?:string;consentExpiresAt?:string;error?:{code?:string};lastUpdatedAt?:string}>("/items/"+encodeURIComponent(itemId));
    if((item.consentExpiresAt && Date.parse(item.consentExpiresAt)<=Date.now()) || item.status==="LOGIN_ERROR" || item.error?.code==="USER_AUTHORIZATION_EXPIRED")
      return emptyBank(bank,"error",["Revise ou renove a autorização desta conta no Meu Pluggy."]);
    data.asOf=calendarDate(item.lastUpdatedAt);
    if(item.status && item.status!=="UPDATED") notes.add("A instituição ainda não confirmou uma atualização completa.");
    const accounts=await list<AccountRow>("/accounts",{itemId});
    if(accounts.some(a=>a.currencyCode!=="BRL")) notes.add("As somas incluem somente valores em reais.");
    const cash=accounts.filter(a=>a.type==="BANK" && a.currencyCode==="BRL");
    const balances=cash.map(a=>asCents(a.balance));
    if(balances.length && balances.every(x=>x!==null)) data.balance=(balances as number[]).reduce((n,x)=>n+x,0);
    else notes.add("Saldo em reais não informado para todas as contas desta instituição.");
    const from=month+"-01T00:00:00.000Z";
    const to=new Date(Date.parse(moveMonth(month,1)+"-01T00:00:00.000Z")-1).toISOString();
    const readAccount=async(a:AccountRow) => {
      try {
        const raw=await list<TransactionRow>("/v2/transactions",{accountId:a.id,dateFrom:from,dateTo:to});
        for(const t of raw) {const row=normalizeTx(t,bank,a);if(row && row.date.startsWith(month)) data.tx.push(row);}
      } catch {notes.add("Extrato parcial. Uma das contas não devolveu as movimentações do mês.");}
      if(a.subtype!=="CREDIT_CARD") return;
      const credit=a.creditData;
      data.cards.push({id:a.id,bank,name:a.name||banks[bank].name,lastFour:String(a.number??"").match(/\d{4}$/)?.[0]??"",
        balance:asCents(a.balance),limit:asCents(credit?.creditLimit),available:asCents(credit?.availableCreditLimit),due:calendarDate(credit?.balanceDueDate)});
      try {
        const listBills=await list<BillRow>("/bills",{accountId:a.id});
        for(const b of listBills) {
          const date=calendarDate(b.dueDate), cents=asCents(b.totalAmount);
          if(!date || !b.id || !date.startsWith(month) || cents===null || cents<=0 || b.totalAmountCurrencyCode!=="BRL") continue;
          data.bills.push({cardId:a.id,id:bank+":bill:"+b.id,bank,title:"Fatura · "+(a.name||banks[bank].name),date,cents});
        }
      } catch {notes.add("O conector não devolveu as faturas.");}
    };
    await Promise.all(accounts.filter(a=>a.currencyCode==="BRL" && (a.type==="BANK" || a.subtype==="CREDIT_CARD")).map(readAccount));
    try {
      const loans=await list<LoanRow>("/loans",{itemId});
      for(const l of loans) if(l.id && l.currencyCode==="BRL") data.loans.push({id:bank+":loan:"+l.id,bank,title:l.productName||"Contrato de crédito",
        balance:asCents(l.payments?.contractOutstandingBalance),installments:l.installments?.dueInstallments??null,end:calendarDate(l.dueDate),
        installmentsDue:(l.installments?.balloonPayments??[]).flatMap(payment=>{
          const date=calendarDate(payment.dueDate), cents=asCents(payment.amount?.value);
          if(!date?.startsWith(month) || !cents || cents<0 || payment.amount?.currencyCode!=="BRL") return [];
          return [{id:bank+":installment:"+l.id+":"+date+":"+cents,bank,title:l.productName||"Parcela de empréstimo",date,cents}];
        })});
    } catch {notes.add("O conector não devolveu os contratos de crédito.");}
  } catch(e) {
    const message=e instanceof ProviderError && (e.status===401 || e.status===403) ? "Revise as credenciais e a autorização no Meu Pluggy." : "Consulta indisponível. Confira a conexão e tente novamente.";
    return emptyBank(bank,"error",[message]);
  }
  data.tx=Array.from(new Map(data.tx.map(x=>[x.id,x])).values());
  data.bills=Array.from(new Map(data.bills.map(x=>[x.id,x])).values());
  data.warnings=[...notes];
  return data;
}
