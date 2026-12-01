import {BankMark} from "./bank-mark";
import type {AgendaEntry} from "../lib/agenda";
import {banks, money, personalLoanNotice, showDate, type BankData, type Loan, type LoanPayment, type Tx} from "../lib/finance";

type Props = {
  data:BankData[]; entries:AgendaEntry[]; transactions:Tx[]; overrides:Record<string,boolean>;
  loading:boolean; canEdit:boolean; onInstallment:(loan:Loan)=>void;
};

function loanMovements(bank:BankData, transactions:Tx[], entries:AgendaEntry[], overrides:Props["overrides"]) {
  const rows=new Map<string,LoanPayment & {pending:boolean}>();
  for (const t of bank.previousLoanPayments ?? []) {
    if (!overrides[t.id]) rows.set(t.id,{...t,pending:false});
  }
  for (const t of transactions) {
    if (t.bank!==bank.bank || t.rail!=="bank" || (!t.loanPayment && !t.loanEvent) || t.internal) continue;
    if (t.scheduled && entries.some(e=>e.id===t.bank+":scheduled:"+t.id ||
      (e.source==="loan" && e.date===t.date && e.cents===-t.cents))) continue;
    rows.set(t.id,t);
  }
  return [...rows.values()].sort((a,b)=>b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

export function LoanContracts({data,entries,transactions,overrides,loading,canEdit,onInstallment}:Props) {
  const selected=data.filter(b=>b.state!=="missing" || b.loanNotice || b.loans.length);
  const personal=selected.filter(b=>b.loanNotice===personalLoanNotice);
  const unavailable=selected.filter(b=>b.state==="error");
  const sections=selected.map(bank=>{
    const installments=entries.filter(e=>e.bank===bank.bank && e.kind==="emprestimo" && e.source!=="manual" && !e.paid);
    const payments=loanMovements(bank,transactions,installments,overrides);
    const notice=bank.loanNotice===personalLoanNotice ? undefined : bank.loanNotice;
    return {bank,installments,payments,notice};
  });
  const noInstallments=sections.length>0 && sections.every(s=>!s.installments.length && !s.payments.length && !s.bank.loans.length);
  return <section className="panel"><div className="panel-head"><h2>Empréstimos e parcelas</h2></div>
    {loading ? <p className="fine" role="status">Consultando contratos e extratos…</p> : <>
      {personal.length>0 && <div className="loan-coverage">
        <p>O Meu Pluggy compartilha o extrato destas contas, sem os contratos de empréstimo. Uma liberação identificada pode aparecer antes da primeira parcela. A data do desconto em folha ou no FGTS depende dos dados do contrato.</p>
        <small>{personal.map(b=>banks[b.bank].name).join(" · ")}</small>
        <details><summary>Como consultar o contrato completo?</summary>
          <p>O saldo devedor e o cronograma oficial exigem uma conexão que compartilhe operações de crédito. Se sua aplicação tiver acesso ao Open Finance regulado, autorize esse produto no banco e configure o item de empréstimos da instituição. <a href="https://docs.pluggy.ai/pt/docs/open-finance/creating-item" target="_blank" rel="noreferrer">Guia da Pluggy</a></p>
        </details>
      </div>}
      {!selected.length && <p className="empty">Conecte uma instituição para consultar os empréstimos.</p>}
      {unavailable.length>0 && <p className="fine">A consulta do extrato está indisponível para {unavailable.map(b=>banks[b.bank].name).join(", ")}.</p>}
      {noInstallments && selected.some(b=>b.state==="ok") && <p className="fine">Nenhuma parcela identificada nos lançamentos disponíveis para esta consulta.</p>}
      {sections.map(({bank,installments,payments,notice})=>{
        if (!bank.loans.length && !notice && !bank.loanStatementPartial && !installments.length && !payments.length) return null;
        return <article key={bank.bank} className="loan-bank">
          <div className="card-heading"><BankMark bank={bank.bank}/><h3>{banks[bank.bank].name}</h3></div>
          {bank.loans.map(loan=><div className="ledger-row wrap" key={loan.id}><div className="row-copy">
            <strong>{loan.title}</strong>
            {loan.settledOn ? <small>Contrato quitado em {loan.settledOn.split("-").reverse().join("/")}</small> :
              loan.balance!==null && <small>Saldo devedor {money(loan.balance)}</small>}
            {loan.firstDue && <small>Primeira parcela em {loan.firstDue.split("-").reverse().join("/")}{loan.funding==="payroll" ? " · Desconto em folha" : loan.funding==="fgts" ? " · Desconto no FGTS" : ""}</small>}
            {loan.installments!==null && <small>Parcelas devidas · {loan.installments}</small>}
            {loan.end && <small>Fim do contrato · {loan.end.split("-").reverse().join("/")}</small>}
          </div>{!loan.settledOn && loan.balance!==0 && <button disabled={!canEdit} className="text-button" onClick={()=>onInstallment(loan)}>Nova parcela</button>}</div>)}
          {installments.length>0 && <ul className="card-purchases" aria-label="Parcelas na agenda">{installments.map(e=><li key={e.id}>
            <div className="purchase-line"><strong>{e.date ? showDate(e.date) : "Dia a confirmar"} · {e.title}</strong><b>{e.cents===null ? "Valor a confirmar" : money(e.cents)}</b></div>
            <small>{e.verify ? "Baixa a confirmar · " : ""}{e.note}</small>
          </li>)}</ul>}
          {payments.length>0 && <details className="purchase-detail" open={!installments.length && !bank.loans.length}><summary>Lançamentos no extrato · {payments.length}</summary>
            <ul className="card-purchases">{payments.map(t=><li key={t.id}><div className="purchase-line">
              <span>{t.title}</span><b>{t.cents>0 ? "+" : "−"}{money(Math.abs(t.cents))}</b></div>
              <small>{t.date.split("-").reverse().join("/")} · {t.pending?"Pendente":"Efetivado"}
                {t.loanEvent==="release" ? " · Crédito liberado" : t.loanEvent==="settlement" ? " · Quitação identificada no extrato" : " · Pagamento de empréstimo"}
                {t.loanFunding==="payroll" ? " · Consignado" : t.loanFunding==="fgts" ? " · Antecipação do FGTS" : ""}</small>
            </li>)}</ul>
          </details>}
          {payments.length>0 && !installments.length && !bank.loans.length && <p className="fine">O extrato ainda não confirma outro vencimento para este mês.</p>}
          {notice && <p className="fine">{notice}</p>}
          {bank.loanStatementPartial && <p className="fine">A consulta do extrato ficou parcial. Algumas parcelas podem faltar.</p>}
        </article>;
      })}
    </>}
  </section>;
}
