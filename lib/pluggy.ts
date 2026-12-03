import {loanContractNumber, loanMovement, loanFunding, loanStatementTitle} from "./loan-payments";
import {cardPaymentKind, reconcileCardPayments} from "./card-payments";
import {cashPlan} from "./bank-planning";
import { banks, cardTitle, emptyBank, personalLoanNotice, localDay, moveMonth, validDate, type Bank, type BankData, type Bill, type Card, type Loan, type Tx } from "./finance";

export type FinanceEnv = {
  FINANCE_OWNER_EMAIL?: string;
  PLUGGY_CLIENT_ID?: string;
  PLUGGY_CLIENT_SECRET?: string;
  PLUGGY_INFINITEPAY_ITEM_ID?: string;
  PLUGGY_ITAU_ITEM_ID?: string;
  PLUGGY_NUBANK_ITEM_ID?: string;
  PLUGGY_PICPAY_ITEM_ID?: string;
  PLUGGY_MERCADOPAGO_ITEM_ID?: string;
  PLUGGY_ITAU_LOANS_ITEM_ID?: string;
  PLUGGY_PICPAY_LOANS_ITEM_ID?: string;
  PLUGGY_INFINITEPAY_LOANS_ITEM_ID?: string;
  PLUGGY_NUBANK_LOANS_ITEM_ID?: string;
  PLUGGY_MERCADOPAGO_LOANS_ITEM_ID?: string;
};
const itemNames = {infinitepay:"PLUGGY_INFINITEPAY_ITEM_ID",itau:"PLUGGY_ITAU_ITEM_ID",nubank:"PLUGGY_NUBANK_ITEM_ID",picpay:"PLUGGY_PICPAY_ITEM_ID",mercadopago:"PLUGGY_MERCADOPAGO_ITEM_ID"} as const;
type AccountRow = {id:string;type:string;subtype:string;currencyCode:string;balance:number|null;name:string;number?:string;creditData?:{creditLimit?:number;availableCreditLimit?:number;balanceDueDate?:string;balanceCloseDate?:string}};
type TransactionRow = {id:string;description?:string;descriptionRaw?:string;date:string;currencyCode?:string;amount:number;type:string;status:string;operationType?:string;category?:string;creditCardMetadata?:{installmentNumber?:number;totalInstallments?:number;billId?:string;billForecastDate?:string;billPostDate?:string};paymentData?:{referenceNumber?:string;payer?:Person;receiver?:Person}};
type Person = {documentNumber?:{type?:string;value?:string}};
type BillLine = {id?:string; amount?:number; currencyCode?:string; type?:string; additionalInfo?:string; paymentDate?:string};
type BillRow = {id:string;dueDate:string;billClosingDate?:string;totalAmount:number;totalAmountCurrencyCode:string;
  payments?:BillLine[];financeCharges?:BillLine[]};
type LoanRow = {id:string;productName?:string;type?:string;contractNumber?:string;settlementDate?:string;currencyCode?:string;firstInstallmentDueDate?:string;installmentPeriodicity?:string;amortizationScheduled?:string;payments?:{contractOutstandingBalance?:number;releases?:{isOverParcelPayment?:boolean;installmentId?:string;paidDate?:string;paidAmount?:number;currencyCode?:string}[]};installments?:{dueInstallments?:number;balloonPayments?:{dueDate?:string;amount?:{value?:number;currencyCode?:string}}[]};dueDate?:string};
type ProductDetail = {warnings?: {code:string}[]; isUpdated?:boolean};
type Item = {status?:string;consentExpiresAt?:string;error?:{code?:string};lastUpdatedAt?:string;
  products?:string[];connector?:{name?:string;products?:string[];isOpenFinance?:boolean};
  statusDetail?:{loans?:ProductDetail;creditCards?:ProductDetail;transactions?:ProductDetail};resourcesCollectedAt?:string};
