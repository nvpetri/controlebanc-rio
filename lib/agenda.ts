import {loanContractNumber,loanFunding,loanMovement} from "./loan-payments";
import {bankSourceId, bankSuggestions, cardDueForMonth, cardTitle, moveMonth,
  type Bank, type BankData, type Bill, type Card, type Due, type Kind, type LoanFunding, type Payday, type Tx} from "./finance";

export type AgendaEntry = {
  id:string; bank:Bank; kind:Kind; title:string; month:string; date:string|null; cents:number|null;
  source:"manual"|"bill"|"scheduled"|"loan"|"forecast"; note:string; paid:boolean; bankPaid?:boolean;
  estimated?:boolean; verify?:boolean; closing?:string|null; saved?:Due; faceCents?:number; funding?:LoanFunding;
};

function fromDue(d:Due):AgendaEntry {
  const pdf=d.id.startsWith("pdf:");
  return {...d,month:d.date.slice(0,7),source:"manual",note:pdf?"Parcela do contrato em PDF":"Cadastrado na agenda",
    funding:pdf?loanFunding(d.title):undefined,saved:d};
}
function fromBill(b:Bill,today:string):AgendaEntry {
  const estimated=b.paymentSource==="ledger" || b.paymentSource==="partial";
  const settled=!b.paymentUncertain && (b.remaining===0 || b.cents<=0);
  const remaining=b.paymentUncertain ? null : b.remaining ?? b.cents;
  const note=b.paymentSource==="partial" ? "Pagamentos informados · encargos a confirmar" :
    b.paymentUncertain ? "Pagamento com fatura a identificar · saldo a confirmar" :
    estimated ? "Saldo estimado pelos pagamentos do extrato" : settled ? "Sem saldo a pagar" :
    b.remaining!=null ? "Saldo apurado no ciclo seguinte" : "Valor emitido · baixa ainda não informada";
  return {...b,kind:"cartao",month:b.date.slice(0,7),faceCents:b.cents,cents:settled ? 0 : remaining,
    source:"bill",note,paid:settled,bankPaid:settled && !estimated,estimated:estimated || undefined,verify:!settled && b.date<today};
}
const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase().replace(/\s+/g," ");
function matches(a:AgendaEntry,b:AgendaEntry) {
  if (a.bank!==b.bank || a.kind!==b.kind || !a.date || a.date!==b.date || a.cents===null) return false;
  if (a.cents!==b.cents && !(a.source==="manual" && b.source==="bill" && a.cents===b.faceCents)) return false;
  if(a.kind==="emprestimo") {
    const left=loanContractNumber(a.title),right=loanContractNumber(b.title);
    if(left && right && left!==right) return false;
  }
  return a.kind!=="conta" || fold(a.title)===fold(b.title);
}
// A match without a shared bank ID must be unambiguous in both directions.
function uniqueMatch(row:AgendaEntry, pool:AgendaEntry[], peers:AgendaEntry[]) {
  const candidates=pool.filter(other=>matches(row,other));
  return candidates.length===1 && peers.filter(other=>matches(other,candidates[0])).length===1 ? candidates[0] : undefined;
}

// Project only the immediately following installment of an identifiable purchase.
function installmentForecastCents(activity:Tx[],month:string) {
  const previous=moveMonth(month,-1);
  const anchors=activity.filter(t=>t.billMonth===previous && t.cents<0 && t.installment && t.installment.number<t.installment.total);
  const merchant=(t:Tx)=>fold(t.title).replace(/\s+(?:parcela\s+)?\d{1,3}\s*\/\s*\d{1,3}$/, "").trim();
  let cents=0;
  for (const a of anchors) {
    const name=merchant(a);
    if (!name || anchors.filter(t=>merchant(t)===name && t.installment?.total===a.installment!.total).length!==1) continue;
    // A possibly corresponding row without a cycle also blocks the estimate.
    const reported=activity.some(t=>t.id!==a.id && t.cents<0 && (!t.billMonth || t.billMonth===month) &&
      (merchant(t)===name || (t.installment?.number===a.installment!.number+1 &&
        t.installment?.total===a.installment!.total && t.cents===a.cents)));
    if (!reported) cents-=a.cents;
  }
  return cents;
}

