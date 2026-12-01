import { banks, cardClosingForMonth, cardTitle, dayInMonth, emptyBank, moveMonth, validDate, type Bank, type BankData, type Bill, type Card, type Loan, type Tx } from "./finance";

export type FinanceEnv = {
  FINANCE_OWNER_EMAIL?: string;
  PLUGGY_CLIENT_ID?: string;
  PLUGGY_CLIENT_SECRET?: string;
  PLUGGY_INFINITEPAY_ITEM_ID?: string;
  PLUGGY_ITAU_ITEM_ID?: string;
  PLUGGY_NUBANK_ITEM_ID?: string;
  PLUGGY_PICPAY_ITEM_ID?: string;
  PLUGGY_MERCADOPAGO_ITEM_ID?: string;
  PLUGGY_NUBANK_LOANS_ITEM_ID?: string;
  PLUGGY_MERCADOPAGO_LOANS_ITEM_ID?: string;
};
const itemNames = {infinitepay:"PLUGGY_INFINITEPAY_ITEM_ID",itau:"PLUGGY_ITAU_ITEM_ID",nubank:"PLUGGY_NUBANK_ITEM_ID",picpay:"PLUGGY_PICPAY_ITEM_ID",mercadopago:"PLUGGY_MERCADOPAGO_ITEM_ID"} as const;
type AccountRow = {id:string;type:string;subtype:string;currencyCode:string;balance:number|null;name:string;number?:string;creditData?:{creditLimit?:number;availableCreditLimit?:number;balanceDueDate?:string;balanceCloseDate?:string}};
type TransactionRow = {id:string;description?:string;date:string;currencyCode?:string;amount:number;type:string;status:string;operationType?:string;category?:string;creditCardMetadata?:{installmentNumber?:number;totalInstallments?:number;billId?:string;billForecastDate?:string};paymentData?:{referenceNumber?:string;payer?:Person;receiver?:Person}};
type Person = {documentNumber?:{type?:string;value?:string}};
type BillMovement = {id?:string;currencyCode?:string;amount?:number};
type BillRow = {id:string;dueDate:string;billClosingDate?:string;totalAmount:number;totalAmountCurrencyCode:string;payments?:BillMovement[];financeCharges?:BillMovement[]};
type LoanRow = {id:string;productName?:string;currencyCode?:string;payments?:{contractOutstandingBalance?:number};installments?:{dueInstallments?:number;balloonPayments?:{dueDate?:string;amount?:{value?:number;currencyCode?:string}}[]};dueDate?:string};
type ProductDetail = {warnings?: {code:string}[]; isUpdated?:boolean};
type Item = {status?:string;consentExpiresAt?:string;error?:{code?:string};lastUpdatedAt?:string;
  products?:string[];connector?:{name?:string;products?:string[];isOpenFinance?:boolean};
  statusDetail?:{loans?:ProductDetail;creditCards?:ProductDetail;transactions?:ProductDetail};resourcesCollectedAt?:string};
