import {banks, money, showDate, type Payday} from "../lib/finance";
import {payPeriod, reserveTotals, type AgendaEntry} from "../lib/agenda";

export function PayPlan({rows,month,today,paydays,ready,canShowTotal}:{
  rows:AgendaEntry[]; month:string; today:string; paydays:Payday[]; ready:boolean; canShowTotal:boolean
}) {
  const {start,end,next}=payPeriod(month,today,paydays);
  const period=rows.filter(r=>!r.paid && !r.verify && !r.funding && (r.date ? r.date>=start && r.date<=end :
    r.month>=start.slice(0,7) && r.month<=end.slice(0,7)));
  const {informed,forecast,unknown}=reserveTotals(period);
  const days=new Map<string,AgendaEntry[]>();
  for (const row of period) {
    if (!row.date) continue;
    const group=days.get(row.date) ?? [];
    group.push(row);
    days.set(row.date,group);
  }
  const reserve=unknown && informed+forecast===0 ? "A confirmar" : money(informed+forecast);
  const undated=period.filter(r=>!r.date);
  const pending=rows.filter(r=>!r.paid && r.date && r.date<start && (r.verify || r.source==="manual"));
  return <section className="panel pay-plan" aria-labelledby="pay-plan-title">
    <div className="panel-head wrap"><div><h2 id="pay-plan-title">Quanto reservar</h2>
      <p className="fine">De {showDate(start)} a {showDate(end)}{next ? " · Próximo recebimento "+(next.estimated?"previsto":"agendado")+" em "+showDate(next.date) : " · Até o fim do mês"}</p></div>
      <div className="plan-total"><strong>{ready && canShowTotal ? reserve : "—"}</strong>
        {ready && canShowTotal && <small>{money(informed)} informados · {money(forecast)} previstos</small>}</div></div>
    {!ready ? <p className="fine" role="status">Consultando os vencimentos…</p> :
      !canShowTotal ? <p className="fine">Aguardando dados da agenda ou dos bancos.</p> :
      <>
        {[...days].map(([day,items])=><div className="plan-day" key={day}>
          <div className="plan-day-heading"><strong>{showDate(day)}</strong><span>{items.some(r=>r.cents!==null) ? money(items.reduce((sum,r)=>sum+(r.cents ?? 0),0)) : "Valor a confirmar"}{items.some(r=>r.cents===null) && items.some(r=>r.cents!==null) && " · parcial"}</span></div>
          <ul>{items.map(r=><li key={r.id}><span><b>{banks[r.bank].name}</b> · {r.title}<small>{r.note}{r.closing && " · Fechamento em "+showDate(r.closing)}</small></span>
            <span>{r.cents===null ? "A confirmar" : money(r.cents)}</span></li>)}</ul>
        </div>)}
        {!days.size && <p className="fine">Nenhum pagamento com data informada para este intervalo.</p>}
        {unknown>0 && <p className="plan-attention">{unknown} {unknown===1?"compromisso aguarda":"compromissos aguardam"} valor ou dia do vencimento. A reserva inclui os valores já datados.</p>}
        {undated.length>0 && <ul className="plan-undated">{undated.map(r=><li key={r.id}>
          {banks[r.bank].name} · {r.title} · dia a confirmar{r.cents!==null && " · "+money(r.cents)+" previstos"}
        </li>)}</ul>}
        {pending.length>0 && <details className="purchase-detail"><summary>Vencimentos anteriores a conferir · {pending.length}</summary>
          <ul>{pending.map(r=><li key={r.id}>{showDate(r.date!)} · {banks[r.bank].name} · {r.title} · {r.cents===null?"Valor a confirmar":money(r.cents)}</li>)}</ul>
        </details>}
      </>}
  </section>;
}
