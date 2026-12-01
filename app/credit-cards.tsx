import {BankMark} from "./bank-mark";
import {openCycleEstimate} from "../lib/agenda";
import {banks, cardDueForMonth, cardTitle, money, monthName, moveMonth, showDate, type BankData, type Bill, type Card, type PaymentDay, type Tx} from "../lib/finance";

function DailyPayments({days,label="Pagamentos por dia",issuedTotal}:{days:PaymentDay[];label?:string;issuedTotal?:number}) {
  if (!days.length) return null;
  let paid=0;
  return <details className="purchase-detail"><summary>{label}</summary>
    <ul className="card-purchases">{days.map(p=>{
      paid+=p.cents;
      return <li key={p.date}><div className="purchase-line"><span>{showDate(p.date)}{p.cents<0 && " · Estorno"}</span><b>{money(p.cents)}</b></div>
        {issuedTotal!==undefined && <small>Saldo estimado após o dia · {money(Math.max(0,issuedTotal-paid))}</small>}</li>;
    })}</ul>
  </details>;
}

function CardPurchases({rows}: {rows: Tx[]}) {
  return <ul className="card-purchases">{rows.map(row => {
    const plan = row.installment;
    const remaining = plan ? plan.total-plan.number : 0;
    const estimate = remaining*Math.abs(row.cents);
    return <li key={row.id}>
      <div className="purchase-line"><span>{row.title}</span><b>{money(-row.cents)}</b></div>
      <small>{showDate(row.date)} · {row.pending ? "Pendente" : "Lançada"}
        {row.billId && " · Vinculada à fatura pelo banco"}
        {plan && " · Parcela "+plan.number+" de "+plan.total}
      </small>
      {remaining>0 && Number.isSafeInteger(estimate) &&
        <small>Estimativa após esta parcela · {remaining} × {money(-row.cents)} ≈ {money(estimate)}</small>}
    </li>;
  })}</ul>;
}

function pendingSummary(rows:Tx[]) {
  const pending=rows.filter(t=>t.pending);
  if (!pending.length) return rows.length+(rows.length===1?" lançada":" lançadas");
  return pending.length+" "+(pending.length===1?"pendente":"pendentes")+
    " · "+money(pending.reduce((sum,t)=>sum-t.cents,0));
}

function CardCycle({card,month,currentMonth,expanded,invoices,activity}:{
  card:Card;month:string;currentMonth:string;expanded:boolean;invoices:Bill[];activity:Tx[]
}) {
  const bills=invoices.filter(b=>b.date.startsWith(month));
  const rows=activity.filter(t=>t.billMonth===month);
  const due=cardDueForMonth(card,month,currentMonth);
  const estimate=openCycleEstimate(card,month);
  return <div className="card-cycle">
    <h3>Fatura de {monthName(month)}</h3>
    {bills.length>0 ? bills.map(b=><div key={b.id}>
      <p className="cycle-total"><b>{b.paymentUncertain || b.remaining==null ? "Saldo a pagar a confirmar" :
        (b.paymentSource==="ledger" || b.paymentSource==="partial" ? "Saldo estimado a pagar " : "Saldo a pagar ")+money(b.remaining)}</b></p>
      <p className="fine">Total emitido {money(b.cents)} · Vencimento em {showDate(b.date)}{b.closing && " · Fechamento em "+showDate(b.closing)}
        {!!b.payments?.length && " · Pagamentos identificados "+money(b.payments.reduce((sum,p)=>sum+p.cents,0))}
        {!!b.fees && " · Encargos "+money(b.fees)}</p>
      {expanded && <DailyPayments days={b.payments ?? []} issuedTotal={b.fees || b.paymentUncertain ? undefined : b.cents}/>}
    </div>) : <><p className="fine">{due && (due.estimated ? "Vencimento estimado em " : "Vencimento informado em ")+showDate(due.date)+" · "}
      {card.closing && card.due===due?.date && "Fechamento em "+showDate(card.closing)+" · "}
      {card.billsUnavailable ? "Consulta de faturas indisponível." : "Total da fatura ainda não informado."}
    </p>{estimate.amount!==null ? <p className="cycle-total"><b>Saldo estimado a pagar {money(estimate.amount)}</b> · {estimate.basis}</p> :
      card.uncertainPaymentMonths?.includes(month) && <p className="fine">Saldo a confirmar · {estimate.basis}</p>}
      {expanded && <DailyPayments days={card.cyclePayments?.[month] ?? []}/>}</>}
    {rows.length>0 ? (expanded ?
      <details className="purchase-detail"><summary>Compras do ciclo · {pendingSummary(rows)}</summary>
        <CardPurchases rows={rows}/>
      </details> : <p className="fine">Compras do ciclo · {pendingSummary(rows)}</p>)
      : expanded && !card.transactionsUnavailable && <p className="fine">Nenhuma compra vinculada a este ciclo foi informada.</p>}
    {expanded && card.transactionsUnavailable && <p className="fine">Consulta de compras incompleta.</p>}
  </div>;
}

