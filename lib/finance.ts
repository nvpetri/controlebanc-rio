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
export type Tx = {id: string; bank: Bank; title: string; date: string; cents: number; rail: "bank" | "card"; pending: boolean; scheduled?: boolean; loanPayment?: boolean; salary?:boolean; billPayment?:boolean; accountId?:string; cardId?: string; billId?: string; billMonth?: string; cycleEstimated?:boolean; installment?: {number:number; total:number}; internal: boolean; ref?: string};
export type Bill = {id: string; cardId?:string; title: string; bank: Bank; date: string; cents: number; closing?:string|null; settled?:boolean};
export type Loan = {id: string; title: string; bank: Bank; balance: number | null; installments: number | null; end: string | null; installmentsDue?: Bill[]};
export type Card = {id:string; bank:Bank; name:string; lastFour:string; balance:number|null; limit:number|null; available:number|null; due:string|null; closing?:string|null; cycleCents?:Record<string,number>;
  activity?:Tx[]; invoices?:Bill[]; transactionsUnavailable?:boolean; billsUnavailable?:boolean};
export type BankData = {bank: Bank; state: "ok" | "missing" | "error"; balance: number | null; tx: Tx[]; planningTx?:Tx[]; cards: Card[]; bills: Bill[]; loans: Loan[]; loanNotice?:string; warnings: string[]; asOf: string | null};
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
export function dayInMonth(month:string, day:number) {
  const last = new Date(Date.parse(moveMonth(month,1)+"-01T00:00:00Z")-1).getUTCDate();
  return month+"-"+String(Math.min(day,last)).padStart(2,"0");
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
  return {date:dayInMonth(month,Number(last.slice(-2))), estimated:true};
}
export function cardClosingForMonth(card:Card, month:string) {
  const pairs = (card.invoices ?? []).map(b=>({due:b.date,closing:b.closing}));
  if (card.due && card.closing) pairs.push({due:card.due,closing:card.closing});
  const usable=pairs.filter((p): p is {due:string;closing:string} =>
    !!p.closing && p.closing<=p.due && p.closing.slice(0,7)>=moveMonth(p.due.slice(0,7),-1));
  const exact=usable.find(p=>p.due.startsWith(month));
  if (exact) return {date:exact.closing,estimated:false};
  const previous=usable.find(p=>p.due.startsWith(moveMonth(month,-1)));
  return previous ? {date:dayInMonth(moveMonth(previous.closing.slice(0,7),1),Number(previous.closing.slice(-2))),estimated:true} : null;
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
    ["picpay","Supermercado", -18460,0],
    ["nubank","Farmácia", -8680,1,"card"],["mercadopago","Venda recebida",28600,1],
    ["itau","Pix para minha conta Nubank",-35000,2,"bank",true],
    ["nubank","Pix da minha conta Itaú",35000,2,"bank",true],["nubank","Pagamento de fatura",-36580,3],
    ["itau","Transporte",-3640,4],["mercadopago","Cafeteria",-2490,4],
  ];
  const rows = month > current ? [] : amounts.map(([bank,title,cents,back,rail="bank",internal=false,pending=false],i): Tx => ({
    id:"demo:"+month+":"+i,bank,title,cents,rail,internal,pending,date:date(Math.max(1,latest-back)),
  }));
  const data:BankData[]=bankIds.map(bank=>({...emptyBank(bank,"ok"),balance:base[bank],asOf:today,tx:rows.filter(t=>t.bank===bank)}));
  const due: Due[] = [
    {id:"demo-internet-"+current,title:"Internet residencial",bank:"picpay",kind:"conta",cents:11990,date:current+"-05",paid:false},
    {id:"demo-fatura-"+current,title:"Fatura Nubank",bank:"nubank",kind:"cartao",cents:64570,date:current+"-10",paid:false},
    {id:"demo-credito-"+current,title:"Crédito pessoal · parcela 4 de 12",bank:"itau",kind:"emprestimo",cents:47000,date:current+"-15",paid:false},
  ];
  const itau = data.find(b => b.bank === "itau")!;
  const invoice:Bill={id:"itau:bill:demo-"+month,cardId:"demo-itau",bank:"itau",title:"Fatura Itaú",date:date(24),closing:date(15),cents:24890};
  itau.bills.push(invoice);
  const next=moveMonth(month,1), previous=moveMonth(month,-1);
  const installment:Tx={id:"demo-parcela-"+next,cardId:"demo-itau",bank:"itau",title:"Livraria",
    date:next+"-02",billMonth:next,cents:-3900,rail:"card",pending:true,internal:false,installment:{number:2,total:3}};
  itau.cards.push({id:"demo-itau",bank:"itau",name:"Visa Platinum",lastFour:"4321",balance:24890,
    limit:250000,available:225110,due:invoice.date,invoices:[invoice],activity:[installment]});
  const nubank=data.find(b=>b.bank==="nubank")!;
  const purchases=nubank.tx.filter(t=>t.rail==="card");
  for (const row of purchases) {row.cardId="demo-nu";row.billMonth=month;row.pending=true;}
  nubank.cards.push({id:"demo-nu",bank:"nubank",name:"Gold",lastFour:"5678",balance:8680,
    limit:150000,available:141320,due:previous+"-20",invoices:[],activity:purchases});
  for (const b of data) b.planningTx=[...b.tx];
  for (let offset=-3;offset<=1;offset++) {
    const period=moveMonth(month,offset);
    for (const [bank,title,when,cents] of [
      ["itau","Salário",5,230000],["itau","Adiantamento salarial",20,110000],
      ["mercadopago","Parcela de empréstimo",12,-28500]
    ] as const) {
      const date=dayInMonth(period,when);
      if (date>today) continue;
      const account=data.find(b=>b.bank===bank)!;
      const tx:Tx={id:"demo:"+bank+":"+date,bank,title,date,cents,rail:"bank",pending:false,internal:false,
        salary:cents>0,loanPayment:cents<0};
      account.planningTx!.push(tx);
      if (period===month) account.tx.push(tx);
    }
  }
  return {data,due};
}

export function bankSuggestions(data: BankData[], transactions: Tx[], today: string): Due[] {
  const candidates: Due[] = [];
  for (const bank of data) {
    for (const bill of bank.bills) if (!bill.settled) candidates.push({...bill, kind:"cartao", paid:false});
    for (const loan of bank.loans) {
      for (const installment of loan.installmentsDue ?? []) {
        candidates.push({...installment, kind:"emprestimo", paid:false});
      }
    }
  }
  for (const tx of transactions) {
    if (tx.rail !== "bank" || !tx.scheduled || tx.internal || tx.cents >= 0 || tx.date < today) continue;
    candidates.push({id:tx.bank+":scheduled:"+tx.id, bank:tx.bank, title:tx.title, date:tx.date,
      cents:-tx.cents, kind:tx.loanPayment ? "emprestimo" : "conta", paid:false});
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
