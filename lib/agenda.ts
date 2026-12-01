import {banks, cardClosingForMonth, cardDueForMonth, cardTitle, classify, dayInMonth, money, moveMonth,
  type Bank, type BankData, type Bill, type Due, type Kind, type Tx} from "./finance";

type Source = "manual" | "invoice" | "cycle" | "scheduled" | "contract" | "history";
type Closing = {date:string; estimated:boolean};
type ScheduledPart = {id:string;date:string;bank:Bank;cents:number};
export type AgendaEntry = {
  id:string; bank:Bank; title:string; date:string; cents:number|null; kind:Kind; paid:boolean; source:Source;
  estimatedDate?:boolean; closing?:Closing|null; savedId?:string; bankPaid?:boolean; debitBank?:Bank;
  cardId?:string; lastFour?:string; originalCents?:number; basis?:string; funding?:ScheduledPart[];
};
export type Income = {id:string; bank:Bank; title:string; date:string; cents:number; state:"received"|"scheduled"|"forecast"};
const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
const ordinal=/\b(?:parc(?:ela)?\.?\s*)?(\d{1,3})\s*(?:\/|\bde\b)\s*(\d{1,3})\b/i;
const titleKey=(s:string)=>fold(s).replace(ordinal," ").replace(/\s+/g," ").trim();
const day=(date:string)=>Number(date.slice(-2));
const stamp=(date:string)=>Date.parse(date+"T12:00:00Z");
const dayDiff=(a:string,b:string)=>(stamp(a)-stamp(b))/86400000;
const median=(nums:number[])=>{
  const sorted=[...nums].sort((a,b)=>a-b), middle=Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[middle] : Math.round((sorted[middle-1]+sorted[middle])/2);
};
const byDate=(a:{date:string;title:string},b:{date:string;title:string})=>
  a.date.localeCompare(b.date)||a.title.localeCompare(b.title,"pt-BR");

function recurringType(t:Tx) {
  if (t.internal || t.rail!=="bank" || !t.cents || t.billPayment) return null;
  if (t.cents>0) return t.salary ? "salary" : null;
  if (t.loanPayment) return "emprestimo";
  const label=fold(t.title);
  if (/\b(?:aluguel|condominio|mensalidade|internet|energia|conta de (?:agua|luz|gas)|saneamento|telefonia|seguro|assinatura|plano de saude)\b/.test(label)) return "conta";
  // A named biller can recur. A generic boleto, Pix or card purchase identifies no obligation.
  if (/^(?:pagamento (?:de )?boleto|boleto|debito automatico)\s*[-:·]?\s+[a-z]{3}/.test(label) &&
      !/^(?:(?:pagamento (?:de )?boleto|boleto)(?: bancario| de cobranca)?|debito automatico(?: em conta)?)$/.test(label)) return "conta";
  return null;
}