function CreditLimit({card}: {card: Card}) {
  const {limit, available}=card;
  if (limit===null || limit<=0) return null;
  const used=available===null ? null : Math.max(0,limit-available);
  return <p className="fine">Limite {money(limit)}{used!==null && " · Utilizado "+money(used)+" ("+Math.round(100*used/limit)+"%)"}</p>;
}

export function CreditCards({data,month,currentMonth,expanded=false}:{
  data:BankData[];month:string;currentMonth:string;expanded?:boolean
}) {
  const cards=data.flatMap(bank=>(bank.cards ?? []).map(card=>({card,bank})));
  if (!cards.length) return null;
  const balances=cards.flatMap(({card})=>card.balance===null ? [] : [card.balance]);
  const next=moveMonth(month,1);
  return <section className="panel credit-panel"><div className="panel-head wrap"><h2>Cartões de crédito</h2>
    {balances.length>0 && <small>{balances.length<cards.length ? "Saldo global parcial dos cartões" : "Saldo global dos cartões"} · {money(balances.reduce((a,b)=>a+b,0))}</small>}</div>
    {cards.map(({card,bank})=>{
      const activity=card.activity ?? bank.tx.filter(t=>t.cardId===card.id && t.cents<0 && (t.pending || t.installment));
      const invoices=card.invoices ?? bank.bills.filter(b=>b.cardId===card.id);
      const unassigned=activity.filter(t=>!t.billMonth);
      const nextPending=activity.filter(t=>t.billMonth===next && t.pending);
      const undatedMonths=[month,moveMonth(month,-1),next].filter(m=>unassigned.some(t=>t.date.startsWith(m)));
      return <article className="credit-account" key={bank.bank+":"+card.id}>
        <div className="card-heading"><BankMark bank={bank.bank}/><div className="row-copy">
          <h3>{cardTitle(card)}</h3>
          <small>Saldo global do cartão {card.balance===null ? "indisponível" : money(card.balance)}{bank.asOf && " · Atualizado em "+showDate(bank.asOf)}</small>
        </div></div>
        <CreditLimit card={card}/>
        <CardCycle card={card} month={month} currentMonth={currentMonth} expanded={expanded} invoices={invoices} activity={activity}/>
        {expanded && <details className="next-cycle"><summary>Próximo ciclo · {monthName(next)}{nextPending.length>0 && " · "+pendingSummary(nextPending)}</summary>
          <CardCycle card={card} month={next} currentMonth={currentMonth} expanded invoices={invoices} activity={activity}/>
        </details>}
        {expanded && undatedMonths.length>0 && <div className="unassigned"><h4>Compras com fatura a confirmar</h4>
          {undatedMonths.map(m=>{
            const rows=unassigned.filter(t=>t.date.startsWith(m));
            return <details key={m} className="purchase-detail"><summary>Lançamentos de {monthName(m)} · {pendingSummary(rows)}</summary>
              <CardPurchases rows={rows}/></details>;
          })}
        </div>}
      </article>;
    })}
    {expanded && data.map(b=>b.unassignedCardPayments?.length ? <DailyPayments key={b.bank} days={b.unassignedCardPayments}
      label={banks[b.bank].name+" · Pagamentos com fatura a identificar"}/> : null)}
  </section>;
}
