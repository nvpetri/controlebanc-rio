import {banks, moveMonth, type Bank, type BankData, type Bill, type Card, type PaymentDay, type Tx} from "./finance";

const fold=(text:string)=>text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const paymentLabel=/^(?:(?:pagamento|pagto|pgto|pgt|debito)\.?\s+(?:(?:antecipado|parcial|total|recebido|efetuado)\s+)?(?:(?:da|de)\s+)?fatura\b|(?:fatura|pagamento)\s+(?:do\s+)?cartao\b|(?:fatura|pgto cartao)\s+(?:nubank|itaucard|credicard|visa|mastercard)\b|credit card (?:bill )?payment\b)/;
const reversalLabel=/\b(?:estorno|reversao|cancelamento|refund|reversal)\b/;
const excluded=/\b(?:cashback|reembolso|parcelamento|financiamento|seguro|juros|tarifa|cartao de debito|minimo sugerido|agendamento cancelado)\b/;

export function cardPaymentKind(t:{description?:string;descriptionRaw?:string;category?:string;operationType?:string}, card:boolean) {
  const labels=[t.description,t.descriptionRaw].filter((s):s is string=>!!s).map(fold);
  if (labels.some(s=>excluded.test(s))) return;
  const category=fold(t.category ?? "");
  const payment=t.operationType==="PAGAMENTO_FATURA" ||
    /^(?:credit card payment|pagamento (?:com cartao de credito|(?:de |da )?fatura(?: de cartao)?))$/.test(category) ||
    labels.some(s=>paymentLabel.test(s) || card && /^(?:pagamento recebido|payment received)$/.test(s) ||
      t.operationType==="CARTAO" && /\bfatura\b/.test(s));
  const reversed=labels.some(s=>reversalLabel.test(s)) || t.operationType==="ESTORNO";
  if (reversed) return payment || labels.some(s=>/\b(?:pagamento|pgto|pagto)\b.*\bfatura\b/.test(s)) ? "reversal" : undefined;
  if (t.operationType==="CASHBACK") return;
  return payment ? "payment" : undefined;
}

export function byPaymentDay(rows:PaymentDay[]):PaymentDay[] {
  const days=new Map<string,number>();
  for (const {date,cents} of rows) days.set(date,(days.get(date) ?? 0)+cents);
  return [...days].sort(([a],[b])=>a.localeCompare(b)).map(([date,cents])=>({date,cents}));
}

const daysApart=(first:string,second:string)=>(Date.parse(first)-Date.parse(second))/86400000;

function eligibleCards(row:Tx, cards:Card[], bank:Bank) {
  if (row.cardId) return cards.filter(c=>c.id===row.cardId);
  const label=fold(row.title);
  if (Object.entries(banks).some(([id,b])=>id!==bank && label.includes(fold(b.name))) ||
    /\b(?:santander|bradesco|caixa|banco do brasil|banco inter|c6|original|safra)\b/.test(label)) return [];
  const suffix=label.match(/\bfinal\s*[*•-]*\s*(\d{4})\b/);
  return suffix ? cards.filter(c=>c.lastFour===suffix[1]) : cards;
}

// The same payment can reach the card and the paying account on different days.
// Pair observations one-to-one. Two distinct credits on one card are two payments.
function uniquePayments(rows:Tx[], cards:Card[], bank:Bank) {
  const credits=rows.filter(t=>t.rail==="card");
  let debits=rows.filter(t=>t.rail==="bank");
  const paired=new Set<string>();
  const debitDates=new Map<string,string>();
  for (const match of ["reference","day","near"]) {
    debits=debits.filter(d=>{
      const possible=eligibleCards(d,cards,bank);
      const mirrors=credits.filter(c=>!paired.has(c.id) && possible.some(card=>card.id===c.cardId) &&
        c.cents===-d.cents && c.paymentReversal===d.paymentReversal && (!c.ref || !d.ref || c.ref===d.ref));
      const matches=mirrors.filter(c=>match==="reference" ? !!d.ref && d.ref===c.ref :
        match==="day" ? d.date===c.date : Math.abs(daysApart(d.date,c.date))<=3);
      if (!matches.length) return true;
      paired.add(matches[0].id);
      debitDates.set(matches[0].id,d.date);
      return false;
    });
  }
  return [...credits,...debits].map(t=>({...t,paidOn:debitDates.get(t.id) ?? t.date})).sort((a,b)=>
    a.date.localeCompare(b.date) || Number(!!a.paymentReversal)-Number(!!b.paymentReversal) || a.id.localeCompare(b.id));
}

function closingOf(bill:Bill, card:Card) {
  return bill.closing || (card.due===bill.date ? card.closing : null);
}

