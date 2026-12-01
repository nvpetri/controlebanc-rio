import { banks, money, monthName, showDate, type BankData, type Card, type Tx } from "../lib/finance";

function CardPurchases({rows}: {rows: Tx[]}) {
  if (!rows.length) return <p className="fine">Nenhuma compra pendente ou parcelada informada no período.</p>;
  return <ul>{rows.map(row => {
    const plan = row.installment;
    const remaining = plan ? plan.total - plan.number : 0;
    const estimate = remaining * Math.abs(row.cents);
    return <li key={row.id}>
      <strong>{row.title}</strong> · {showDate(row.date)} · {money(Math.abs(row.cents))}
      <p className="fine">{row.pending ? "Pendente" : "Lançada"}{row.billId && " · Vinculada à fatura pelo banco"}
        {plan && " · Parcela " + plan.number + " de " + plan.total}
        {remaining > 0 && Number.isSafeInteger(estimate) && " · Após esta parcela, " + remaining + " × " + money(Math.abs(row.cents)) + " ≈ " + money(estimate)}
      </p>
    </li>;
  })}</ul>;
}

function CreditLimit({card}: {card: Card}) {
  const {limit, available} = card;
  if (limit === null || limit <= 0) return null;
  const used = available === null ? null : Math.max(0, limit - available);
  return <p className="fine">Limite {money(limit)}{used !== null && " · Utilizado " + money(used) + " (" + Math.round(100 * used / limit) + "%)"}</p>;
}

export function CreditCards({data, month, expanded=false}: {data: BankData[]; month: string; expanded?: boolean}) {
  const cards = data.flatMap(bank => (bank.cards ?? []).map(card => ({card,bank})));
  if (!cards.length) return null;
  const balances = cards.flatMap(({card}) => card.balance === null ? [] : [card.balance]);
  return <section className="panel"><div className="panel-head"><h2>Cartões de crédito</h2>{balances.length > 0 && <strong>{balances.length < cards.length ? "Total parcial" : "Saldo total"} · {money(balances.reduce((a,b)=>a+b,0))}</strong>}</div>
    {cards.map(({card,bank}) => {
      const purchases = bank.tx.filter(t => t.cardId === card.id && t.cents < 0 && (t.pending || t.installment))
        .sort((a,b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
      const pending = purchases.filter(t => t.pending);
      return <div className="ledger-row" key={card.bank+":"+card.id}><div className="row-copy">
        <strong>{card.name}{card.lastFour && " · final " + card.lastFour}</strong>
        <small>{banks[card.bank].name} · Saldo atual do cartão {card.balance === null ? "indisponível" : money(card.balance)}{card.due && " · Vence em " + card.due.split("-").reverse().join("/")}</small>
        <CreditLimit card={card}/>
        {bank.bills.filter(b => b.cardId === card.id).map(b => <p key={b.id}><strong>Fatura de {showDate(b.date)}</strong> · {money(b.cents)}</p>)}
        {expanded && <details><summary>Compras de {monthName(month)} · {pending.length} pendentes{pending.length > 0 && " · " + money(pending.reduce((sum,t) => sum - t.cents,0))}</summary>
          <CardPurchases rows={purchases}/>
          {purchases.some(t=>t.installment) && <p className="fine">A projeção de cada compra usa o valor da parcela exibida. O banco pode ajustar valores nas faturas seguintes.</p>}
        </details>}
      </div></div>;
    })}
  </section>;
}