type Page<T> = {results:T[];page?:number;totalPages?:number;next?:string|null};
export function itemFor(env:FinanceEnv, bank:Bank) {return env[itemNames[bank]]?.trim();}
export function loanItemFor(env:FinanceEnv, bank:Bank) {
  const key=`PLUGGY_${bank.toUpperCase() as Uppercase<Bank>}_LOANS_ITEM_ID` as const;
  return env[key]?.trim() || itemFor(env,bank);
}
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
  const forecast=meta?.billForecastDate;
  const billMonth=forecast && (/^\d{4}-(0[1-9]|1[0-2])$/.test(forecast) || calendarDate(forecast)) ? forecast.slice(0,7) : undefined;
  const movement=account.type==="BANK" ? loanMovement(t,cents) : undefined;
  const loanPayment=movement?.event==="installment" || movement?.event==="settlement";
  const description=t.description?.trim() || t.descriptionRaw?.trim() || "";
  const paymentKind=cardPaymentKind(t,card);
  const rawTitle=t.descriptionRaw?.trim();
  const genericPayment=/^(?:pagamento(?: (?:de|da) fatura)?|d[ée]bito autom[áa]tico|pgto|boleto)$/i.test(description);
  const title=movement ? loanStatementTitle(description,rawTitle) :
    paymentKind && genericPayment && rawTitle && /\bfatura\b|\bfinal\s*\d{4}\b/i.test(rawTitle) ? rawTitle : description;
  const payroll=!card && !movement && cents>0 && (["FOLHA_PAGAMENTO","PORTABILIDADE_SALARIO"].includes(t.operationType ?? "") ||
    /^(?:sal[áa]rio|adiantamento salarial|cr[ée]dito (?:de )?sal[áa]rio)(?:$|\s|[-·])/i.test(title));
  const cardPayment=paymentKind==="payment" && (card ? cents>0 : cents<0);
  const paymentReversal=paymentKind==="reversal" && (card ? cents<0 : cents>0);
  const recurringBill=!card && cents<0 && (t.operationType==="CONVENIO_ARRECADACAO" ||
    /^(?:conta (?:de |da )?(?:luz|[áa]gua|internet|telefone|g[áa]s)|mensalidade|seguro|aluguel|condom[íi]nio)(?:$|\s|[-·])/i.test(title)) &&
    !/^(?:pagamento|pgto|d[ée]bito|conv[eê]nio|conta)(?: de conv[eê]nio| de arrecada[çc][ãa]o)?$/i.test(title) && title.length>4;
  return {payroll,cardPayment,paymentReversal,recurringBill,cardAdjustment:card && !paymentReversal && (["ESTORNO","CASHBACK"].includes(t.operationType ?? "") || bank==="nubank" && cents>0 && !cardPayment && [description,rawTitle].some(s=>s && /^(?:estorno|reembolso|refund|cashback)\b/i.test(s))),cardId:card?account.id:undefined,installment,billMonth,billPostDate:bank==="nubank" && card ? calendarDate(meta?.billPostDate) ?? undefined : undefined,loanPayment,
    loanEvent:movement?.event==="installment" ? undefined : movement?.event,loanFunding:movement?.funding,billId:meta?.billId?bank+":bill:"+meta.billId:undefined,id:bank+":"+account.id+":"+t.id,bank,title:title||"Movimentação",date:day,cents,
    rail:card?"card":"bank",scheduled:!card && t.status==="PENDING",pending:t.status!=="POSTED",internal:!card && (sameOwner(p?.payer,p?.receiver)||ownCategory),
    ref:p?.referenceNumber && p.referenceNumber.length>=12 ? p.referenceNumber : undefined};
}
async function auth(env:FinanceEnv, transport:typeof fetch) {
  const r=await transport(origin+"/auth",{redirect:"manual",method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({clientId:env.PLUGGY_CLIENT_ID,clientSecret:env.PLUGGY_CLIENT_SECRET}),signal:AbortSignal.timeout(12000)});
  if(!r.ok) throw new ProviderError(r.status);
  const result=await r.json() as {apiKey?:string};
  if(!result.apiKey) throw new ProviderError(502);
  return result.apiKey;
}
export async function verifyCredentials(config: FinanceEnv, transport: typeof fetch = fetch) {
  await auth(config, transport);
}

