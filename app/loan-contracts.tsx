import {BankMark} from "./bank-mark";
import {banks, money, showDate, type BankData, type Loan} from "../lib/finance";

export function LoanContracts({data,loading,canEdit,onInstallment}:{
  data:BankData[];loading:boolean;canEdit:boolean;onInstallment:(loan:Loan)=>void
}) {
  const connected=data.filter(b=>b.state!=="missing" || b.loanNotice || b.loans.length);
  return <section className="panel"><div className="panel-head"><h2>Contratos de empréstimo</h2></div>
    {loading ? <p className="fine" role="status">Consultando contratos…</p> : !connected.length &&
      <p className="empty">Conecte uma instituição para consultar os contratos.</p>}
    {connected.map(bank=>{
      const payments=bank.tx.filter(t=>t.loanPayment && !t.internal).sort((a,b)=>b.date.localeCompare(a.date));
      return <div key={bank.bank} className="loan-bank">
        <div className="card-heading"><BankMark bank={bank.bank}/><h3>{banks[bank.bank].name}</h3></div>
        {bank.loans.map(loan=><div className="ledger-row wrap" key={loan.id}><div className="row-copy">
          <strong>{loan.title}</strong>
          {loan.balance!==null && <small>Saldo devedor {money(loan.balance)}</small>}
          {loan.installments!==null && <small>Parcelas devidas · {loan.installments}</small>}
          {loan.end && <small>Fim do contrato · {loan.end.split("-").reverse().join("/")}</small>}
        </div><button disabled={!canEdit} className="text-button" onClick={()=>onInstallment(loan)}>Nova parcela</button></div>)}
        {(bank.loanNotice || !bank.loans.length) && <p className="fine">{bank.loanNotice ||
          (bank.state==="error" ? "A consulta da conexão está indisponível." : "Nenhum contrato retornado pela conexão.")}</p>}
        {payments.length>0 && <details className="purchase-detail"><summary>Débitos de empréstimo no extrato · {payments.length}</summary>
          <ul className="card-purchases">{payments.map(t=><li key={t.id}><div className="purchase-line">
            <span>{t.title}</span><b>{money(-t.cents)}</b></div><small>{showDate(t.date)} · {t.pending?"Pendente":"Efetivado"}</small>
          </li>)}</ul>
        </details>}
      </div>;
    })}
  </section>;
}