function recurringEntries(transactions:Tx[], months:string[], today:string) {
  const series=new Map<string,Tx[]>(), expenses:AgendaEntry[]=[], income:Income[]=[];
  const inWindow=(t:Tx)=>months.includes(t.date.slice(0,7));
  for (const tx of transactions) {
    const kind=recurringType(tx);
    if (!kind || (tx.pending && !tx.scheduled)) continue;
    if (kind==="salary" && inWindow(tx) && (tx.pending || tx.date<=today)) {
      income.push({id:tx.id,bank:tx.bank,title:tx.title,date:tx.date,cents:tx.cents,state:tx.pending?"scheduled":"received"});
    }
    // An employer may use the same description for payroll and the mid-month advance.
    const slot=kind==="salary" ? (day(tx.date)<=15?"first":"second") : "";
    const key=JSON.stringify([tx.bank,tx.accountId,kind,titleKey(tx.title),slot]);
    const list=series.get(key)??[]; list.push(tx); series.set(key,list);
  }
  for (const [key,rows] of series) {
    for (const month of months) {
      const history=rows.filter(t=>!t.pending && t.date<=today && t.date.slice(0,7)<month).sort(byDate);
      const last=history.at(-1);
      if (!last) continue;
      const latest=last.date.slice(0,7);
      if (latest<moveMonth(month,-2)) continue;
      const samples:Tx[]=[];
      for (let i=0;i<3;i++) {
        const inPeriod=history.filter(t=>t.date.startsWith(moveMonth(latest,-i)));
        if (inPeriod.length!==1) break;
        samples.push(inPeriod[0]);
      }
      if (samples.length<2) continue;
      const days=samples.map(t=>day(t.date)), amounts=samples.map(t=>Math.abs(t.cents));
      if (Math.max(...days)-Math.min(...days)>6 || Math.max(...amounts)>1.6*Math.min(...amounts)) continue;
      const kind=recurringType(last)!;
      const actual=rows.filter(t=>t.date.startsWith(month));
      if (actual.length) {
        if (kind!=="salary") for (const t of actual.filter(t=>!t.pending && t.date<=today))
          expenses.push({id:t.bank+":scheduled:"+t.id,bank:t.bank,title:t.title,date:t.date,cents:-t.cents,kind,paid:true,source:"scheduled"});
        continue;
      }
      const expectedDay=median(days), date=dayInMonth(month,expectedDay);
      const nextAfterSample=moveMonth(latest,1);
      if (date<today && (kind==="salary" || month!==today.slice(0,7))) continue;
      if (month!==nextAfterSample && dayInMonth(nextAfterSample,expectedDay)<today) continue;
      const fraction=ordinal.exec(last.title);
      if (fraction && Number(fraction[1])+(month===nextAfterSample?1:2)>Number(fraction[2])) continue;
      const common={id:"forecast:"+key+":"+month,bank:last.bank,title:last.title,date,cents:median(amounts)};
      if (kind==="salary") income.push({...common,state:"forecast"});
      else {
        const nextNumber=fraction ? Number(fraction[1])+(month===nextAfterSample?1:2) : 0;
        const title=fraction ? last.title.replace(ordinal,part=>part.replace(/\d{1,3}/,String(nextNumber))) : last.title;
        expenses.push({...common,title,kind,source:"history",paid:false,basis:"Histórico de "+samples.length+" meses"});
      }
    }
  }
  return {expenses,income:income.sort(byDate)};
}

function cardEntries(bank:BankData, months:string[], today:string) {
  const entries=new Map<string,AgendaEntry>();
  const previous=moveMonth(months[0],-1);
  function addBill(bill:Bill, lastFour?:string, closing?:Closing|null) {
    if ((!months.includes(bill.date.slice(0,7)) && !bill.date.startsWith(previous)) || !Number.isSafeInteger(bill.cents) || bill.cents<=0) return;
    entries.set(bill.id,{...bill,kind:"cartao",paid:!!bill.settled,source:"invoice",lastFour,
      closing:bill.closing ? {date:bill.closing,estimated:false} : closing});
  }
  for (const bill of bank.bills) addBill(bill);
  for (const card of bank.cards) {
    const invoices=card.invoices??bank.bills.filter(b=>b.cardId===card.id);
    for (const bill of invoices) addBill(bill,card.lastFour,cardClosingForMonth(card,bill.date.slice(0,7)));
    for (const month of months) {
      if (invoices.some(b=>b.date.startsWith(month))) continue;
      const due=cardDueForMonth(card,month,today.slice(0,7));
      if (!due) continue;
      const known=card.cycleCents?.[month];
      const purchases=card.activity?.filter(t=>t.billMonth===month && !t.billPayment)??[];
      const partial=known??(purchases.length ? purchases.reduce((sum,t)=>sum-t.cents,0) : null);
      entries.set(card.id+month,{id:bank.bank+":cycle:"+card.id+":"+month,bank:bank.bank,cardId:card.id,lastFour:card.lastFour,
        title:"Fatura · "+cardTitle(card),date:due.date,cents:partial===null?null:Math.max(0,partial),
        estimatedDate:due.estimated,closing:cardClosingForMonth(card,month),kind:"cartao",paid:false,source:"cycle"});
    }
  }
  return [...entries.values()];
}

