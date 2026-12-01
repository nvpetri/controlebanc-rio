"use client";
import {useState} from "react";
import {banks,bankIds,money,type Bank,type Due} from "../lib/finance";
import {contractRecords,parseContract} from "../lib/contract-pdf";

type Preview={plan:ReturnType<typeof parseContract>;key:string};
export function LoanPdfImport({disabled,initialBank,save,settle}:{disabled:boolean;initialBank:Bank|"all";save:(rows:Due[])=>Promise<boolean>;settle:(bank:Bank,key:string)=>Promise<boolean>}) {
  const [bank,setBank]=useState<Bank|"">(initialBank==="all"?"":initialBank);
  const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  async function read(file:File) {
    setPreview(null);setMessage("");setBusy(true);
    try {
      const {readContractPdf}=await import("../lib/read-contract-pdf");
      const {text,digest}=await readContractPdf(file);
      const plan=parseContract(text);
      if(plan.installments.every(p=>p.paid)) plan.settled=true;
      if(plan.settled && !plan.reference) {
        setMessage("Contrato quitado. Valor a reservar para este documento: R$ 0,00.");return;
      }
      const hash=plan.reference ? await crypto.subtle.digest("SHA-256",new TextEncoder().encode(plan.reference)) : digest;
      const matches=bankIds.filter(b=>text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().includes(banks[b].name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()));
      if(matches.length===1) setBank(matches[0]);
      else setBank(initialBank==="all"?"":initialBank);
      setPreview({plan,key:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("")});
    }catch(e){setMessage(e instanceof Error && e.name==="PasswordException" ? "O PDF está protegido por senha. Use uma cópia desbloqueada." : e instanceof Error ? e.message : "Não foi possível ler o PDF.");}
    finally{setBusy(false);}
  }
  const rows=bank && preview ? contractRecords(preview.plan,bank,preview.key) : [];
  return <section className="panel contract-import"><div className="panel-head"><h2>Importar contrato de empréstimo</h2></div>
    <p className="fine">Selecione o PDF do banco para calcular as parcelas. A leitura acontece neste aparelho.</p>
    <label>PDF do contrato <input type="file" accept=".pdf,application/pdf" disabled={disabled || busy} onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value="";if(f) void read(f);}}/></label>
    {busy && <p role="status">Lendo o contrato…</p>}{message && <p role="status">{message}</p>}
    {preview && <div><label>Instituição <select value={bank} disabled={disabled} onChange={e=>setBank(e.target.value as Bank)}><option value="">Selecione o banco</option>{bankIds.map(b=><option key={b} value={b}>{banks[b].name}</option>)}</select></label>
      {preview.plan.settled ? <p>Contrato quitado · R$ 0,00 a reservar</p> : <><p>{preview.plan.installments.length} parcelas · Total previsto no documento {money(preview.plan.installments.reduce((s,p)=>s+p.cents,0))}</p>
      <details><summary>Conferir datas e valores</summary><ol>{preview.plan.installments.map(p=><li key={p.number}>{p.date.split("-").reverse().join("/")} · {money(p.cents)}{p.paid && " · Paga"}</li>)}</ol></details></>}
      <button className="primary" disabled={!bank || disabled || busy} onClick={async()=>{if(!bank) return;
        const ok=preview.plan.settled ? await settle(bank,preview.key) : await save(rows);
        if(ok){setPreview(null);setMessage(preview.plan.settled ? "Parcelas importadas deste contrato zeradas." : "Cronograma incluído na agenda.");}}}>{preview.plan.settled ? "Aplicar quitação do contrato" : "Adicionar parcelas à agenda"}</button>
    </div>}
  </section>;
}
