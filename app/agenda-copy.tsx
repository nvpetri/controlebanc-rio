"use client";
import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { readAgendaCopy, type AgendaCopy } from "../lib/agenda-copy";

export function AgendaTransfer({wallet,hosted,refresh}:{wallet:AgendaCopy; hosted:boolean; refresh:()=>void}) {
  const input = useRef<HTMLInputElement>(null);
  const [copy,setCopy] = useState<AgendaCopy|null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");

  function download() {
    const body = readAgendaCopy(wallet);
    if (!body) {setError("Não foi possível preparar a agenda para exportação."); return;}
    const url = URL.createObjectURL(new Blob([JSON.stringify(body)],{type:"application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "contas-em-dia-agenda.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }

  async function inspect(file?:File) {
    if (!file) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error();
      const agenda = readAgendaCopy(JSON.parse(await file.text()));
      if (!agenda) throw new Error();
      setCopy(agenda);
    } catch {setError("Escolha uma agenda válida, com até 2.000 vencimentos e 2.500 classificações.");}
    finally {if (input.current) input.current.value=""; setBusy(false);}
  }

  async function restore() {
    if (!copy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/configuracao", {
        method:"POST", redirect:"error", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"agenda-copy",copy})
      });
      if (!r.ok || !(await r.json() as {ok?:boolean}).ok) throw new Error();
      setCopy(null);
      setMessage("Agenda importada. Registros com o mesmo identificador foram preservados.");
      refresh();
    } catch {setError("Não foi possível confirmar a importação. Consulte a agenda e tente de novo.");}
    finally {setBusy(false);}
  }

  if (!hosted && !wallet.due.length && !Object.keys(wallet.overrides).length) return null;
  return <details className="panel setup-panel copy-panel">
    <summary>{hosted ? "Importar agenda do PC" : "Exportar agenda"}</summary>
    {hosted ? <>
      <p className="fine">Se você já cadastrou parcelas, marcou pagamentos ou mudou classificações no app local, exporte a agenda em Conexões no PC. Selecione aqui o JSON gerado para copiar esses registros uma vez.</p>
      <input ref={input} hidden type="file" accept=".json,application/json" aria-label="Agenda do PC"
        onChange={event=>inspect(event.target.files?.[0])}/>
      {copy ? <>
        <p className="setup-list">{copy.due.length} vencimentos · {Object.keys(copy.overrides).length} classificações</p>
        <p className="fine">Ao confirmar, os registros serão enviados à sua agenda privada. Para um mesmo identificador, o registro deste app será mantido.</p>
        <div className="setup-actions">
          <button className="primary" disabled={busy} onClick={restore}>{busy ? "Importando…" : "Confirmar importação"}</button>
          <button className="quiet" disabled={busy} onClick={()=>{setCopy(null);setError("");}}>Cancelar</button>
        </div>
      </> : <button className="outline" disabled={busy} onClick={()=>input.current?.click()}><Upload size={16}/>Selecionar agenda</button>}
    </> : <>
      <p className="fine">O arquivo inclui os vencimentos salvos, baixas e classificações. Guarde-o em uma pasta privada. Os dados nele ficam legíveis.</p>
      <button className="outline" onClick={download}><Download size={16}/>Baixar agenda</button>
    </>}
    {message && <p role="status" className="in-ink">{message}</p>}
    {error && <p role="alert" className="warn">{error}</p>}
  </details>;
}
