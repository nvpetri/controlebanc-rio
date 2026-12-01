"use client";
import {useEffect,useRef,useState} from "react";
import {banks,bankSourceId,kinds,money,showDate,type Due} from "../lib/finance";

type Props = {suggestions:Due[]; saved:Due[]; loading:boolean; busy:boolean; error:string;
  close:()=>void; manual:()=>void; add:(candidate:Due)=>void; link:(source:Due,target:Due)=>void};

export default function SuggestionPicker({suggestions,saved,loading,busy,error,close,manual,add,link}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [targets,setTargets]=useState<Record<string,string>>({});
  useEffect(()=>{const element=dialog.current;element?.showModal();return ()=>element?.close();},[]);
  const available=suggestions.filter(s=>!saved.some(d=>d.id===s.id));
  return <dialog className="dialog picker" ref={dialog} aria-labelledby="suggestion-title"
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <div className="panel-head"><h2 id="suggestion-title">Vincular cadastro existente</h2><button disabled={busy} onClick={close}>Fechar</button></div>
    <p className="fine">Esses compromissos já aparecem na agenda. Vincule um cadastro anterior para conservar a descrição e o valor que você ajustou.</p>
    {error && <p className="warn" role="alert">{error}</p>}
    {loading && <p role="status">Consultando os bancos…</p>}
    {!loading && !available.length && <p className="empty">Nenhum novo compromisso disponível para os filtros atuais.</p>}
    {available.map(s=>{
      const options=saved.filter(d=>d.bank===s.bank && !d.paid && !bankSourceId(d.id,d.bank));
      const exact=options.filter(d=>d.date===s.date && d.cents===s.cents);
      const target=options.find(d=>d.id===(targets[s.id]??(exact.length===1?exact[0].id:"")));
      return <section className="suggestion" key={s.id}>
        <small>{banks[s.bank].name} · {kinds[s.kind]}</small><h3>{s.title}</h3>
        <p>{showDate(s.date)} · {money(s.cents)}{s.kind==="cartao"?" · Total da fatura":""}</p>
        {!!options.length && <label>Vencimento já cadastrado<select value={target?.id??""}
          onChange={e=>setTargets({...targets,[s.id]:e.target.value})}>
          <option value="">Criar novo vencimento</option>{options.map(d=><option value={d.id} key={d.id}>{d.title} · {d.date.split("-").reverse().join("/")} · {money(d.cents)}</option>)}
        </select></label>}
        <button className="primary" disabled={busy} onClick={()=>target?link(s,target):add(s)}>
          {target?"Vincular ao selecionado":s.kind==="cartao"?"Ajustar valor":"Salvar uma cópia vinculada"}</button>
      </section>;
    })}
    <button className="quiet" disabled={busy} onClick={manual}>Cadastrar manualmente</button>
  </dialog>;
}