type Page<T> = {results:T[];page?:number;totalPages?:number;next?:string|null};
export function itemFor(env:FinanceEnv, bank:Bank) {return env[itemNames[bank]]?.trim();}
export function loanItemFor(env:FinanceEnv, bank:Bank) {
  if(bank==="nubank") return env.PLUGGY_NUBANK_LOANS_ITEM_ID?.trim() || itemFor(env,bank);
  if(bank==="mercadopago") return env.PLUGGY_MERCADOPAGO_LOANS_ITEM_ID?.trim() || itemFor(env,bank);
  return itemFor(env,bank);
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
  const billMonth=forecast && /^\d{4}-(0[1-9]|1[0-2])$/.test(forecast) ? forecast : calendarDate(forecast)?.slice(0,7);
  const description=t.description?.trim() || "Movimentação";
  const loanPayment=!card && cents<0 && (!t.operationType || ["OPERACAO_CREDITO","OUTROS"].includes(t.operationType)) &&
    (/^(?:parcela|pagamento|pgto|amortiza[çc][ãa]o)\s+(?:\d+(?:\/\d+)?\s*[-·]?\s*)?(?:(?:de|do)\s+)?(?:empr[ée]stimo|financiamento)\b/i.test(description) ||
      /^(?:empr[ée]stimo|financiamento)\b.*\bparc(?:ela)?\b/i.test(description));
  const salary=!card && cents>0 && (/sal[aá]rio|salary|payroll|folha de pagamento|adiantamento (?:salarial|quinzenal)|pr[oó][ -]labore/i.test(description+" "+(t.category??"")) ||
    ["FOLHA_PAGAMENTO","PORTABILIDADE_SALARIO"].includes(t.operationType??""));
  const billPayment=/\b(?:pagamento|pgto|pagt?o|d[eé]bito)\s+(?:(?:de|da|do|autom[aá]tico)\s+)*(?:fatura|cart[aã]o)\b|\b(?:fatura|cart[aã]o)\s+(?:paga|pago|pagamento)\b/i.test(description) ||
    /credit card payment|pagamento de fatura/i.test(t.category??"") || (card && cents>0 && /^pagamento (?:recebido|efetuado)\b/i.test(description));
  return {accountId:account.id,cardId:card?account.id:undefined,installment,billMonth,loanPayment,salary,billPayment,billId:meta?.billId?bank+":bill:"+meta.billId:undefined,id:bank+":"+account.id+":"+t.id,bank,title:description,date:day,cents,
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
function apiClient(key: string, transport: typeof fetch) {
  async function get<T>(path: string, params: Record<string,string> = {}): Promise<T> {
    const url = new URL(path, origin);
    url.search = new URLSearchParams(params).toString();
    const response = await transport(url, {
      headers: {"X-API-KEY":key, Accept:"application/json"}, signal:AbortSignal.timeout(12000)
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
    return personal ? "O conector pessoal MeuPluggy não disponibiliza contratos de empréstimo."
      : "Este conector não disponibiliza contratos de empréstimo.";
  if (item.products && !item.products.includes("LOANS"))
    return "A conexão não inclui o produto Empréstimos. Confira o compartilhamento de operações de crédito.";
  return undefined;
}
function normalizeLoan(row:LoanRow, bank:Bank, month:string):Loan {
  const title=row.productName?.trim() || "Contrato de crédito";
  const count=row.installments?.dueInstallments;
  return {
    id:bank+":loan:"+row.id, bank, title,
    balance:row.currencyCode==="BRL" ? asCents(row.payments?.contractOutstandingBalance) : null,
    installments:typeof count==="number" && Number.isSafeInteger(count) && count>=0 ? count : null,
    end:calendarDate(row.dueDate),
    installmentsDue:(row.installments?.balloonPayments ?? []).flatMap(payment => {
      const date=calendarDate(payment.dueDate), cents=asCents(payment.amount?.value);
      if (!date || date.slice(0,7)<month || date.slice(0,7)>moveMonth(month,1) || cents===null || cents<=0 || payment.amount?.currencyCode!=="BRL") return [];
      return [{id:bank+":installment:"+row.id+":"+date+":"+cents,bank,title,date,cents}];
    })
  };
}
async function readLoans(client:Client, itemId:string, item:Item, month:string, data:BankData) {
  if (needsAuthorization(item)) {
    data.loanNotice="Revise a autorização da conexão de empréstimos no provedor.";
    return;
  }
  try {
    const rows = await client.list<LoanRow>("/loans",{itemId});
    const contracts = new Map(rows.filter(l => l.id).map(l => [l.id,l]));
    data.loans = [...contracts.values()].map(l => normalizeLoan(l,data.bank,month));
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
function movementTotal(rows:BillMovement[]|undefined) {
  if (!Array.isArray(rows)) return null;
  let total=0;
  const seen=new Set<string>();
  for (const row of rows) {
    const cents=asCents(row.amount);
    if (!row.id || row.currencyCode!=="BRL" || cents===null || cents<0) return null;
    if (!seen.has(row.id)) total+=cents;
    seen.add(row.id);
  }
  return total;
}
function markSettledBills(bills:Map<string,Bill>, source:Map<string,BillRow>) {
  const byMonth=new Map<string,Bill[]>();
  for (const bill of bills.values()) {
    const month=bill.date.slice(0,7);
    byMonth.set(month,[...(byMonth.get(month)??[]),bill]);
  }
  for (const [month,group] of byMonth) {
    const next=byMonth.get(moveMonth(month,1));
    if (group.length!==1 || next?.length!==1) continue;
    const later=source.get(next[0].id);
    const paid=movementTotal(later?.payments), charges=movementTotal(later?.financeCharges);
    // Pluggy attributes the settlement of bill N to movements on bill N+1.
    if (paid!==null && charges!==null && paid>0 && paid===group[0].cents+charges) group[0].settled=true;
  }
}
async function readAccounts(client:Client, itemId:string, item:Item, month:string, data:BankData, notes:Set<string>) {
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
  const planningWindow=dateWindow(moveMonth(month,-3),next);
  data.planningTx=[];
  async function readAccount(account:AccountRow) {
    const isCard=account.subtype==="CREDIT_CARD";
    const period=isCard ? cardWindow : planningWindow;
    let tx:Tx[]=[];
    let transactionsUnavailable=false;
    try {
      const listTransactions=(window:ReturnType<typeof dateWindow>)=>
        client.list<TransactionRow>("/v2/transactions",{accountId:account.id,...window});
      let rows:TransactionRow[];
      try {rows=await listTransactions(period);}
      catch (error) {
        if (!(error instanceof ProviderError) || ![400,422].includes(error.status)) throw error;
        if (isCard) {
          rows=await listTransactions(ledgerWindow);
          transactionsUnavailable=true;
          notes.add("Um dos cartões aceitou apenas a consulta do mês selecionado.");
        } else {
          const periods=await Promise.allSettled([-3,-2,-1,0,1].map(offset=>{
            const m=moveMonth(month,offset);
            return listTransactions(dateWindow(m,m));
          }));
          rows=periods.flatMap(p=>p.status==="fulfilled"?p.value:[]);
          if (periods.some(p=>p.status==="rejected"))
            notes.add("O banco limitou o período de consulta. O planejamento usa o histórico disponível.");
        }
      }
      const unique = new Map<string,Tx>();
      for (const raw of rows) {
        const row=normalizeTx(raw,bank,account);
        if (!row || row.date<period.dateFrom.slice(0,10) || row.date>period.dateTo.slice(0,10)) continue;
        if (row.pending && unique.get(row.id)?.pending===false) continue;
        unique.set(row.id,row);
      }
      tx=[...unique.values()];
      data.tx.push(...tx.filter(t=>t.date.startsWith(month)));
      if (!isCard) data.planningTx!.push(...tx);
    } catch {
      transactionsUnavailable=true;
      notes.add("Extrato parcial. Uma das contas não devolveu as movimentações do período.");
    }
    if (!isCard) return;
    const credit=account.creditData;
    const card:Card={id:account.id,bank,name:account.name || banks[bank].name,
      lastFour:String(account.number ?? "").trim().match(/\d{4}$/)?.[0] ?? "",
      balance:asCents(account.balance),limit:asCents(credit?.creditLimit),available:asCents(credit?.availableCreditLimit),
      due:calendarDate(credit?.balanceDueDate),closing:calendarDate(credit?.balanceCloseDate),transactionsUnavailable};
    const byId=new Map<string,Bill>();
    try {
      const bills=await client.list<BillRow>("/bills",{accountId:account.id});
      const source=new Map<string,BillRow>();
      for (const bill of bills) {
        const date=calendarDate(bill.dueDate), cents=asCents(bill.totalAmount);
        if (!bill.id || !date || cents===null || bill.totalAmountCurrencyCode!=="BRL") continue;
        const id=bank+":bill:"+bill.id;
        source.set(id,bill);
        byId.set(id,{id,bank,cardId:card.id,title:"Fatura · "+cardTitle(card),date,cents,closing:calendarDate(bill.billClosingDate)});
      }
      markSettledBills(byId,source);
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
    const cycles=[month,next].flatMap(m=>{
      const end=cardClosingForMonth(card,m)?.date;
      if (!end) return [];
      const start=cardClosingForMonth(card,moveMonth(m,-1))?.date ??
        dayInMonth(moveMonth(end.slice(0,7),-1),Number(end.slice(-2)));
      return [{month:m,start,end}];
    });
    card.cycleCents={};
    for (const row of tx) {
      const invoice=row.billId && byId.get(row.billId);
      if (invoice) row.billMonth=invoice.date.slice(0,7);
      if (!row.billMonth && !row.billId && !row.billPayment && (row.installment?.number??1)===1) {
        const matches=cycles.filter(c=>row.date>c.start && row.date<=c.end);
        if (matches.length===1) { row.billMonth=matches[0].month; row.cycleEstimated=true; }
      }
      if (row.billMonth && !row.billPayment) card.cycleCents[row.billMonth]=(card.cycleCents[row.billMonth]??0)-row.cents;
      if (row.billPayment && row.cents>0 && !row.pending) data.planningTx!.push(row);
    }
    card.activity=tx.filter(t=>t.cents<0)
      .sort((a,b)=>a.date.localeCompare(b.date) || a.title.localeCompare(b.title,"pt-BR"));
    data.cards.push(card);
    data.bills.push(...card.invoices.filter(b=>b.date.startsWith(month) && b.cents>0));
  }
  await Promise.all(accounts.filter(a=>a.currencyCode==="BRL" && (a.type==="BANK" || a.subtype==="CREDIT_CARD")).map(readAccount));
  data.cards.sort((a,b)=>a.name.localeCompare(b.name,"pt-BR") || a.id.localeCompare(b.id));
}

export async function readBank(env:FinanceEnv, bank:Bank, month:string, transport:typeof fetch=fetch):Promise<BankData> {
  const itemId=itemFor(env,bank), loansId=loanItemFor(env,bank);
  if ((!itemId && !loansId) || !hasCredentials(env)) return emptyBank(bank);
  const data=emptyBank(bank,itemId ? "ok" : "missing");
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
          await readAccounts(client,itemId,item,month,data,notes);
        } catch (error) {
          data.state="error";
          notes.add(connectionError(error));
        }
      })(),
      (async () => {
        if (!loanItem || !loansId) return;
        try {await readLoans(client,loansId,await loanItem,month,data);}
        catch {data.loanNotice="Não foi possível consultar a conexão de empréstimos.";}
      })()
    ]);
  } catch (error) {
    return emptyBank(bank,"error",[connectionError(error)]);
  }
  data.tx=Array.from(new Map(data.tx.map(x=>[x.id,x])).values());
  data.bills=Array.from(new Map(data.bills.map(x=>[x.id,x])).values()).sort((a,b)=>a.date.localeCompare(b.date));
  data.warnings=[...notes];
  return data;
}
function connectionError(error:unknown) {
  return error instanceof ProviderError && [401,403].includes(error.status)
    ? "Revise as credenciais e a autorização no Meu Pluggy."
    : "Consulta indisponível. Confira a conexão e tente novamente.";
}