function namesIssuer(tx:Tx,e:AgendaEntry) {
  const title=fold(tx.title);
  return title.includes(fold(banks[e.bank].name)) || (!!e.lastFour && new RegExp("\\b"+e.lastFour+"\\b").test(title));
}

function reconcileBankDebits(entries:AgendaEntry[], txs:Tx[], months:string[], today:string) {
  const scheduled:AgendaEntry[]=[];
  const debits=txs.filter(t=>t.rail==="bank" && t.cents<0 && !t.internal && (t.pending?t.scheduled:t.date<=today));
  const match=(tx:Tx,entry:AgendaEntry)=>{
    if (entry.cents===null || (tx.pending && entry.paid)) return false;
    if (entry.source==="contract") return tx.loanPayment && tx.bank===entry.bank && tx.date===entry.date && entry.cents===-tx.cents;
    if (entry.source!=="invoice" || !tx.billPayment || (!tx.pending && entry.originalCents)) return false;
    if (entry.cents!==-tx.cents && !(tx.pending && -tx.cents<entry.cents && namesIssuer(tx,entry))) return false;
    const explicitIssuer=Object.values(banks).some(b=>fold(tx.title).includes(fold(b.name)));
    return dayDiff(tx.date,entry.date)>=-10 && dayDiff(tx.date,entry.date)<=5 &&
      (namesIssuer(tx,entry) || (!explicitIssuer && tx.bank===entry.bank));
  };
  const pairs=new Map<string,AgendaEntry>();
  const matches=new Map<string,Tx[]>();
  for (const t of debits.filter(t=>t.billPayment || t.loanPayment)) {
    const eligible=entries.filter(e=>match(t,e));
    if (eligible.length!==1) continue;
    pairs.set(t.id,eligible[0]);
    const group=matches.get(eligible[0].id)??[];
    group.push(t); matches.set(eligible[0].id,group);
  }
  for (const e of entries) {
    const group=matches.get(e.id)??[];
    const posted=group.filter(t=>!t.pending);
    if (posted.length===1) {e.paid=true; e.debitBank=posted[0].bank;}
    const pending=group.filter(t=>t.pending);
    const sum=pending.reduce((s,t)=>s-t.cents,0);
    if (!e.paid && pending.length && e.cents!==null && sum<=e.cents) {
      e.funding=pending.map(t=>({id:t.bank+":scheduled:"+t.id,date:t.date,bank:t.bank,cents:-t.cents}));
      if (pending.length===1 && sum===e.cents) e.debitBank=pending[0].bank;
    }
  }
  for (const t of debits) {
    if (!t.pending || !months.includes(t.date.slice(0,7))) continue;
    const e=pairs.get(t.id);
    if (e?.funding) continue;
    scheduled.push({id:t.bank+":scheduled:"+t.id,bank:t.bank,title:t.title,date:t.date,cents:-t.cents,
      kind:t.loanPayment?"emprestimo":t.billPayment?"cartao":"conta",source:"scheduled",paid:false});
  }
  return scheduled;
}

function applyCardPayments(entries:AgendaEntry[], txs:Tx[], today:string) {
  const amounts=new Map<string,number>();
  for (const t of txs) {
    if (t.rail!=="card" || !t.billPayment || t.pending || t.cents<=0 || t.date>today) continue;
    const possible=entries.filter(e=>e.source==="invoice" && t.bank===e.bank && t.cardId===e.cardId &&
      t.date>=(e.closing && !e.closing.estimated ? e.closing.date : e.date) && dayDiff(t.date,e.date)<=5);
    if (possible.length===1) amounts.set(possible[0].id,(amounts.get(possible[0].id)??0)+t.cents);
  }
  for (const e of entries) {
    const paid=amounts.get(e.id);
    if (!paid || e.paid || e.cents===null || paid>e.cents) continue;
    if (paid===e.cents) e.paid=true;
    else { e.originalCents=e.cents; e.cents-=paid; }
  }
}

