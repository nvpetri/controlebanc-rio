"use client";
import {useEffect,useRef,useState, type FormEvent} from "react";
import {Activity, ArrowDownLeft, ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, CreditCard, Landmark, LayoutGrid, Link2, ListFilter, ListOrdered, Plus, RefreshCw, Repeat2, Search, Wallet, X} from "lucide-react";
import {buildAgenda,reserveTotals,type AgendaEntry} from "../lib/agenda";
import {AgendaTransfer} from "./agenda-copy";
import {ConnectionSetup} from "./connection-setup";
import {PayPlan} from "./pay-plan";
import SuggestionPicker from "./suggestion-picker";
import { CreditCards } from "./credit-cards";
import { BankMark } from "./bank-mark";
import {LoanPdfImport} from "./loan-pdf-import";
import { LoanContracts } from "./loan-contracts";
import {bankSourceId,banks,bankIds,cashTotals,classify,emptyBank,kinds,localDay,money,monthName,moveMonth,sampleData,showDate,validateDue,type Bank,type BankData,type Due,type Kind,type Mode,type Tx} from "../lib/finance";

const tabs=[{label:"Visão geral",icon:LayoutGrid},{label:"Extrato",icon:ListOrdered},{label:"Agenda",icon:CalendarDays},{label:"Conexões",icon:Link2}] as const;
type Tab = typeof tabs[number]["label"];
type WalletState = {due:Due[];overrides:Record<string,boolean>};
type Change = {action:"settle-contract";bank:Bank;key:string}|{action:"contract";records:Due[]}|{action:"link";record:Due;target:string}|{action:"save"|"edit"|"import"|"confirm";record:Due}|{action:"paid";id:string;paid:boolean}|{action:"transfer";id:string;internal:boolean};
const emptyWallet=():WalletState=>({due:[],overrides:{}});
function updateWallet(w:WalletState,c:Change):WalletState {
  if(c.action==="settle-contract") return {...w,due:w.due.map(r=>r.id.startsWith("pdf:"+c.bank+":"+c.key+":") ? {...r,paid:true} : r)};
  if(c.action==="contract") {
    const byId=new Map(w.due.map(r=>[r.id,r]));
    for(const r of c.records) byId.set(r.id,{...r,paid:r.paid || !!byId.get(r.id)?.paid});
    return {...w,due:[...byId.values()]};
  }
  if(c.action==="transfer") return {...w,overrides:{...w.overrides,[c.id]:c.internal}};
  if(c.action==="paid") return {...w,due:w.due.map(x=>x.id===c.id?{...x,paid:c.paid}:x)};
  if(c.action==="link") return {...w,due:w.due.map(d=>d.id===c.target?{...d,id:c.record.id}:d)};
  const old=w.due.find(x=>x.id===c.record.id);
  return {...w,due:[...w.due.filter(x=>x.id!==c.record.id),{...c.record,paid:c.action==="confirm"||!!old?.paid}]};
}
function BankSelect({value,change}:{value:Bank|"all";change:(x:Bank|"all")=>void}) {
  return <label className="select-wrap"><ListFilter size={16}/><select aria-label="Filtrar por banco" value={value} onChange={e=>change(e.target.value as Bank|"all")}><option value="all">Todas as contas</option>{bankIds.map(b=><option key={b} value={b}>{banks[b].name}</option>)}</select><ChevronDown size={14}/></label>;
}
function Empty({children}:{children:React.ReactNode}) {return <p className="empty">{children}</p>;}
function payable(row:AgendaEntry):Due|null {
  if (!row.date || !row.cents || row.estimated) return null;
  const record={id:row.id,bank:row.bank,kind:row.kind,title:row.title.slice(0,90),date:row.date,cents:row.cents,paid:false};
  return validateDue(record) ? record : null;
}
function DueForm({initial,close,save,saving,error}:{initial:Due;close:()=>void;save:(x:Due)=>void;saving:boolean;error:string}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [title,setTitle]=useState(initial.title),[bank,setBank]=useState(initial.bank),[kind,setKind]=useState(initial.kind),[date,setDate]=useState(initial.date);
  const [amount,setAmount]=useState(initial.cents?(initial.cents/100).toFixed(2).replace(".",","):""),[invalid,setInvalid]=useState("");
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return ()=>dialog?.close();},[]);
  function submit(e:FormEvent) {
    e.preventDefault();
    const raw=amount.trim(), normalized=raw.includes(",")?raw.replace(/\./g,"").replace(",","."):raw;
    const validAmount=raw.includes(",")?/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(raw):/^\d+(?:\.\d{1,2})?$/.test(raw);
    const cents=validAmount?Math.round(Number(normalized)*100):0;
    const record={...initial,title:title.trim(),bank,kind,date,cents};
    if(!validateDue(record)){setInvalid("Confira os campos. Use um valor positivo, como 125,90.");return;}
    save(record);
  }
  return <dialog ref={ref} className="dialog" aria-labelledby="dialog-title" onCancel={e=>{e.preventDefault();if(!saving)close();}}>
    <form onSubmit={submit}><div className="panel-head"><h2 id="dialog-title">Detalhes do vencimento</h2><button type="button" className="icon-button" aria-label="Fechar" disabled={saving} onClick={close}><X size={20}/></button></div>
    <label>Descrição<input autoFocus maxLength={90} required value={title} onChange={e=>setTitle(e.target.value)} placeholder="Ex. Internet residencial"/></label>
    <div className="form-grid"><label>Tipo<select value={kind} onChange={e=>setKind(e.target.value as Kind)}>{Object.entries(kinds).map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label><label>Banco<select value={bank} onChange={e=>setBank(e.target.value as Bank)}>{bankIds.map(b=><option value={b} key={b}>{banks[b].name}</option>)}</select></label></div>
    <div className="form-grid"><label>Valor a pagar (R$)<input value={amount} required inputMode="decimal" onChange={e=>setAmount(e.target.value)} placeholder="0,00"/></label><label>Vencimento<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label></div>
    {initial.id.includes(":bill:") && <p className="fine">O banco informa o total da fatura. Confira quanto ainda falta pagar antes de salvar.</p>}
    {(invalid||error) && <p role="alert" className="warn">{invalid||error}</p>}
    <div className="form-actions"><button type="button" className="quiet" disabled={saving} onClick={close}>Cancelar</button><button className="primary" disabled={saving}>{saving?"Salvando…":"Salvar vencimento"}</button></div></form></dialog>;
}
function Ledger({rows,full,save,saving}:{rows:Tx[];full:boolean;save:(c:Change)=>void;saving:boolean}) {
  return <div className="ledger">{rows.length===0?<Empty>Nenhuma movimentação para os filtros selecionados.</Empty>:rows.map(t=><div className="ledger-row" key={t.id}>
    <span className={"sym "+(t.internal?"neutral":t.rail==="card"?"violet":t.cents>0?"plus":"minus")}>
      {t.internal?<Repeat2 size={18}/>:t.rail==="card"?<CreditCard size={18}/>:t.cents>0?<ArrowDownLeft size={18}/>:<ArrowUpRight size={18}/>}</span>
    <div className="row-copy"><strong>{t.title}</strong><small>{banks[t.bank].name} · {showDate(t.date)}{t.internal?" · Transferência própria":t.rail==="card"?" · Cartão":""}{t.pending?" · Pendente":""}</small></div>
    <div className="row-money"><b className={t.internal||t.rail==="card"?"neutral-ink":t.cents>0?"in-ink":""}>{t.cents>0?"+":t.cents<0?"−":""}{money(Math.abs(t.cents))}</b>
    {full && t.rail==="bank" && !t.pending && <button className="text-button subtle" disabled={saving} onClick={()=>save({action:"transfer",id:t.id,internal:!t.internal})}>{t.internal?"Contar no fluxo":"Marcar como própria"}</button>}</div>
  </div>)}</div>;
}
function AgendaList({rows,today,full,save,edit,saving}:{rows:AgendaEntry[];today:string;full:boolean;save:(c:Change)=>void;edit:(x:Due)=>void;saving:boolean}) {
  return <div>{!rows.length ? <Empty>Nenhum vencimento disponível neste período.</Empty> : rows.map(x=>{
    const status=x.paid ? (x.bankPaid?"Baixa informada":x.estimated ? "Saldo estimado zerado" : "Pago") : x.funding ? "Desconto previsto" : x.verify ? "Baixa a confirmar" : x.estimated ? "Previsão" :
      x.date===today ? "Vence hoje" : x.date && x.date<today ? "Em atraso" : "A vencer";
    const record=payable(x);
    return <div className={"agenda-row"+(x.paid?" paid":"")} key={x.id}>
      <span className="date-block"><b>{x.date?.slice(-2) ?? "—"}</b><small>{showDate(x.date ?? x.month+"-01").split(" ").pop()?.replace(".","")}</small></span>
      <div className="row-copy"><strong>{x.title}</strong><small>{banks[x.bank].name} · {x.note}{x.closing && " · Fechamento em "+showDate(x.closing)}</small></div>
      <div className="row-money"><b>{x.cents===null?"A confirmar":money(x.cents)}</b><small className={"status "+(x.paid?"done":!x.verify && !x.estimated && x.date && x.date<=today?"late":"")}>{status}</small></div>
      {full && !x.bankPaid && (x.saved || record) && <div className="agenda-actions">
        <button className="text-button" disabled={saving} onClick={()=>x.saved ? save({action:"paid",id:x.saved.id,paid:!x.paid}) :
          record && save({action:"confirm",record})}>{x.paid?"Reabrir":"Já paguei"}</button>
        {x.saved && <button className="text-button subtle" disabled={saving} onClick={()=>edit(x.saved!)}>Editar</button>}</div>}
    </div>;
  })}</div>;
}
export default function Dashboard({today:initialToday,ownerSetup=false}:{today:string;ownerSetup?:boolean}) {
  const [today,setToday]=useState(initialToday);
  const current=today.slice(0,7);
  const [tab,setTab]=useState<Tab>("Visão geral"),[mode,setMode]=useState<Mode>(ownerSetup?"personal":"demo"),[month,setMonth]=useState(current),[filter,setFilter]=useState<Bank|"all">("all");
  const [demo,setDemo]=useState<WalletState>(()=>({due:sampleData(current,today).due,overrides:{}}));
  const [wallet,setWallet]=useState<WalletState>(emptyWallet),[walletReady,setWalletReady]=useState(false);
  const [live,setLive]=useState<{key:string;data:BankData[]}|null>(null),[rev,setRev]=useState(0),[walletError,setWalletError]=useState("");
  const [query,setQuery]=useState(""),[ledgerFilter,setLedgerFilter]=useState("all"),[agendaFilter,setAgendaFilter]=useState("month");
  const [editing,setEditing]=useState<Due|null>(null),[saving,setSaving]=useState(false),[error,setError]=useState(""),[toast,setToast]=useState("");
  const [needsSignIn,setNeedsSignIn]=useState(false);
  const [offline,setOffline]=useState(false);
  const [picking,setPicking]=useState(false);
  const demoKey="contas-em-dia:demo:v1:"+current;
  useEffect(()=>{
    try{
      const raw=localStorage.getItem(demoKey);
      if(raw){const s=JSON.parse(raw);if(Array.isArray(s.due)&&s.due.every(validateDue) && s.overrides && typeof s.overrides==="object") setDemo(s);}
      const savedMode=localStorage.getItem("contas-em-dia:modo");
      if(savedMode==="demo" || savedMode==="personal") setMode(savedMode);
      else if(window.matchMedia("(display-mode: standalone)").matches) setMode("personal");
    }catch{/* A demonstração continua disponível em memória. */}
  },[demoKey]);
  useEffect(()=>{
    if(mode!=="personal")return;
    const controller=new AbortController();setWalletReady(false);setWalletError("");setNeedsSignIn(false);
    fetch("/api/carteira",{signal:controller.signal,cache:"no-store"}).then(async r=>{
      if (r.status===401 || r.status===403 || r.redirected) {
        if(!controller.signal.aborted) setNeedsSignIn(true);
        throw new Error("Entre de novo para consultar sua agenda.");
      }
      const body=await r.json() as WalletState & {error?:string};if(!r.ok)throw new Error(body.error||"Falha ao ler sua agenda.");return body as WalletState;
    }).then(w=>{if(!controller.signal.aborted){setWallet(w);setWalletReady(true);}}).catch(e=>{if(!controller.signal.aborted)setWalletError(e instanceof TypeError || e instanceof SyntaxError ? "Não foi possível consultar sua agenda." : e.message);});
    return ()=>controller.abort();
  },[mode,rev]);
  useEffect(()=>{
    if(mode!=="personal")return;
    const c=new AbortController();
    Promise.all(bankIds.map(async b=>{
      try {
        const r=await fetch("/api/banco?"+new URLSearchParams({bank:b,month}),{signal:c.signal,cache:"no-store"});
        if(!r.ok)throw new Error();
        return await r.json() as BankData;
      }catch{return emptyBank(b,"error",["A consulta não terminou. Recarregue a conexão."]);}
    })).then(data=>{if(!c.signal.aborted)setLive({key:month+"#"+rev,data});});
    return ()=>c.abort();
  },[mode,month,rev]);
  useEffect(()=>{
    if (mode!=="personal") return;
    let lastCheck=Date.now();
    function refresh() {
      if (document.visibilityState!=="visible") return;
      const date=localDay();
      if (date!==today) {
        setToday(date);
        setMonth(m=>m===current ? date.slice(0,7) : m);
      } else if (Date.now()-lastCheck<15*60*1000) return;
      lastCheck=Date.now();
      setRev(r=>r+1);
    }
    function connectivity() {
      setOffline(!navigator.onLine);
      if (navigator.onLine) {lastCheck=0;refresh();}
    }
    setOffline(!navigator.onLine);
    window.addEventListener("online",connectivity);
    window.addEventListener("offline",connectivity);
    const timer=window.setInterval(refresh,60000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener("online",connectivity);
      window.removeEventListener("offline",connectivity);
    };
  },[mode,today,current]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(""),3500);return()=>clearTimeout(timer);},[toast]);
  function changeMode(m:Mode) {if(mode===m)return;setMode(m);setLive(null);setError("");setWalletError("");setToast("");setEditing(null);setFilter("all");try{localStorage.setItem("contas-em-dia:modo",m);}catch{}}
  function go(t:Tab){setTab(t);setError("");setEditing(null);window.scrollTo(0,0);}
  const loaded=live?.key===month+"#"+rev;
  const data=mode==="demo"?sampleData(month,today).data:loaded?live!.data:bankIds.map(b=>emptyBank(b));
  const w=mode==="demo"?demo:walletReady?wallet:emptyWallet();
  const canEdit=mode==="demo"||walletReady;
  async function save(c:Change) {
    if(saving||!canEdit)return false;
    setSaving(true);setError("");
    try{
      if(mode==="personal"){
        const r=await fetch("/api/carteira",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(c)});
        if(!r.ok){const body=await r.json() as {error?:string};throw new Error(body.error||"Falha ao salvar.");}
        setWallet(old=>updateWallet(old,c));
      }else{
        const next=updateWallet(demo,c);setDemo(next);
        try{localStorage.setItem(demoKey,JSON.stringify(next));}catch{}
      }
      setPicking(false);setEditing(null);setToast(c.action==="transfer"?"Classificação atualizada.":"Agenda atualizada.");
      return true;
    }catch(e){setError(e instanceof Error?e.message:"A alteração não foi salva.");return false;}
    finally{setSaving(false);}
  }
  function newDue() {
    setError("");
    setEditing({id:crypto.randomUUID(),bank:filter==="all"?"itau":filter,title:"",kind:"conta",date:month===current?today:month+"-01",cents:0,paid:false});
  }
  const selected=data.filter(d=>filter==="all"||d.bank===filter);
  const known=selected.filter(d=>d.balance!==null);
  const total=known.reduce((sum,d)=>sum+d.balance!,0);
  const allTx=classify(data.flatMap(d=>d.tx),w.overrides).filter(t=>filter==="all"||t.bank===filter).sort((a,b)=>b.date.localeCompare(a.date));
  const {incoming,outgoing}=cashTotals(allTx);
  const selectedSaved=w.due.filter(d=>filter==="all"||d.bank===filter);
  const planTx=classify(data.flatMap(d=>[...d.tx,...(d.upcoming ?? [])]),w.overrides).filter(t=>filter==="all"||t.bank===filter);
  const due=buildAgenda(selected,planTx,selectedSaved,month,today,w.overrides);
  const inMonth=due.filter(x=>x.month===month), open=inMonth.filter(x=>!x.paid && !x.verify);
  const late=due.filter(x=>!x.paid && x.date && x.date<today);
  const agenda=agendaFilter==="late"?late:agendaFilter==="all"?due:inMonth;
  const monthly=reserveTotals(open);
  const paydays=data.flatMap(b=>b.paydays ?? []);
  const fieldRows=allTx.filter(t=>(t.title+" "+banks[t.bank].name).toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")) &&
    (ledgerFilter==="all" || (ledgerFilter==="card"?t.rail==="card":ledgerFilter==="own"?t.internal:t.rail==="bank" && !t.pending && !t.internal && (ledgerFilter==="in"?t.cents>0:t.cents<0))));
  const sourceOk=selected.some(d=>d.state==="ok");
  const incomplete=mode==="personal" && loaded && selected.some(d=>d.state!=="ok"||d.warnings.length>0);
  const flow=(n:number)=>sourceOk?money(n):"—";
  const agendaReady=mode==="demo" || (loaded && (walletReady || !!walletError));
  const hasPlanData=sourceOk || selectedSaved.length>0 || selected.some(b=>b.loans.length>0);
  const monthlyCents=monthly.informed+monthly.forecast;
  const reserve=monthly.unknown && monthlyCents===0 ? "A confirmar" : money(monthlyCents);
  const scheduledAmount=agendaReady && hasPlanData ? reserve : "—";
  const suggestions=inMonth.filter(x=>!x.paid && !x.saved && bankSourceId(x.id,x.bank))
    .map(payable).filter((d):d is Due=>!!d && selectedSaved.some(x=>x.bank===d.bank && !x.paid && !bankSourceId(x.id,x.bank)));
  return <div className="app"><header className="topbar"><div className="shell topbar-in">
    <button className="brand" onClick={()=>go("Visão geral")} aria-label="Contas em Dia, visão geral"><span className="brandmark"><Activity size={23} strokeWidth={2.8}/></span><span>Contas <i>em Dia</i></span></button>
    <nav className="nav" aria-label="Navegação principal">{tabs.map(({label,icon:I})=><button key={label} aria-current={tab===label?"page":undefined} onClick={()=>go(label)}><I size={16}/>{label}</button>)}</nav>
    <div className="mode" aria-label="Dados exibidos"><button disabled={saving} aria-pressed={mode==="demo"} onClick={()=>changeMode("demo")} aria-label="Demonstração">Demo<span className="desktop-only">nstração</span></button><button disabled={saving} aria-pressed={mode==="personal"} onClick={()=>changeMode("personal")}>Minhas contas</button></div>
  </div></header><main className="shell">
    <div className="page-heading"><div><p className="eyebrow">{mode==="demo"?"Demonstração · dados fictícios":"Finanças pessoais"}</p><h1>{tab==="Agenda"?"Agenda de vencimentos":tab}</h1></div>
    {tab!=="Conexões"?<div className="controls"><BankSelect value={filter} change={setFilter}/><div className="month-select"><button aria-label="Mês anterior" onClick={()=>setMonth(m=>moveMonth(m,-1))}><ChevronLeft size={16}/></button><span>{monthName(month)}</span><button aria-label="Próximo mês" onClick={()=>setMonth(m=>moveMonth(m,1))}><ChevronRight size={16}/></button></div></div>:<button className="outline" onClick={()=>{changeMode("personal");setRev(n=>n+1);}}><RefreshCw size={16}/>Consultar conexões</button>}</div>
    {mode==="personal" && offline && <p className="warn" role="status">Sem internet. Os dados podem estar desatualizados. O app consultará as conexões novamente quando a rede voltar.</p>}
    {mode==="personal" && !offline && !loaded && <p className="notice" role="status">Consultando os bancos…</p>}
    {incomplete && !offline && tab!=="Conexões" && <div className="notice"><span>{sourceOk?"Cobertura parcial. Os totais usam os dados disponíveis.":ownerSetup && data.every(b=>b.state==="missing" && !b.loans.length) ? "Para consultar seus bancos, abra este endereço no PC e importe a configuração em Conexões." : "As contas bancárias ainda não forneceram dados para o painel."}</span><button className="text-button" onClick={()=>go("Conexões")}>Ver conexões</button></div>}
    {walletError && !offline && mode==="personal" && <div className="warn" role="alert">{walletError} {needsSignIn ? <a target="_top" className="text-button" href="/signin-with-chatgpt?return_to=/">Entrar na minha conta</a> : <button className="text-button" onClick={()=>setRev(n=>n+1)}>Tentar novamente</button>}</div>}
    {error && !editing && <p className="warn" role="alert">{error}</p>}
    {tab==="Visão geral" && <>
      <div className="top-grid"><section className="balance-panel">
        <div className="metric-title"><Wallet size={19}/>Saldo nas contas</div><div className="big-value">{known.length?money(total):"—"}</div>
        <div className="balance-detail">{mode==="demo"?"Saldo atual simulado":known.length?known.length+" de "+selected.length+" instituições com saldo informado":"Aguardando saldo informado"}</div>
        <div className="cash-row"><div><small><ArrowDownLeft size={16}/>Entradas do mês</small><strong>{flow(incoming)}</strong></div><div><small><ArrowUpRight size={16}/>Saídas do mês</small><strong>{flow(outgoing)}</strong></div></div>
      </section><section className="next-panel"><div className="metric-title"><CalendarDays size={19}/>A pagar no mês</div><div className="big-value">{scheduledAmount}</div>
        <div className="balance-detail">{agendaReady ? [monthly.forecast>0 ? money(monthly.forecast)+" em previsões" : open.length+" vencimentos",monthly.unknown ? monthly.unknown+" a confirmar" : "", inMonth.some(r=>r.verify && !r.paid) ? "há baixas a confirmar" : ""].filter(Boolean).join(" · ") : "Consultando agenda"}</div>
        <div className="next-footer"><span className="next-due">{open[0]?.date?"Primeiro vencimento · "+showDate(open[0].date):"Agenda do período"}</span><button className="text-button" onClick={()=>go("Agenda")}>Ver agenda</button></div></section></div>
      <PayPlan rows={due} month={month} today={today} paydays={paydays} ready={agendaReady} canShowTotal={hasPlanData}/>
      <section className="accounts-section"><div className="section-header"><h2>Minhas contas</h2><button className="text-button" onClick={()=>go("Conexões")}><Link2 size={15}/>Conexões</button></div>
        <div className="bank-grid">{data.map(b=><button className={"bank-card"+(filter===b.bank?" selected":"")} key={b.bank} aria-pressed={filter===b.bank} onClick={()=>setFilter(f=>f===b.bank?"all":b.bank)}>
          <span className="bank-line"><BankMark bank={b.bank}/><span>{banks[b.bank].name}</span></span><strong>{b.balance===null?"—":money(b.balance)}</strong>
          <small>{mode==="demo"?"Saldo simulado":b.state==="missing"?"A conectar":b.state==="error"?"Revisar conexão":b.asOf?"Atualizado em "+showDate(b.asOf):"Saldo informado"}</small></button>)}</div></section>
      <CreditCards data={selected} month={month} currentMonth={current}/>
      <div className="bottom-grid"><section className="panel"><div className="panel-head"><h2>Últimas movimentações</h2><button className="text-button" onClick={()=>go("Extrato")}>Ver extrato</button></div><Ledger rows={allTx.slice(0,5)} full={false} save={save} saving={saving}/></section>
      <section className="panel"><div className="panel-head"><h2>Vencimentos do mês</h2><button className="add-button" disabled={!canEdit} onClick={newDue} aria-label="Novo vencimento"><Plus size={17}/></button></div><AgendaList rows={open.slice(0,5)} today={today} full={false} save={save} edit={setEditing} saving={saving}/></section></div>
    </>}
    {tab==="Extrato" && <section className="panel"><div className="panel-head wrap"><div><h2>Movimentações</h2><p className="fine">O fluxo de caixa considera os débitos e créditos efetivados nas contas. As compras do cartão ficam no extrato para consulta.</p></div>
      <label className="search"><Search size={17}/><input type="search" aria-label="Pesquisar movimentação" placeholder="Pesquisar movimentação" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
      <div className="chips">{[["all","Todas"],["in","Entradas"],["out","Saídas"],["own","Transferências próprias"],["card","Cartão"]].map(([id,label])=><button key={id} aria-pressed={ledgerFilter===id} onClick={()=>setLedgerFilter(id)}>{label}</button>)}</div>
      <Ledger rows={fieldRows} full save={save} saving={saving||!canEdit}/></section>}
    {tab==="Agenda" && <><section className="panel"><div className="panel-head wrap"><div><h2>Contas, cartões e empréstimos</h2><p className="fine">Os vencimentos informados pelos bancos aparecem automaticamente. As previsões indicam quanto reservar enquanto o valor definitivo está pendente.</p></div><button className="primary" disabled={!canEdit} onClick={newDue}><Plus size={17}/>Adicionar avulso</button></div>
      <div className="chips">{[["month","No mês"],["late","Datas anteriores"],["all","Todos disponíveis"]].map(([id,label])=><button key={id} aria-pressed={agendaFilter===id} onClick={()=>setAgendaFilter(id)}>{label}</button>)}</div><AgendaList rows={agenda} today={today} full save={save} edit={x=>{setError("");setEditing(x);}} saving={saving||!canEdit}/></section>
      {suggestions.length>0 && <button className="text-button" onClick={()=>{setError("");setPicking(true);}}>Vincular vencimento já cadastrado</button>}
      <LoanPdfImport key={mode+"-"+filter} initialBank={filter} disabled={!canEdit || saving} save={records=>save({action:"contract",records})} settle={(bank,key)=>save({action:"settle-contract",bank,key})}/>
      <CreditCards data={selected} month={month} currentMonth={current} expanded/>
      {mode==="personal" && <div className="secondary"><LoanContracts data={selected} entries={inMonth} transactions={allTx} overrides={w.overrides} loading={!loaded} canEdit={canEdit} onInstallment={loan=>{
          setError("");
          setEditing({id:crypto.randomUUID(),bank:loan.bank,title:loan.title,kind:"emprestimo",
            date:month===current?today:month+"-01",cents:0,paid:false});
        }}/></div>}</>}
    {tab==="Conexões" && mode==="personal" && ownerSetup &&
      <ConnectionSetup active={loaded && data.some(b=>b.state!=="missing" || b.loans.length>0)} refresh={()=>setRev(n=>n+1)}/>}
    {tab==="Conexões" && mode==="personal" && (ownerSetup || walletReady) &&
      <AgendaTransfer hosted={ownerSetup} wallet={wallet} refresh={()=>setRev(n=>n+1)}/>}
    {tab==="Conexões" && <div className="connect-grid"><section className="panel"><div className="panel-head"><h2>Instituições</h2></div>{data.map(b=><div className="connection" key={b.bank}><BankMark bank={b.bank}/><div className="row-copy"><strong>{banks[b.bank].name}</strong><small>{mode==="demo"?"Exemplo de conta":b.state==="missing"?"Aguardando configuração":b.state==="ok"?"Conexão consultada":"Atenção à conexão"}</small>{mode==="personal" && b.warnings.map(note=><p className="fine" key={note}>{note}</p>)}</div>{mode==="personal"&&b.state==="ok"?<Check size={18}/>:<Landmark size={18}/>}</div>)}</section>
      <section className="panel guide"><div className="panel-head"><h2>Conectar pelo Meu Pluggy</h2></div><ol>
        <li>Crie sua conta no <a href="https://meu.pluggy.ai" target="_blank" rel="noreferrer">Meu Pluggy</a> e autorize o compartilhamento em cada instituição.</li>
        <li>Com o mesmo login, abra sua aplicação no <a href="https://dashboard.pluggy.ai" target="_blank" rel="noreferrer">Dashboard Pluggy</a>. Na aba Demo, use Conectar Conta e selecione MeuPluggy.</li>
        <li>Guarde o identificador de cada banco (itemId), o Client ID e o Client Secret. {ownerSetup ? "Use a configuração do PC nesta tela para conectá-los ao app." : "Configure-os nos segredos do servidor junto ao e-mail do titular do painel."}</li>
      </ol><p className="fine">A fonte pessoal atualiza diariamente. Contas domésticas e parcelas com dados incompletos podem ser incluídas na agenda.</p><a className="text-button" target="_blank" rel="noreferrer" href="https://meu.pluggy.ai/api-guide"><CircleHelp size={15}/>Guia oficial de integração</a></section></div>}
  </main>{picking && <SuggestionPicker suggestions={suggestions} saved={w.due} busy={saving} error={error}
    close={()=>setPicking(false)} link={(record,target)=>save({action:"link",record,target:target.id})}/>}
  {editing && <DueForm key={editing.id} initial={editing} saving={saving} error={error} close={()=>setEditing(null)} save={r=>save({action:w.due.some(d=>d.id===r.id)?"edit":r.id.includes(":bill:")?"import":"save",record:r})}/>}
  {toast && <div className="toast" role="status"><Check size={16}/>{toast}</div>}</div>;
}