export function openCycleEstimate(card:Card,period:string) {
  const direct=card.due?.startsWith(period) ? card.openAmount : null;
  if (direct!=null) return {amount:Math.max(0,direct),basis:"Saldo da fatura em aberto"};
  if (card.uncertainPaymentMonths?.includes(period)) return {amount:null,basis:"Pagamento com fatura a identificar"};
  if(card.bank==="nubank" && card.transactionsUnavailable) return {amount:null,basis:"Consulta incompleta das compras do ciclo"};
  const projected=card.transactionsUnavailable || card.bank==="nubank" ? 0 : installmentForecastCents(card.activity ?? [],period);
  const purchases=card.cycleAmounts?.[period];
  const paid=(card.cyclePayments?.[period] ?? []).reduce((sum,p)=>sum+p.cents,0);
  const amount=purchases===undefined && !projected ? null : Math.max(0,(purchases ?? 0)+projected-Math.max(0,paid));
  const basis=paid ? "Estimativa pelas compras e pagamentos do ciclo" : projected ?
    "Estimativa com parcelas previstas para o ciclo" : "Estimativa pelas compras do ciclo";
  return {amount,basis};
}

export function buildAgenda(banks:BankData[], transactions:Tx[], saved:Due[], month:string, today:string, overrides:Record<string,boolean>={}):AgendaEntry[] {
  const next=moveMonth(month,1), current=today.slice(0,7);
  const entries=new Map<string,AgendaEntry>();
  for (const bank of banks) {
    const invoices=new Map<string,Bill>();
    for (const bill of [...bank.bills,...bank.cards.flatMap(card=>card.invoices ?? [])]) invoices.set(bill.id,bill);
    for (const b of invoices.values()) entries.set(b.id,fromBill(b,today));
    for (const card of bank.cards) {
      for (const period of [month,next]) {
        if (period<current || [...invoices.values()].some(b=>b.cardId===card.id && b.date.startsWith(period))) continue;
        const due=cardDueForMonth(card,period,current);
        const {amount,basis}=openCycleEstimate(card,period);
        if (amount===0) continue;
        // A dated cycle without an invoice is still useful even when its amount is missing.
        const currentUnknown=period===month && period===current && card.balance!==null && card.balance>0;
        const explicitDue=due && !due.estimated && card.balance!==0;
        if (!explicitDue && amount===null && !currentUnknown) continue;
        const id=bank.bank+":cycle:"+card.id+":"+period;
        const title="Fatura · "+cardTitle(card);
        const closing=card.due===due?.date ? card.closing : null;
        const note=[amount!==null || card.uncertainPaymentMonths?.includes(period) ? basis : "Valor da fatura a confirmar",
          due?.estimated ? "vencimento estimado" : due ? "vencimento informado" : "dia a confirmar"].join(" · ");
        entries.set(id,{id,title,bank:bank.bank,kind:"cartao",source:"forecast",date:due?.date ?? null,month:period,
          cents:amount,closing,estimated:true,paid:false,verify:!!due && due.date<today,note});
      }
    }
  }

  const suggested=bankSuggestions(banks,transactions,today);
  const schedules:AgendaEntry[]=[];
  for (const d of suggested) {
    if (entries.has(d.id)) continue;
    const scheduled=d.id.startsWith(d.bank+":scheduled:");
    const entry:AgendaEntry={...d,month:d.date.slice(0,7),source:scheduled?"scheduled":"loan",
      note:scheduled?"Débito já agendado no banco":"Parcela informada pelo banco",verify:d.date<today};
    if (scheduled) schedules.push(entry);
    else entries.set(d.id,entry);
  }
  const obligations=[...entries.values()].filter(e=>!e.paid);
  const aliases=new Map<string,string>();
  for (const s of schedules) {
    const match=uniqueMatch(s,obligations,schedules);
    if (match) {
      match.note+=" · débito já agendado";
      aliases.set(s.id,match.id);
    } else entries.set(s.id,s);
  }
  for (const bank of banks) {
    for (const loan of bank.loans) {
      if (loan.funding && !loan.settledOn && loan.balance!==0) {
        const note=loan.funding==="payroll" ? "Desconto em folha" : "Desconto no FGTS";
        for (const installment of loan.installmentsDue ?? []) {
          const entry=entries.get(installment.id);
          if (entry) {entry.funding=loan.funding;entry.note=note;}
        }
        const first=loan.firstDue;
        if (first && first>=today && [month,next].includes(first.slice(0,7)) &&
          !loan.installmentsDue?.some(b=>b.date===first)) {
          const id=loan.id+":first:"+first;
          entries.set(id,{id,bank:loan.bank,title:loan.title,kind:"emprestimo",date:first,month:first.slice(0,7),cents:null,
            source:"loan",funding:loan.funding,paid:false,note:note+" · primeira parcela informada no contrato"});
        }
      }
      for (const p of loan.projections ?? []) {
        const cycle=p.date.slice(0,7);
        const reported=(loan.installmentsDue ?? []).some(d=>d.date===p.date) || schedules.some(d=>
          d.bank===bank.bank && d.kind==="emprestimo" && d.date===p.date && (p.cents===null || d.cents===p.cents));
        if (reported) continue;
        const id=loan.id+":forecast:"+cycle;
        entries.set(id,{id,title:loan.title,bank:bank.bank,kind:"emprestimo",month:cycle,date:p.date,cents:p.cents,
          estimated:true,paid:false,source:"forecast",note:p.cents===null ? "Data prevista pelo contrato · valor a confirmar" : "Previsão pelo contrato e parcelas anteriores"});
      }
    }
    const expenses=(bank.regularExpenses ?? []).filter(b=>!b.evidenceIds?.some(id=>overrides[id]));
    const contractRows=[...entries.values()].filter(e=>e.bank===bank.bank && e.kind==="emprestimo" &&
      (e.source==="loan" || e.source==="forecast" && e.id.startsWith(bank.bank+":loan:")));
    const sameInstallment=(expense:Bill, row:AgendaEntry)=>expense.kind==="emprestimo" && row.date===expense.date &&
      (row.cents===null ? fold(row.title)===fold(expense.title) : row.cents===expense.cents);
    for (const b of expenses) {
      const kind=b.kind ?? "conta";
      const candidates=contractRows.filter(e=>sameInstallment(b,e));
      const reported=candidates.length===1 && expenses.filter(other=>sameInstallment(other,candidates[0])).length===1;
      if (!reported) entries.set(b.id,{...b,month:b.date.slice(0,7),kind,source:"forecast",
        estimated:true,paid:false,note:b.evidenceIds?.length===2 ? "Previsão por duas parcelas mensais consecutivas" : "Previsão por três pagamentos mensais"});
    }
  }

  const manual=saved.filter(d=>!bankSourceId(d.id,d.bank)).map(fromDue);
  for(const row of manual) if(row.id.startsWith("pdf:") && row.date && row.date<today && !row.paid) row.verify=true;
  const bankRows=[...entries.values()];
  const posted=new Set(transactions.filter(t=>t.rail==="bank" && !t.pending && t.cents<0 && !t.internal).map(t=>t.bank+":scheduled:"+t.id));
  for (const bank of banks) {
    for (const id of bank.postedDebitIds ?? []) posted.add(bank.bank+":scheduled:"+id);
  }
  // Explicit links and paid flags take priority over inferred matches.
  const invoicesWithBalance=new Set(banks.flatMap(b=>[...b.bills,...b.cards.flatMap(c=>c.invoices ?? [])])
    .filter(b=>b.remaining!=null || b.paymentUncertain).map(b=>b.id));
  const claimed=new Set<string>();
  for (const d of saved.filter(d=>bankSourceId(d.id,d.bank))) {
    const id=aliases.get(d.id) ?? d.id;
    const existing=entries.get(id);
    if (existing) {
      existing.saved=d;
      existing.title=d.title;
      if (existing.source!=="bill" || !existing.bankPaid && !invoicesWithBalance.has(id)) {
        existing.cents=d.cents;
      }
      existing.date=d.date;
      existing.month=d.date.slice(0,7);
      existing.paid ||= d.paid || posted.has(d.id);
      existing.bankPaid ||= posted.has(d.id);
      if (existing.paid) existing.verify=false;
      claimed.add(id);
    } else {
      if (d.kind==="cartao") {
        const sameCard=[...entries.values()].filter(e=>e.source==="forecast" && e.kind==="cartao" &&
          e.bank===d.bank && e.month===d.date.slice(0,7) && fold(e.title)===fold(d.title));
        if (sameCard.length===1) entries.delete(sameCard[0].id);
      }
      const bankPaid=posted.has(d.id);
      const absentSchedule=!d.paid && !bankPaid && d.id.startsWith(d.bank+":scheduled:") &&
        d.date.slice(0,7)>=month && d.date.slice(0,7)<=next && banks.some(bank=>bank.bank===d.bank && bank.state==="ok");
      entries.set(d.id,{...fromDue(d),bankPaid,paid:bankPaid || d.paid,verify:absentSchedule,
        note:bankPaid ? "Débito efetivado no banco" : absentSchedule ? "Agendamento ausente na última consulta" : "Último valor salvo na agenda"});
    }
  }
  const unlinked=bankRows.filter(e=>entries.has(e.id) && !claimed.has(e.id));
  for (const row of manual) {
    const match=uniqueMatch(row,unlinked,manual);
    if(row.id.startsWith("pdf:") && row.date && !row.paid) {
      const ref=loanContractNumber(row.title);
      const debits=transactions.filter(t=>ref && t.bank===row.bank && !t.pending && !t.internal && t.loanPayment &&
        t.date===row.date && -t.cents===row.cents && loanContractNumber(t.title)===ref);
      if(debits.length===1) row.paid=true;
    }
    if (match) {
      if(row.id.startsWith("pdf:")) {match.estimated=false;match.funding=row.funding ?? match.funding;match.note=row.note;}
      match.saved=row.saved;
      match.title=row.title;
      match.paid ||= row.paid;
      if (match.paid) match.verify=false;
    } else entries.set(row.id,row);
  }
  const settlements=new Set(transactions.filter(t=>t.loanEvent==="settlement").map(t=>t.bank+":scheduled:"+t.id));
  return [...entries.values()].filter(e=>{
    if(e.kind!=="emprestimo") return true;
    const ref=loanContractNumber(e.title);
    return !e.paid && loanMovement({description:e.title},-1)?.event!=="settlement" && !settlements.has(e.id) && !(ref && banks.find(b=>b.bank===e.bank)?.closedLoanNumbers?.includes(ref));
  }).sort((a,b)=>(a.date ?? a.month+"-99").localeCompare(b.date ?? b.month+"-99") || a.title.localeCompare(b.title,"pt-BR"));
}

export function reserveTotals(entries:AgendaEntry[]) {
  let informed=0, forecast=0, unknown=0;
  for (const e of entries) {
    if (e.paid || e.verify || e.funding) continue;
    if (e.cents===null || !e.date) unknown++;
    else if (e.estimated) forecast+=e.cents;
    else informed+=e.cents;
  }
  return {informed,forecast,unknown};
}
const previousDay=(date:string)=>new Date(Date.parse(date+"T12:00:00Z")-86400000).toISOString().slice(0,10);

export function payPeriod(month:string,today:string,paydays:Payday[]) {
  const current=month===today.slice(0,7);
  const start=current ? today : month+"-01";
  const endOfMonth=previousDay(moveMonth(month,1)+"-01");
  const next=current ? paydays.filter(p=>p.date>today && p.date.slice(0,7)<=moveMonth(month,1))
    .sort((a,b)=>a.date.localeCompare(b.date) || Number(a.estimated)-Number(b.estimated))[0] : undefined;
  return {start,end:next ? previousDay(next.date) : endOfMonth,next};
}