function apiClient(key: string, transport: typeof fetch) {
  async function get<T>(path: string, params: Record<string,string> = {}): Promise<T> {
    const url = new URL(path, origin);
    url.search = new URLSearchParams(params).toString();
    const response = await transport(url, {
      redirect:"manual", headers: {"X-API-KEY":key, Accept:"application/json"}, signal:AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new ProviderError(response.status);
    return await response.json() as T;
  }
  async function list<T>(path: string, params: Record<string,string>) {
    const seen = new Set<string>(), rows: T[] = [];
    let page = 1, cursor = "";
    for (;;) {
      const query = {...params};
      if (cursor) query.after = cursor;
      else if (page > 1) query.page = String(page);
      const result = await get<Page<T>>(path, query);
      if (!Array.isArray(result.results)) throw new ProviderError(502);
      rows.push(...result.results);
      if (path === "/v2/transactions") {
        if (!result.next) break;
        const next = new URL(result.next, origin+path).searchParams.get("after");
        if (!next || seen.has(next)) throw new ProviderError(502);
        seen.add(next);
        cursor = next;
      } else if (page >= (result.totalPages ?? 1)) break;
      page++;
    }
    return rows;
  }
  return {get, list};
}
type Client = ReturnType<typeof apiClient>;
const itemPath = (id:string) => "/items/"+encodeURIComponent(id);
function needsAuthorization(item:Item) {
  return !!(item.consentExpiresAt && Date.parse(item.consentExpiresAt)<=Date.now()) ||
    item.status==="LOGIN_ERROR" || item.error?.code==="USER_AUTHORIZATION_EXPIRED";
}

const loanWarnings: Record<string,string> = {
  LOAN_001:"O compartilhamento de operações de crédito precisa ser autorizado no banco.",
  LOAN_002:"Há contrato aguardando autorização no aplicativo do banco.",
  LOAN_003:"O banco informou indisponibilidade temporária de contratos.",
  LOAN_004:"O banco informou que há contrato indisponível para esta conexão.",
  LOAN_005:"Os dados de parcelas são da última consulta disponível.",
  LOAN_006:"Os dados de pagamentos são da última consulta disponível."
};
function loanProductNotice(item:Item, hasContracts:boolean) {
  const detail = item.statusDetail?.loans;
  const notices = new Set((detail?.warnings ?? []).map(w => loanWarnings[w.code]).filter(Boolean));
  if (detail?.isUpdated === false) notices.add("A última atualização dos contratos ficou incompleta.");
  if (notices.size) return [...notices].join(" ");
  if (hasContracts) return undefined;
  const products = item.connector?.products;
  const personal = /meu\s*pluggy/i.test(item.connector?.name ?? "");
  if ((products || personal) && !products?.includes("LOANS"))
    return personal ? personalLoanNotice
      : "Este conector não disponibiliza contratos de empréstimo.";
  if (item.products && !item.products.includes("LOANS"))
    return "A conexão não inclui o produto Empréstimos. Confira o compartilhamento de operações de crédito.";
  return undefined;
}
function regularInstallments(row:LoanRow, month:string, today:string):NonNullable<Loan["projections"]> {
  const first=calendarDate(row.firstInstallmentDueDate), end=calendarDate(row.dueDate);
  const remaining=row.installments?.dueInstallments;
  if (!first || !end || row.currencyCode!=="BRL" || row.installmentPeriodicity!=="MONTHLY" ||
      !Number.isSafeInteger(remaining) || !remaining || remaining<1 || row.payments?.contractOutstandingBalance===0 ||
      loanFunding((row.productName ?? "")+" "+(row.type ?? "")) || /financiamento (?:de |da )?fatura/i.test(row.productName ?? "")) return [];
  const releases=(row.payments?.releases ?? []).filter(p=>p.isOverParcelPayment===false && p.installmentId &&
    p.currencyCode==="BRL" && calendarDate(p.paidDate) && p.paidDate!.slice(0,10)<=today);
  const amounts=[-3,-2,-1].map(n=>{
    const cycle=moveMonth(today.slice(0,7),n);
    const paid=releases.filter(p=>p.paidDate!.startsWith(cycle));
    return paid.length===1 ? asCents(paid[0].paidAmount) : null;
  });
  const cents=row.amortizationScheduled==="PRICE" && amounts[0]!==null && amounts[0]>0 &&
    amounts.every(n=>n===amounts[0]) ? amounts[0] : null;
  return [month,moveMonth(month,1)].flatMap(cycle=>{
    if (cycle<today.slice(0,7) || cycle>moveMonth(today.slice(0,7),1)) return [];
    const lastDay=new Date(Date.parse(moveMonth(cycle,1)+"-01T00:00:00Z")-1).getUTCDate();
    const date=cycle+"-"+String(Math.min(Number(first.slice(-2)),lastDay)).padStart(2,"0");
    if (date<first || date<today || date>end || releases.some(p=>p.paidDate?.startsWith(cycle))) return [];
    return [{date,cents}];
  }).slice(0,remaining);
}
function normalizeLoan(row:LoanRow, bank:Bank, month:string, today:string):Loan {
  const title=row.productName?.trim() || "Contrato de crédito";
  const count=row.installments?.dueInstallments;
  const settlement=calendarDate(row.settlementDate);
  const settledOn=settlement && settlement<=today ? settlement : null;
  const closed=!!settledOn || row.payments?.contractOutstandingBalance===0;
  return {
    id:bank+":loan:"+row.id, bank, title, settledOn, contractNumber:loanContractNumber("Contrato "+(row.contractNumber ?? "")), firstDue:calendarDate(row.firstInstallmentDueDate),
    funding:loanFunding(title+" "+(row.type ?? "")),
    balance:closed ? 0 : row.currencyCode==="BRL" ? asCents(row.payments?.contractOutstandingBalance) : null,
    installments:closed ? 0 : typeof count==="number" && Number.isSafeInteger(count) && count>=0 ? count : null,
    end:calendarDate(row.dueDate),projections:closed ? [] : regularInstallments(row,month,today),
    installmentsDue:(closed ? [] : row.installments?.balloonPayments ?? []).flatMap(payment => {
      const date=calendarDate(payment.dueDate), cents=asCents(payment.amount?.value);
      if (!date || (date.slice(0,7)!==month && date.slice(0,7)!==moveMonth(month,1)) || cents===null || cents<=0 || payment.amount?.currencyCode!=="BRL") return [];
      return [{id:bank+":installment:"+row.id+":"+date+":"+cents,bank,title,date,cents}];
    })
  };
}
async function readLoans(client:Client, itemId:string, item:Item, month:string, data:BankData, today:string, closedNumbers:Set<string>) {
  if (needsAuthorization(item)) {
    data.loanNotice="Revise a autorização da conexão de empréstimos no provedor.";
    return;
  }
  try {
    const rows = await client.list<LoanRow>("/loans",{itemId});
    const contracts = new Map(rows.filter(l => l.id).map(l => [l.id,l]));
    data.loans = [...contracts.values()].map(row=>{
      const loan=normalizeLoan(row,data.bank,month,today);
      if (loan.settledOn || loan.balance===0) {
        const ref=loanContractNumber("Contrato "+(row.contractNumber ?? ""));
        if (ref) closedNumbers.add(ref);
      }
      return loan;
    });
    data.loanNotice = loanProductNotice(item,data.loans.length>0);
  } catch (error) {
    const denied = error instanceof ProviderError && [401,403].includes(error.status);
    data.loanNotice = loanProductNotice(item,false) ?? (denied
      ? "A Pluggy recusou o acesso aos contratos desta conexão. Confira o acesso ao produto Empréstimos."
      : "A consulta de contratos falhou. Tente consultar as conexões novamente.");
    return;
  }
  if (data.loans.length || data.loanNotice) return;
  if (item.connector?.isOpenFinance && item.resourcesCollectedAt) {
    try {
      const resources = await client.list<{type:string;status:string}>(itemPath(itemId)+"/resources",{});
      const kinds = ["LOAN","FINANCING","INVOICE_FINANCING","UNARRANGED_ACCOUNT_OVERDRAFT"];
      const statuses = resources.filter(r => kinds.includes(r.type)).map(r => r.status);
      if (statuses.includes("PENDING_AUTHORISATION")) data.loanNotice=loanWarnings.LOAN_002;
      else if (statuses.includes("AVAILABLE")) data.loanNotice="O banco compartilhou operações de crédito. A Pluggy ainda não entregou os contratos.";
      else if (statuses.includes("TEMPORARILY_UNAVAILABLE")) data.loanNotice=loanWarnings.LOAN_003;
      else if (statuses.includes("UNAVAILABLE")) data.loanNotice=loanWarnings.LOAN_004;
      else if (!statuses.length) data.loanNotice="Na última consulta, o banco não compartilhou contratos para esta autorização.";
    } catch { /* A consulta de contratos já terminou. O diagnóstico adicional é opcional. */ }
  }
  data.loanNotice ??= "A Pluggy ainda não retornou contratos para esta conexão.";
}

function dateWindow(firstMonth:string, lastMonth:string) {
  return {dateFrom:firstMonth+"-01T00:00:00.000Z",
    dateTo:new Date(Date.parse(moveMonth(lastMonth,1)+"-01T00:00:00.000Z")-1).toISOString()};
}
// In Open Finance, the payments that settle a statement are recorded in the following statement.
function reconciliationFromNext(total:number, following:BillRow, today:string):Pick<Bill,"remaining"|"paymentSource"|"payments"|"fees"|"paymentUncertain">|null {
  if (!Array.isArray(following.payments)) return null;
  const days:{date:string;cents:number}[]=[];
  function sum(lines:BillLine[], charges:boolean) {
    let cents=0;
    const seen=new Map<string,string>();
    for (const entry of lines) {
      if (charges && entry.type==="OTHER" && /^(saldo em atraso|juros de d[ií]vida encerrada)$/i.test(entry.additionalInfo?.trim() ?? "")) continue;
      if (charges && !["LATE_PAYMENT_REMUNERATIVE_INTEREST","LATE_PAYMENT_FEE","LATE_PAYMENT_INTEREST","IOF"].includes(entry.type ?? "")) return null;
      if (!charges) {
        const date=calendarDate(entry.paymentDate);
        if (!date) return null;
        if (date>today) continue;
      }
      const value=asCents(entry.amount);
      if (!entry.id || value===null || value<0 || entry.currencyCode!=="BRL") return null;
      const signature=value+"|"+(charges ? entry.type : calendarDate(entry.paymentDate));
      if (seen.has(entry.id)) {
        if (seen.get(entry.id)!==signature) return null;
        continue;
      }
      seen.set(entry.id,signature);
      if (!charges) days.push({date:calendarDate(entry.paymentDate)!,cents:value});
      cents+=value;
    }
    return Number.isSafeInteger(cents) ? cents : null;
  }
  const paid=sum(following.payments,false);
  if (paid===null) return null;
  if (!Array.isArray(following.financeCharges)) return days.length ?
    {remaining:Math.max(0,total-paid),paymentSource:"partial",payments:days} : null;
  const fees=sum(following.financeCharges,true);
  if (fees===null || !Number.isSafeInteger(total+fees)) return days.length ?
    {remaining:null,paymentSource:"partial",payments:days,paymentUncertain:true} : null;
  return {remaining:Math.max(0,total+fees-paid),paymentSource:"statement",payments:days,fees};
}

async function readAccounts(client:Client, itemId:string, item:Item, month:string, data:BankData, notes:Set<string>, today:string) {
  const bank=data.bank;
  data.asOf=calendarDate(item.lastUpdatedAt);
  if (item.status && item.status!=="UPDATED") notes.add("A instituição ainda não confirmou uma atualização completa.");
  const accounts=await client.list<AccountRow>("/accounts",{itemId});
  if (accounts.some(a=>a.currencyCode!=="BRL")) notes.add("As somas incluem somente valores em reais.");
  const cash=accounts.filter(a=>a.type==="BANK" && a.currencyCode==="BRL");
  const balances=cash.map(a=>asCents(a.balance));
  if (balances.length && balances.every(x=>x!==null)) data.balance=balances.reduce<number>((sum,x)=>sum+x!,0);
  else notes.add("Saldo em reais não informado para todas as contas desta instituição.");

  const previous=moveMonth(month,-1), next=moveMonth(month,1);
  const ledgerWindow=dateWindow(month,month), cardWindow=dateWindow(previous,next);
  const current=today.slice(0,7);
  const historyStart=month===current || month===moveMonth(current,1) ? moveMonth(current,-3) : month;
  const cashWindow=dateWindow(historyStart,next);
  const paymentRows:Tx[]=[];
  async function readAccount(account:AccountRow) {
    const isCard=account.subtype==="CREDIT_CARD";
    const period=isCard ? cardWindow : cashWindow;
    let tx:Tx[]=[];
    let transactionsUnavailable=false;
    try {
      const listTransactions=(window:ReturnType<typeof dateWindow>)=>
        client.list<TransactionRow>("/v2/transactions",{accountId:account.id,...window});
      let rows:TransactionRow[];
      try {rows=await listTransactions(period);}
      catch (error) {
        if (!(error instanceof ProviderError) || ![400,422].includes(error.status)) throw error;
        rows=await listTransactions(ledgerWindow);
        transactionsUnavailable=true;
        notes.add(isCard ? "Um dos cartões aceitou apenas a consulta do mês selecionado." : "Uma conta só retornou o mês selecionado. As previsões do período podem estar incompletas.");
      }
      const unique = new Map<string,Tx>();
      for (const raw of rows) {
        const row=normalizeTx(raw,bank,account);
        if (!row || row.date<period.dateFrom.slice(0,10) || row.date>period.dateTo.slice(0,10)) continue;
        if (row.pending && unique.get(row.id)?.pending===false) continue;
        unique.set(row.id,row);
      }
      tx=[...unique.values()];
      paymentRows.push(...tx.filter(t=>t.cardPayment || t.paymentReversal));
      data.tx.push(...tx.filter(t=>t.date.startsWith(month)));
    } catch {
      transactionsUnavailable=true;
      notes.add("Extrato parcial. Uma das contas não devolveu as movimentações do período.");
    }
    if (!isCard) {
      if (transactionsUnavailable || item.statusDetail?.transactions?.isUpdated===false) data.loanStatementPartial=true;
      (data.postedDebitIds ??= []).push(...tx.filter(t=>!t.pending && !t.internal && t.cents<0).map(t=>t.id));
      const previousPayments=tx.filter(t=>(t.loanPayment || t.loanEvent) && !t.internal && !t.pending && t.date<month+"-01" && t.date<=today);
      (data.previousLoanPayments ??= []).push(...previousPayments.map(({id,date,title,cents,loanEvent,loanFunding})=>
        ({id,date,title,cents,...(loanEvent && {loanEvent}),...(loanFunding && {loanFunding})})));
      const plan=cashPlan(tx,month,today);
      (data.upcoming ??= []).push(...plan.upcoming);
      (data.regularExpenses ??= []).push(...plan.regularExpenses);
      (data.paydays ??= []).push(...plan.paydays);
      return;
    }
    const credit=account.creditData;
    const card:Card={id:account.id,bank,name:account.name || banks[bank].name,
      lastFour:String(account.number ?? "").trim().match(/\d{4}$/)?.[0] ?? "",
      balance:asCents(account.balance),limit:asCents(credit?.creditLimit),available:asCents(credit?.availableCreditLimit),
      due:calendarDate(credit?.balanceDueDate),closing:calendarDate(credit?.balanceCloseDate),transactionsUnavailable};
    const direct=item.connector?.isOpenFinance===false && item.connector.name && !/meu\s*pluggy/i.test(item.connector.name);
    if (direct && bank!=="nubank" && card.due && card.closing && card.closing<=card.due) card.openAmount=card.balance;
    const byId=new Map<string,Bill>();
    try {
      const bills=await client.list<BillRow>("/bills",{accountId:account.id});
      const cycles=new Map<string,BillRow[]>();
      for (const bill of new Map(bills.filter(b=>b.id).map(b=>[b.id,b])).values()) {
        const date=calendarDate(bill.dueDate);
        if (!date) continue;
        const key=date.slice(0,7);
        const group=cycles.get(key) ?? [];
        group.push(bill);
        cycles.set(key,group);
      }
      for (const bill of bills) {
        const date=calendarDate(bill.dueDate), cents=asCents(bill.totalAmount);
        if (!bill.id || !date || cents===null || bill.totalAmountCurrencyCode!=="BRL") continue;
        const id=bank+":bill:"+bill.id;
        const period=date.slice(0,7);
        const following=cycles.get(moveMonth(period,1));
        const consecutive=cycles.get(period)?.length===1 && following?.length===1 && following[0].totalAmountCurrencyCode==="BRL";
        const reconciliation=consecutive ? reconciliationFromNext(cents,following[0],today) : null;
        byId.set(id,{id,bank,cardId:card.id,closing:calendarDate(bill.billClosingDate),remaining:cents<=0 ? 0 : null,
          ...reconciliation,title:"Fatura · "+cardTitle(card),date,cents});
      }
    } catch {
      card.billsUnavailable=true;
      notes.add("O conector não devolveu as faturas de um dos cartões.");
    }
    const warnings=item.statusDetail?.creditCards?.warnings ?? [];
    if (warnings.some(w=>w.code==="CC_005")) {
      card.billsUnavailable=true;
      notes.add("Confira a permissão de faturas de cartão no banco.");
    }
    if (warnings.some(w=>w.code==="CC_006") || item.statusDetail?.transactions?.isUpdated===false) {
      card.transactionsUnavailable=true;
      notes.add("O banco não confirmou a atualização das compras do cartão.");
    }
    card.invoices=[...byId.values()].filter(b=>b.date.slice(0,7)>=previous && b.date.slice(0,7)<=next)
      .sort((a,b)=>a.date.localeCompare(b.date));
    // A purchase without a forecast can only be dated from the boundaries of a known cycle.
    const priorClosing=card.due && [...byId.values()].find(b=>b.date.startsWith(moveMonth(card.due!.slice(0,7),-1)))?.closing;
    card.cycleAmounts={};
    for (const row of tx) {
      const invoice=row.billId && byId.get(row.billId);
      if (invoice) row.billMonth=invoice.date.slice(0,7);
      const cycleDate=bank==="nubank" ? row.billPostDate : row.date;
      if (!row.cardPayment && !row.paymentReversal && !row.billMonth && (!row.billId || bank==="nubank" && !invoice && row.billPostDate) && card.due && card.closing && priorClosing &&
          cycleDate && priorClosing<cycleDate && cycleDate<=card.closing && card.closing<=card.due &&
          ((row.installment?.number ?? 1)===1 || !!row.billPostDate)) row.billMonth=card.due.slice(0,7);
      if (row.billMonth && (!row.billId || bank==="nubank" && !invoice) && !row.cardPayment && !row.paymentReversal && (row.cents<0 || row.cardAdjustment)) {
        card.cycleAmounts[row.billMonth]=(card.cycleAmounts[row.billMonth] ?? 0)-row.cents;
      }
    }
    card.activity=tx.filter(t=>t.cents<0 && !t.paymentReversal)
      .sort((a,b)=>a.date.localeCompare(b.date) || a.title.localeCompare(b.title,"pt-BR"));
    data.cards.push(card);
    data.bills.push(...card.invoices.filter(b=>b.date.startsWith(month) && b.cents>0));
  }
  await Promise.all(accounts.filter(a=>a.currencyCode==="BRL" && (a.type==="BANK" || a.subtype==="CREDIT_CARD")).map(readAccount));
  reconcileCardPayments(data,paymentRows.filter(t=>t.date>=cardWindow.dateFrom.slice(0,10)),today);
  data.cards.sort((a,b)=>a.name.localeCompare(b.name,"pt-BR") || a.id.localeCompare(b.id));
}

export async function readBank(env:FinanceEnv, bank:Bank, month:string, transport:typeof fetch=fetch,today:string=localDay()):Promise<BankData> {
  const itemId=itemFor(env,bank), loansId=loanItemFor(env,bank);
  if ((!itemId && !loansId) || !hasCredentials(env)) return emptyBank(bank);
  const data=emptyBank(bank,itemId ? "ok" : "missing");
  const closedNumbers=new Set<string>();
  const notes=new Set<string>();
  try {
    const client=apiClient(await auth(env,transport),transport);
    const primary=itemId ? client.get<Item>(itemPath(itemId)) : null;
    const loanItem=loansId && loansId!==itemId ? client.get<Item>(itemPath(loansId)) : primary;
    await Promise.all([
      (async () => {
        if (!primary || !itemId) return;
        try {
          const item=await primary;
          if (needsAuthorization(item)) {
            data.state="error";
            notes.add("Revise ou renove a autorização desta conta no Meu Pluggy.");
            return;
          }
          await readAccounts(client,itemId,item,month,data,notes,today);
        } catch (error) {
          data.state="error";
          notes.add(connectionError(error));
        }
      })(),
      (async () => {
        if (!loanItem || !loansId) return;
        try {await readLoans(client,loansId,await loanItem,month,data,today,closedNumbers);}
        catch {data.loanNotice="Não foi possível consultar a conexão de empréstimos.";}
      })()
    ]);
  } catch (error) {
    return emptyBank(bank,"error",[connectionError(error)]);
  }
  data.tx=Array.from(new Map(data.tx.map(x=>[x.id,x])).values());
  data.bills=Array.from(new Map(data.bills.map(x=>[x.id,x])).values()).sort((a,b)=>a.date.localeCompare(b.date));
  if (data.previousLoanPayments) data.previousLoanPayments=data.previousLoanPayments
    .sort((a,b)=>b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  for (const t of [...data.previousLoanPayments ?? [],...data.tx.filter(t=>!t.pending && !t.internal)]) {
    if (t.loanEvent!=="settlement" || t.date>today) continue;
    const ref=loanContractNumber(t.title);
    if (ref) closedNumbers.add(ref);
  }
  if (closedNumbers.size) {
    data.closedLoanNumbers=[...closedNumbers];
    for(const loan of data.loans) if(loan.contractNumber && closedNumbers.has(loan.contractNumber)) {
      loan.balance=0;loan.installments=0;loan.projections=[];loan.installmentsDue=[];
    }
  }
  if (closedNumbers.size && data.regularExpenses) data.regularExpenses=data.regularExpenses.filter(row=>
    row.kind!=="emprestimo" || !closedNumbers.has(loanContractNumber(row.title) ?? ""));
  data.warnings=[...notes];
  return data;
}
function connectionError(error:unknown) {
  return error instanceof ProviderError && [401,403].includes(error.status)
    ? "Revise as credenciais e a autorização no Meu Pluggy."
    : "Consulta indisponível. Confira a conexão e tente novamente.";
}