function mergeSaved(entries:AgendaEntry[], saved:Due[], transactions:Tx[]) {
  for (const entry of entries) if (entry.paid) entry.bankPaid=true;
  const indexed=new Map(entries.map(e=>[e.id,e]));
  for (const entry of entries) for (const part of entry.funding??[])
    if (part.cents===entry.cents && !indexed.has(part.id)) indexed.set(part.id,entry);
  const posted=new Set(transactions.filter(t=>t.rail==="bank" && !t.pending).map(t=>t.bank+":scheduled:"+t.id));
  const unlinked=saved.filter(d=>!indexed.has(d.id));
  const available=entries.filter(e=>!saved.some(d=>d.id===e.id));
  function same(a:Due,b:AgendaEntry) {
    return a.bank===b.bank && a.kind===b.kind && a.date===b.date && a.cents===b.cents &&
      (titleKey(a.title)===titleKey(b.title) || (a.kind==="cartao" && (b.source==="invoice"||b.source==="cycle")));
  }
  const result=[...entries];
  for (const d of saved) {
    let match=indexed.get(d.id);
    if (!match) {
      const options=available.filter(e=>same(d,e));
      if (options.length===1 && unlinked.filter(x=>same(x,options[0])).length===1) match=options[0];
    }
    if (match) {
      match.savedId=d.id; match.title=d.title; match.paid ||= d.paid || posted.has(d.id);
      // A saved amount may already account for a payment or a user correction.
      if (!match.originalCents || d.cents!==match.originalCents) match.cents=d.cents;
      match.date=d.date;
    } else result.push({...d,savedId:d.id,source:"manual",paid:d.paid||posted.has(d.id),bankPaid:posted.has(d.id)});
  }
  return result.sort(byDate);
}

export function buildAgenda(data:BankData[], saved:Due[], overrides:Record<string,boolean>, month:string, today:string) {
  const months=[month,moveMonth(month,1)];
  const unique=new Map<string,Tx>();
  for (const bank of data) for (const t of [...bank.tx,...(bank.planningTx??[])]) {
    if (!unique.has(t.id) || !t.pending) unique.set(t.id,t);
  }
  const rows=[...unique.values()];
  const refKey=(t:Tx)=>JSON.stringify([t.bank,t.accountId,t.ref,t.cents]);
  const postedRefs=new Set(rows.filter(t=>t.ref && !t.pending && t.rail==="bank" && t.date<=today).map(refKey));
  const transactions=classify(rows.filter(t=>!t.pending || !t.ref || t.rail!=="bank" || !postedRefs.has(refKey(t))),overrides);
  const entries=data.flatMap(b=>cardEntries(b,months,today));
  const contractIds=new Set<string>();
  for (const bank of data) for (const loan of bank.loans) for (const part of loan.installmentsDue??[]) {
    if (contractIds.has(part.id) || !months.includes(part.date.slice(0,7))) continue;
    entries.push({...part,closing:undefined,kind:"emprestimo",source:"contract",paid:false});
    contractIds.add(part.id);
  }
  const recurring=recurringEntries(transactions,months,today);
  applyCardPayments(entries,transactions,today);
  const scheduled=reconcileBankDebits(entries,transactions,months,today);
  for (const bill of scheduled) {
    // A named scheduled card payment is stronger evidence than a partial cycle for the same card.
    const cards=entries.filter(e=>e.source==="cycle" && e.date===bill.date && bill.kind==="cartao" &&
      (e.bank===bill.bank || fold(bill.title).includes(fold(banks[e.bank].name))));
    if (cards.length===1 && scheduled.filter(b=>b.kind==="cartao" && b.bank===bill.bank && b.date===bill.date).length===1 &&
        (cards[0].cents===null || cards[0].cents===bill.cents)) {
      Object.assign(cards[0],{source:"scheduled",id:bill.id,cents:bill.cents,debitBank:bill.bank,estimatedDate:false});
    } else entries.push(bill);
  }
  for (const entry of recurring.expenses) {
    if (entries.some(e=>e.bank===entry.bank && e.kind===entry.kind &&
      (e.source==="contract" || e.source==="scheduled") && Math.abs(dayDiff(e.date,entry.date))<=4 &&
      (entry.cents===e.cents || titleKey(entry.title)===titleKey(e.title)))) continue;
    entries.push(entry);
  }
  return {entries:mergeSaved(entries,saved,transactions),income:recurring.income};
}