function targetFor(tx:Tx, card:Card):{bill?:Bill;open?:string} {
  const invoices=card.invoices ?? [];
  // A payment posted on statement N+1 services N. billId identifies the posting statement.
  const posting=tx.billId ? invoices.find(b=>b.id===tx.billId)?.date.slice(0,7) : tx.billMonth;
  if (tx.billId && !posting) return {};
  if (posting) {
    const period=moveMonth(posting,-1);
    const previous=invoices.filter(b=>b.date.startsWith(period));
    if (previous.length===1) {
      const bill=previous[0], close=closingOf(bill,card);
      if ((!close || tx.date>close) && bill.remaining!==0) return {bill};
    }
    // A balance already issued may include advances made before closing.
    if (previous.some(b=>b.remaining!==0) || invoices.some(b=>b.date.startsWith(posting))) return {};
  }
  const possible=invoices.filter(b=>{
    const close=closingOf(b,card);
    if (close && tx.date<=close) return false;
    const daysToDue=daysApart(b.date,tx.date);
    return daysToDue>=0 && (close ? true : daysToDue<=7);
  });
  if (possible.length===1) return {bill:possible[0]};
  if (possible.length) return {};
  if (!card.due) {
    if (posting && card.cycleAmounts?.[posting]!==undefined &&
      !invoices.some(b=>b.date.startsWith(posting) || b.date.startsWith(moveMonth(posting,-1)) && b.remaining!==0))
      return {open:posting};
    return {};
  }
  const period=card.due.slice(0,7);
  if (invoices.some(b=>b.date.startsWith(period)) || (posting && posting!==period)) return {};
  const previous=invoices.filter(b=>b.date.startsWith(moveMonth(period,-1)));
  // Without a payment reference, an outstanding older bill competes with an advance.
  // The payment on the previous due date still belongs to that previous bill.
  if (previous.length) {
    const last=previous[0];
    const afterClosing=card.closing && last.date<card.closing && card.closing<tx.date && tx.date<=card.due;
    if (previous.length!==1 || tx.date<=last.date || !(last.remaining===0 || last.remaining==null && afterClosing)) return {};
  }
  if (tx.date>card.due || tx.date<=moveMonth(period,-1)+"-01" || daysApart(card.due,tx.date)>31) return {};
  const subtotal=card.cycleAmounts?.[period];
  if (card.openAmount==null && subtotal===undefined) return {};
  return {open:period};
}

export function reconcileCardPayments(data:BankData, rows:Tx[], today:string) {
  const effective=rows.filter(t=>(t.cardPayment || t.paymentReversal) && !t.pending && !t.internal && t.date<=today);
  const payments=uniquePayments(effective,data.cards,data.bank);
  const matched=new Map<string,{date:string;cents:number;card:Card;bill?:Bill;open?:string;reversed?:boolean}>();
  const receipts=data.cards.flatMap(card=>(card.invoices ?? []).flatMap(bill=>
    (bill.payments ?? []).map(p=>({...p,card,bill,used:false}))));
  const unassigned:PaymentDay[]=[];
  for (const tx of payments) {
    const cards=eligibleCards(tx,data.cards,data.bank), cents=Math.abs(tx.cents);
    const card=cards.length===1 ? cards[0] : undefined;
    // Receipts have priority over the date heuristic, including when the next bill is fully paid.
    if (!tx.paymentReversal) {
      const matches=receipts.filter(p=>!p.used && cards.includes(p.card) && p.cents===cents &&
        Math.abs(daysApart(tx.date,p.date))<=3).sort((a,b)=>
        Math.abs(daysApart(tx.date,a.date))-Math.abs(daysApart(tx.date,b.date)));
      const first=matches[0];
      if (first && matches.every(p=>p.bill.id===first.bill.id || Math.abs(daysApart(tx.date,p.date))>Math.abs(daysApart(tx.date,first.date)))) {
        first.used=true;
        matched.set(tx.id,{date:tx.date,cents,card:first.card,bill:first.bill});
        continue;
      }
    }
    let target=card ? targetFor(tx,card) : {};
    if (tx.paymentReversal) {
      const originals=[...matched.values()].filter(p=>!p.reversed && p.card===card && p.cents===cents && p.date<=tx.date);
      if (originals.length===1) {
        originals[0].reversed=true;
        target=originals[0];
      } else target={};
    }
    const {bill,open}=target;
    if (card && (bill || open)) {
      const amount=tx.paymentReversal ? -cents : cents;
      matched.set(tx.id,{date:tx.date,cents:amount,card,bill,open});
      if (bill) {
        if (bill.cents<=0 || bill.remaining===0 && !tx.paymentReversal && bill.paymentSource==="statement") continue;
        bill.paymentSource="ledger";
        (bill.payments ??= []).push({date:tx.paidOn,cents:amount});
        const total=bill.payments.reduce((sum,p)=>sum+p.cents,0);
        bill.remaining=Math.max(0,bill.cents+(bill.fees ?? 0)-Math.max(0,total));
      } else if (open) {
        const cycle=card.cyclePayments ??= {};
        (cycle[open] ??= []).push({date:tx.paidOn,cents:amount});
      }
    } else {
      unassigned.push({date:tx.paidOn,cents:tx.paymentReversal ? -cents : cents});
      for (const c of cards) {
        for (const b of c.invoices ?? []) {
          const close=closingOf(b,c);
          if (b.paymentSource!=="statement" && b.cents>0 && (!close || tx.date>close) &&
              Math.abs(daysApart(b.date,tx.date))<=31) b.paymentUncertain=true;
        }
        const period=c.due?.slice(0,7) ?? tx.billMonth ?? tx.date.slice(0,7);
        if (!c.invoices?.some(b=>b.date.startsWith(period)) && (c.due ? Math.abs(daysApart(c.due,tx.date))<=31 : c.cycleAmounts?.[period]!==undefined)) {
          const uncertain=c.uncertainPaymentMonths ??= [];
          if (!uncertain.includes(period)) uncertain.push(period);
        }
      }
    }
  }
  for (const card of data.cards) {
    for (const b of card.invoices ?? []) if (b.payments) b.payments=byPaymentDay(b.payments);
    for (const [period,items] of Object.entries(card.cyclePayments ?? {})) card.cyclePayments![period]=byPaymentDay(items);
  }
  if (unassigned.length) data.unassignedCardPayments=byPaymentDay(unassigned);
}
