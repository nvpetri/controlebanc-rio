"use client";
import {useEffect,useRef,useState} from "react";
import {banks,bankSourceId,kinds,money,showDate,type Due} from "../lib/finance";

type Props = {suggestions:Due[]; saved:Due[]; busy:boolean; error:string;
  close:()=>void; link:(source:Due,target:Due)=>void};

export default function SuggestionPicker({suggestions,saved,busy,error,close,link}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [targets,setTargets]=useState<Record<string,string>>({});
  useEffect(()=>{const element=dialog.current;element?.showModal();return ()=>element?.close();},[]);
  const available=suggestions.filter(s=>!saved.some(d=>d.id===s.id));
  return <dialog className="dialog picker" ref={dialog} aria-labelledby="suggestion-title"
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <div className="panel-head"><h2 id="suggestion-title">Vincular um cadastro</h2><button disabled={busy} onClick={close}>Fechar</button></div>
    <p className="fine">Os vencimentos do banco já aparecem na agenda. Se você cadastrou a mesma conta com outros dados, escolha o cadastro correspondente.</p>
    {error && <p className="warn" role="alert">{error}</p>}
    {available.map(s=>{
      const options=saved.filter(d=>d.bank===s.bank && !d.paid && !bankSourceId(d.id,d.bank));
      if (!options.length) return null;
      const target=options.find(d=>d.id===targets[s.id]);
      return <section className="suggestion" key={s.id}>
        <small>{banks[s.bank].name} · {kinds[s.kind]}</small><h3>{s.title}</h3>
        <p>{showDate(s.date)} · {money(s.cents)}</p>
        <label>Vencimento já cadastrado<select value={target?.id??""}
          onChange={e=>setTargets({...targets,[s.id]:e.target.value})}>
          <option value="">Selecionar</option>{options.map(d=><option value={d.id} key={d.id}>{d.title} · {showDate(d.date)} · {money(d.cents)}</option>)}
        </select></label>
        <button className="primary" disabled={busy||!target} onClick={()=>target && link(s,target)}>Vincular cadastro</button>
      </section>;
    })}
  </dialog>;
}