export function planningGaps(data:BankData[],month:string,today:string) {
  const gaps:string[]=[];
  for (const bank of data) {
    for (const card of bank.cards) {
      const invoices=card.invoices??bank.bills.filter(b=>b.cardId===card.id);
      if (invoices.some(b=>b.date.startsWith(month))) continue;
      const activity=card.activity??[];
      const unassigned=activity.filter(t=>!t.billMonth && t.pending && t.date.startsWith(month));
      if (!cardDueForMonth(card,month,today.slice(0,7)) && (card.balance || activity.some(t=>t.billMonth===month) || unassigned.length))
        gaps.push(cardTitle(card)+" · vencimento ainda sem data.");
      if (unassigned.length) gaps.push(cardTitle(card)+" · "+unassigned.length+
        (unassigned.length===1?" compra sem ciclo definido":" compras sem ciclo definido")+" ("+
        money(unassigned.reduce((s,t)=>s-t.cents,0))+").");
    }
    for (const loan of bank.loans) {
      if ((loan.balance || loan.installments) && !loan.installmentsDue?.some(i=>i.date.startsWith(month)))
        gaps.push(banks[bank.bank].name+" · "+loan.title+" · contrato sem data e valor de parcela para o mês.");
    }
    if (!bank.loans.length && bank.planningTx?.some(t=>t.loanPayment && !t.internal))
      gaps.push(banks[bank.bank].name+" · há débito de empréstimo no extrato. O banco ainda não forneceu um cronograma de parcelas.");
  }
  return gaps;
}

export const isEstimate=(e:AgendaEntry)=>e.source==="cycle" || e.source==="history";
export const awaitingReceipt=(e:AgendaEntry,today:string)=>!e.paid && !e.savedId && e.date<today;
export function reserveWindow(entries:AgendaEntry[], income:Income[], start:string, today:string, bank?:Bank) {
  const next=income.find(i=>i.date>start);
  const end=next ? new Date(stamp(next.date)-86400000).toISOString().slice(0,10) : dayInMonth(start.slice(0,7),31);
  const allocations=entries.filter(e=>!e.paid).flatMap(e=>{
    if (!e.funding?.length || e.cents===null) return [e];
    const assigned=e.funding.reduce((s,p)=>s+p.cents,0);
    if (assigned>e.cents) return [e];
    const parts:AgendaEntry[]=e.funding.map(p=>({...e,id:p.id,debitBank:p.bank,cents:p.cents,
      date:p.date<e.date?p.date:e.date,source:"scheduled",funding:undefined}));
    if (e.cents>assigned) parts.push({...e,cents:e.cents-assigned,funding:undefined});
    return parts;
  });
  const rows=allocations.filter(e=>(!bank || (e.debitBank??e.bank)===bank) && e.date<=end &&
    (e.date>=start || (start===today && !!e.savedId && e.date<start))).sort(byDate);
  const known=rows.filter(e=>e.cents!==null), estimated=known.filter(isEstimate).reduce((s,e)=>s+e.cents!,0);
  return {end,next,rows,total:known.reduce((s,e)=>s+e.cents!,0),estimated,unknown:rows.length-known.length};
}
