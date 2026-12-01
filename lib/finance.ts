export const banks = {
  itau: {name: "Itaú", mark: "itaú", color: "#a9430a", bg: "#fff0dd"},
  nubank: {name: "Nubank", mark: "nu", color: "#6b31a0", bg: "#f0e5fa"},
  picpay: {name: "PicPay", mark: "P", color: "#087048", bg: "#dff5e8"},
  infinitepay: {name: "InfinitePay", mark: "∞", color: "#beff61", bg: "#253319"},
  mercadopago: {name: "Mercado Pago", mark: "mp", color: "#056786", bg: "#daf3fb"},
} as const;
export type Bank = keyof typeof banks;
export const bankIds = Object.keys(banks) as Bank[];
export const isBank = (v: unknown): v is Bank => typeof v === "string" && Object.hasOwn(banks, v);
export const kinds = {conta: "Conta", cartao: "Fatura de cartão", emprestimo: "Parcela de empréstimo"} as const;
export type Kind = keyof typeof kinds;
export type Due = {id: string; bank: Bank; kind: Kind; title: string; date: string; cents: number; paid: boolean};
export type LoanFunding = "payroll" | "fgts";
export type LoanEvent = "release" | "settlement";
export type Tx = {id: string; bank: Bank; title: string; date: string; cents: number; rail: "bank" | "card"; pending: boolean; scheduled?: boolean; loanPayment?: boolean; loanEvent?:LoanEvent; loanFunding?:LoanFunding; cardPayment?: boolean; paymentReversal?:boolean; payroll?: boolean; recurringBill?: boolean; cardAdjustment?: boolean; cardId?: string; billId?: string; billMonth?: string; billPostDate?:string; installment?: {number:number; total:number}; internal: boolean; ref?: string};
export type PaymentDay = {date:string; cents:number};
export type Bill = {id: string; cardId?:string; closing?:string|null; remaining?:number|null; paymentSource?:"statement"|"partial"|"ledger"; payments?:PaymentDay[]; fees?:number; paymentUncertain?:boolean; kind?:Kind; title: string; bank: Bank; date: string; cents: number};
export type Loan = {id: string; title: string; bank: Bank; balance: number | null; installments: number | null; end: string | null; firstDue?:string|null; settledOn?:string|null;contractNumber?:string; funding?:LoanFunding; installmentsDue?: Bill[]; projections?: {date:string;cents:number|null}[]};
export type Card = {id:string; bank:Bank; name:string; lastFour:string; balance:number|null; limit:number|null; available:number|null; due:string|null;
  closing?:string|null; openAmount?:number|null; cycleAmounts?:Record<string,number>; cyclePayments?:Record<string,PaymentDay[]>; uncertainPaymentMonths?:string[]; activity?:Tx[]; invoices?:Bill[]; transactionsUnavailable?:boolean; billsUnavailable?:boolean};
