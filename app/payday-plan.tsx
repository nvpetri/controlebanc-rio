"use client";
import {useState} from "react";
import {BankMark} from "./bank-mark";
import {awaitingReceipt, isEstimate, reserveWindow, type AgendaEntry, type Income} from "../lib/agenda";
import {bankIds, banks, money, showDate, type Bank} from "../lib/finance";

export function sourceLabel(e:AgendaEntry) {
  switch (e.source) {
    case "history": return "Previsão pelo extrato";
    case "cycle": return e.cents===null ? "Fatura aguardando valor" : "Parcial das compras do ciclo";
    case "scheduled": return e.paid ? "Débito efetivado" : "Débito agendado";
    case "contract": return "Parcela informada pelo banco";
    case "invoice": return e.originalCents ? "Total emitido "+money(e.originalCents)+" · saldo após pagamento" : "Total emitido pelo banco";
    case "manual": return "Cadastrado na agenda";
  }
}
export function entryAmount(e:AgendaEntry) {
  return e.cents===null ? "Valor a confirmar" : (isEstimate(e) ? "≈ " : "")+money(e.cents);
}
export function PaydayPlan({entries,income,month,today,ready,partial,gaps,bank}:{
  entries:AgendaEntry[]; income:Income[]; month:string; today:string; ready:boolean; partial:boolean; gaps:string[]; bank?:Bank
}) {
  const base=month===today.slice(0,7)?today:month+"-01";
  const options=[...new Set([base,...income.filter(i=>i.date.startsWith(month) && i.date>=base).map(i=>i.date)])].sort();
  const [selected,setSelected]=useState("");
  const start=options.includes(selected)?selected:base;
  const {end,next,rows,total,estimated,unknown}=reserveWindow(entries,income,start,today,bank);
  const deposits=income.filter(i=>i.date===start);
  const afterReserve=deposits.reduce((s,i)=>s+i.cents,0)-total;
  const check=entries.filter(e=>awaitingReceipt(e,today) && e.date<start);
  const period=showDate(start)+" a "+showDate(end);
  return <section className="panel payday-plan" aria-labelledby="payday-title">
    <div className="panel-head wrap"><h2 id="payday-title">Quanto separar para pagar</h2>
      {ready && options.length>1 && <label className="payday-choice">Planejar a partir de
        <select value={start} onChange={e=>setSelected(e.target.value)}>{options.map(d=><option key={d} value={d}>
          {d===today?"Hoje · ":""}{showDate(d)}{d!==base?" · recebimento":""}
        </option>)}</select></label>}</div>
    {!ready ? <p className="fine" role="status">Aguardando dados para calcular a reserva.</p> : <>
      <div className="reserve-total"><strong>{(!rows.length && (partial || gaps.length || check.length)) || (unknown && rows.length===unknown) ? "Sem valor confirmado" : money(total)}</strong>
        <span>Contas de {period}</span></div>
      {deposits.map(i=><p className="fine" key={i.id}>{i.title} · {banks[i.bank].name} · {money(i.cents)} · {i.state==="received"?"recebido":i.state==="scheduled"?"agendado":"previsto pelo histórico"}</p>)}
      {deposits.length>0 && rows.length>0 && !unknown && !bank && <p className="fine">{afterReserve>=0
        ? "Sobra prevista desse recebimento após as contas com valor identificado · "+money(afterReserve)
        : "Valor que falta nesse recebimento para cobrir a reserva · "+money(-afterReserve)}</p>}
      <p className="fine">{next ? "Próximo recebimento "+(next.state==="forecast"?"estimado":"identificado")+" em "+showDate(next.date)+" · "+next.title+" · "+banks[next.bank].name+"." :
        "Sem outro salário ou adiantamento identificado no período. A reserva vai até o fim do mês."}</p>
      {estimated>0 && <p className="fine forecast-note">{money(estimated)} da reserva correspondem a previsões.</p>}
      {unknown>0 && <p className="fine forecast-note">{unknown===1?"O valor de uma conta ainda precisa ser informado pelo banco.":unknown+" contas aguardam valor do banco."}</p>}
      {partial && <p className="fine forecast-note">Reserva parcial com os dados disponíveis.</p>}
      {bankIds.map(bank=>{
        const items=rows.filter(e=>(e.debitBank??e.bank)===bank);
        if (!items.length) return null;
        const subtotal=items.reduce((s,e)=>s+(e.cents??0),0);
        return <details key={bank} className="reserve-bank" open>
          <summary><span><BankMark bank={bank}/>{banks[bank].name}</span><b>
            {items.every(e=>e.cents===null)?"Valor a confirmar":money(subtotal)}
          </b></summary>
          <ul>{items.map(e=><li key={e.id}><span><b>{showDate(e.date)}</b> · {e.title}
            <small>{sourceLabel(e)}{e.estimatedDate?" · data estimada":""}</small></span><strong>{entryAmount(e)}</strong></li>)}</ul>
        </details>;
      })}
      {!rows.length && <p className="fine">Nenhuma conta identificada para estas datas.</p>}
      {check.length>0 && <details className="plan-gaps"><summary>Pagamento a confirmar · {check.length} {check.length===1?"vencimento anterior":"vencimentos anteriores"}</summary>
        <p className="fine">O banco ainda não confirmou a baixa. Estes valores ficam fora da reserva do período.</p>
        <ul>{check.map(e=><li key={e.id}>{showDate(e.date)} · {e.title} · {banks[e.bank].name} · {entryAmount(e)}</li>)}</ul></details>}
      {gaps.length>0 && <details className="plan-gaps"><summary>Dados que faltam para completar a previsão</summary>
        <ul>{gaps.map((g,i)=><li key={i}>{g}</li>)}</ul></details>}
    </>}
  </section>;
}
