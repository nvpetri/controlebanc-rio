"use client";
import { useRef, useState } from "react";
import { FileKey2, ShieldCheck } from "lucide-react";
import { banks, type Bank } from "../lib/finance";
import { configLimit, connectedBanks, parseLocalSettings } from "../lib/pluggy-settings";

async function readConfig(file: File | undefined) {
  if (!file || file.size > configLimit) throw new Error();
  const content = parseLocalSettings(await file.text());
  if (!content) throw new Error();
  return content;
}

export function ConnectionSetup({active, refresh}:{active:boolean; refresh:()=>void}) {
  const input = useRef<HTMLInputElement>(null);
  const [names,setNames] = useState<Bank[]>([]);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");

  function clear() {
    if(input.current) input.current.value="";
    setNames([]);
    setMessage("");
    setError("");
  }

  async function inspect(file: File | undefined) {
    setNames([]);
    setMessage("");
    setError("");
    if (!file) return;
    setBusy(true);
    try {
      setNames(connectedBanks(await readConfig(file)));
    } catch {
      clear();
      setError("Confira o .dev.vars. Ele precisa ter o Client ID, o Client Secret e ao menos um itemId válido, sem repetir o mesmo item em bancos diferentes.");
    } finally {setBusy(false);}
  }

  async function change(action:"save"|"remove") {
    if (action==="remove" && !window.confirm("Remover as credenciais salvas neste app? A agenda, os arquivos do PC e as autorizações na Pluggy serão preservados.")) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const settings = action==="save" ? await readConfig(input.current?.files?.[0]) : undefined;
      const r = await fetch("/api/configuracao", {
        method:"POST", redirect:"error", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,settings})
      });
      if (!r.ok || !(await r.json() as {ok?:boolean}).ok) {
        setError(r.status===401 || r.status===403 ? "Reabra o endereço privado e entre com a conta do titular."
          : "Não foi possível alterar as conexões. Confira as credenciais e tente novamente.");
        return;
      }
      clear();
      setMessage(action==="save" ? "Configuração salva. Confira abaixo a situação de cada banco." : "Credenciais removidas deste app.");
      refresh();
    } catch {setError("Não foi possível confirmar a alteração. Reabra o app e confira as conexões.");}
    finally {setBusy(false);}
  }

  return <section className="panel setup-panel">
    <h2><ShieldCheck size={20} aria-hidden="true"/> Conectar com a configuração do PC</h2>
    <p className="fine">No computador, escolha o arquivo <code>.dev.vars</code> da pasta do projeto. A configuração salva aqui vale para o PC e o iPhone neste endereço privado.</p>
    <input ref={input} type="file" hidden aria-label="Arquivo de configuração da Pluggy"
      onChange={event=>inspect(event.target.files?.[0])}/>
    {names.length===0 ?
      <div className="setup-actions">
        <button className="outline" disabled={busy} onClick={()=>input.current?.click()}><FileKey2 size={17}/>Selecionar .dev.vars</button>
        {active && <button className="text-button subtle" disabled={busy} onClick={()=>change("remove")}>Remover credenciais salvas</button>}
      </div> :
      <>
        <p className="setup-list">{names.map(bank=>banks[bank].name).join(" · ")}</p>
        <p className="fine">Ao salvar, somente o Client ID, o Client Secret e os identificadores desses bancos serão enviados ao servidor deste app e armazenados com criptografia. Esta lista substitui as conexões salvas aqui. A agenda e o arquivo original ficam intactos.</p>
        <div className="setup-actions">
          <button className="primary" disabled={busy} onClick={()=>change("save")}>{busy ? "Validando…" : "Salvar neste app privado"}</button>
          <button className="quiet" disabled={busy} onClick={clear}>Cancelar</button>
        </div>
      </>}
    {message && <p className="in-ink" role="status">{message}</p>}
    {error && <p className="warn" role="alert">{error}</p>}
  </section>;
}