export type Payday = {date:string; estimated:boolean};
export const personalLoanNotice = "O conector pessoal MeuPluggy não disponibiliza contratos de empréstimo.";
export type LoanPayment = Pick<Tx,"id"|"title"|"date"|"cents"|"loanEvent"|"loanFunding">;
export type BankData = {bank: Bank; state: "ok" | "missing" | "error"; balance: number | null; tx: Tx[]; cards: Card[]; bills: Bill[]; loans: Loan[]; loanNotice?:string; closedLoanNumbers?:string[]; previousLoanPayments?:LoanPayment[]; loanStatementPartial?:boolean; unassignedCardPayments?:PaymentDay[]; upcoming?:Tx[]; postedDebitIds?:string[]; regularExpenses?:(Bill & {evidenceIds?:string[]})[]; paydays?:Payday[]; warnings: string[]; asOf: string | null};
export type Mode = "demo" | "personal";
export const money = (cents: number) => (cents / 100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
export function localDay(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
}
export function validDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s+"T12:00:00Z");
  return Number.isFinite(+d) && d.toISOString().slice(0,10) === s;
}
export function moveMonth(m: string, n: number) {
  const d = new Date(m+"-15T12:00:00Z"); d.setUTCMonth(d.getUTCMonth()+n);
  return d.toISOString().slice(0,7);
}
export function cardTitle(card: Pick<Card,"bank"|"name"|"lastFour">) {
  const issuer = banks[card.bank].name;
  const fold = (s:string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const suffix = /^\d{4}$/.test(card.lastFour) ? card.lastFour : "";
  const name = suffix ? card.name.trim().replace(new RegExp("(?:^|[\\s(·–—-]+)(?:final\\s*|[•*x]+\\s*)?"+suffix+"\\)?$","i"),"").trim() : card.name.trim();
  const match = new RegExp("\\b"+fold(issuer)+"\\b").exec(fold(name));
  const model = (match ? name.slice(0,match.index)+" "+name.slice(match.index+issuer.length) : name)
    .replace(/^[\s·–—-]+|[\s·–—-]+$/g,"").replace(/\s+/g," ");
  const title = [issuer,model].filter(Boolean).join(" ");
  return suffix ? title+" · final "+suffix : title;
}
export function cardDueForMonth(card: Card, month: string, currentMonth: string) {
  if (card.due?.startsWith(month)) return {date:card.due, estimated:false};
  if (month < currentMonth) return null;
  const previous = moveMonth(month,-1);
  const dates = [card.due, ...(card.invoices ?? []).map(b => b.date)]
    .filter((d):d is string => !!d && d.startsWith(previous)).sort();
  const last = dates.at(-1);
  if (!last) return null;
  const lastDay = new Date(Date.parse(moveMonth(month,1)+"-01T00:00:00Z")-1).getUTCDate();
  const day = Math.min(Number(last.slice(-2)),lastDay);
  return {date:month+"-"+String(day).padStart(2,"0"), estimated:true};
}
export const monthName = (m: string) => new Intl.DateTimeFormat("pt-BR",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(m+"-15T12:00:00Z"));
export const showDate = (v: string) => new Intl.DateTimeFormat("pt-BR",{day:"2-digit",month:"short",timeZone:"UTC"}).format(new Date(v+"T12:00:00Z")).replace(" de "," ");
export function emptyBank(bank: Bank, state: BankData["state"]="missing", warnings: string[]=[]): BankData {
  return {bank,state,balance:null,tx:[],cards:[],bills:[],loans:[],warnings,asOf:null};
}
export function validateDue(d: unknown): d is Due {
  if (!d || typeof d !== "object") return false;
  const x = d as Due;
  return typeof x.id==="string" && /^[a-zA-Z0-9:_-]{1,150}$/.test(x.id) && isBank(x.bank) &&
    Object.hasOwn(kinds,x.kind) && typeof x.title==="string" && x.title.trim().length>0 && x.title.trim().length<=90 &&
    validDate(x.date) && Number.isSafeInteger(x.cents) && x.cents>0 && x.cents<=999999999999 && typeof x.paid==="boolean";
}
export function classify(txs: Tx[], overrides: Record<string, boolean>) {
  const refs = new Map<string,Tx[]>();
  for (const t of txs) if (t.ref && t.rail==="bank" && !t.pending) {
    const group = refs.get(t.ref) ?? []; group.push(t); refs.set(t.ref,group);
  }
  const paired = new Set<string>();
  for (const group of refs.values()) {
    if (group.length!==2) continue;
    const [a,b] = group;
    if (a.bank!==b.bank && a.cents!==0 && a.cents===-b.cents) {paired.add(a.id);paired.add(b.id);}
  }
  return txs.map(t => ({...t,internal:overrides[t.id] ?? (t.internal || paired.has(t.id))}));
}
export function cashTotals(txs: Tx[]) {
  let incoming=0, outgoing=0;
  for (const t of txs) {
    if(t.rail!=="bank" || t.pending || t.internal) continue;
    if(t.cents>0) incoming+=t.cents; else outgoing-=t.cents;
  }
  return {incoming,outgoing};
}
export function sampleData(month: string, today: string) {
  const current = today.slice(0,7);
  const latest = month === current ? Number(today.slice(-2)) : 26;
  const date = (d: number) => month+"-"+String(d).padStart(2,"0");
  const base: Record<Bank,number> = {itau:323040,nubank:160000,picpay:98565,mercadopago:60230,infinitepay:0};
  const amounts: [Bank,string,number,number,("bank"|"card")?,boolean?,boolean?][] = [
    ["itau","Salário",350000,0],["picpay","Supermercado", -18460,0],
    ["nubank","Farmácia", -8680,1,"card"],["mercadopago","Venda recebida",28600,1],
    ["itau","Pix para minha conta Nubank",-35000,2,"bank",true],
    ["nubank","Pix da minha conta Itaú",35000,2,"bank",true],["nubank","Pagamento de fatura",-36580,3],
    ["itau","Transporte",-3640,4],["mercadopago","Cafeteria",-2490,4],
  ];
  const rows = month > current ? [] : amounts.map(([bank,title,cents,back,rail="bank",internal=false,pending=false],i): Tx => ({
    id:"demo:"+month+":"+i,bank,title,cents,rail,internal,pending,date:date(Math.max(1,latest-back)),
  }));
  const data=bankIds.map(bank=>({...emptyBank(bank,"ok"),balance:base[bank],asOf:today,tx:rows.filter(t=>t.bank===bank)}));
  const due: Due[] = [
    {id:"demo-internet-"+current,title:"Internet residencial",bank:"picpay",kind:"conta",cents:11990,date:current+"-05",paid:false},
    {id:"demo-fatura-"+current,title:"Fatura Nubank",bank:"nubank",kind:"cartao",cents:64570,date:current+"-10",paid:false},
    {id:"demo-credito-"+current,title:"Crédito pessoal · parcela 4 de 12",bank:"itau",kind:"emprestimo",cents:47000,date:current+"-15",paid:false},
  ];
  const itau = data.find(b => b.bank === "itau")!;
  const invoice:Bill={id:"itau:bill:demo-"+month,cardId:"demo-itau",bank:"itau",title:"Fatura Itaú",date:date(24),closing:date(15),cents:24890};
  itau.bills.push(invoice);
  itau.paydays=[5,20].map(day=>({date:date(day),estimated:true})).concat({date:moveMonth(month,1)+"-05",estimated:true});
  const picpay=data.find(b=>b.bank==="picpay")!;
  picpay.tx.push({id:"demo:water:"+month,bank:"picpay",rail:"bank",date:date(3),title:"Conta de água",
    cents:-8250,internal:false,pending:date(3)>=today,scheduled:date(3)>=today});
  const next=moveMonth(month,1), previous=moveMonth(month,-1);
  const installment:Tx={id:"demo-parcela-"+next,cardId:"demo-itau",bank:"itau",title:"Livraria",
    date:next+"-02",billMonth:next,cents:-3900,rail:"card",pending:true,internal:false,installment:{number:2,total:3}};
  itau.cards.push({id:"demo-itau",bank:"itau",name:"Visa Platinum",lastFour:"4321",balance:24890,
    limit:250000,available:225110,due:invoice.date,invoices:[invoice],activity:[installment],cycleAmounts:{[next]:3900}});
  const nubank=data.find(b=>b.bank==="nubank")!;
  const purchases=nubank.tx.filter(t=>t.rail==="card");
  for (const row of purchases) {row.cardId="demo-nu";row.billMonth=month;row.pending=true;}
  nubank.cards.push({id:"demo-nu",bank:"nubank",name:"Gold",lastFour:"5678",balance:8680,
    limit:150000,available:141320,due:previous+"-20",invoices:[],activity:purchases,cycleAmounts:purchases.length ? {[month]:-purchases.reduce((sum,t)=>sum+t.cents,0)} : {}});
  return {data,due};
}

export function bankSuggestions(data: BankData[], transactions: Tx[], today: string): Due[] {
  const candidates: Due[] = [];
  for (const bank of data) {
    for (const bill of bank.bills) {
      if (!bill.paymentUncertain && (bill.remaining ?? bill.cents)>0)
        candidates.push({...bill, cents:bill.remaining ?? bill.cents, kind:"cartao", paid:false});
    }
    for (const loan of bank.loans) {
      for (const installment of loan.installmentsDue ?? []) {
        candidates.push({...installment, kind:"emprestimo", paid:false});
      }
    }
  }
  for (const tx of transactions) {
    if (tx.loanEvent==="settlement" || tx.rail !== "bank" || !tx.scheduled || tx.internal || tx.cents >= 0 || tx.date < today) continue;
    candidates.push({id:tx.bank+":scheduled:"+tx.id, bank:tx.bank, title:tx.title, date:tx.date,
      cents:-tx.cents, kind:tx.loanPayment ? "emprestimo" : tx.cardPayment ? "cartao" : "conta", paid:false});
  }
  const unique = new Map<string, Due>();
  for (const candidate of candidates) {
    candidate.title = candidate.title.slice(0,90);
    if (validateDue(candidate)) unique.set(candidate.id, candidate);
  }
  return [...unique.values()].sort((a,b) => a.date.localeCompare(b.date));
}
export const bankSourceId = (id:string, bank:Bank) =>
  ["bill","scheduled","installment"].some(type => id.startsWith(bank+":"+type+":"));
