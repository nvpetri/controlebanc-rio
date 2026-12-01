import {BankMark} from "./bank-mark";
import {cardDueForMonth, cardTitle, money, monthName, moveMonth, showDate, type BankData, type Bill, type Card, type Tx} from "../lib/finance";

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
  return <div className="card-cycle">
    <h3>Fatura de {monthName(month)}</h3>
    {bills.length>0 ? bills.map(b=><p className="cycle-total" key={b.id}>
      <b>{money(b.cents)}</b> · Total informado · Vencimento em {showDate(b.date)}{b.closing && " · Fechamento em "+showDate(b.closing)}
      {b.remaining===0 && " · Sem saldo a pagar"}{b.remaining!=null && b.remaining>0 && b.remaining!==b.cents && " · Saldo apurado "+money(b.remaining)}
    </p>) : <p className="fine">{due && (due.estimated ? "Vencimento estimado em " : "Vencimento informado em ")+showDate(due.date)+" · "}
      {card.closing && card.due===due?.date && "Fechamento em "+showDate(card.closing)+" · "}
      {card.billsUnavailable ? "Consulta de faturas indisponível." : "Total da fatura ainda não informado."}
    </p>}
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
    {balances.length>0 && <strong>{balances.length<cards.length ? "Saldo parcial" : "Saldo dos cartões"} · {money(balances.reduce((a,b)=>a+b,0))}</strong>}</div>
    {cards.map(({card,bank})=>{
      const activity=card.activity ?? bank.tx.filter(t=>t.cardId===card.id && t.cents<0 && (t.pending || t.installment));
      const invoices=card.invoices ?? bank.bills.filter(b=>b.cardId===card.id);
      const unassigned=activity.filter(t=>!t.billMonth);
      const nextPending=activity.filter(t=>t.billMonth===next && t.pending);
      const undatedMonths=[month,moveMonth(month,-1),next].filter(m=>unassigned.some(t=>t.date.startsWith(m)));
      return <article className="credit-account" key={bank.bank+":"+card.id}>
        <div className="card-heading"><BankMark bank={bank.bank}/><div className="row-copy">
          <h3>{cardTitle(card)}</h3>
          <small>Saldo do cartão {card.balance===null ? "indisponível" : money(card.balance)}{bank.asOf && " · Atualizado em "+showDate(bank.asOf)}</small>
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
  </section>;
}
