import {moveMonth,validDate,validateDue,type Bank,type Due} from "./finance";
import {loanContractNumber,loanFunding} from "./loan-payments";

export type Installment = {number:number;date:string;cents:number;paid:boolean};
export const maxInstallments=600;
const iso=(s:string)=>s.split("/").reverse().join("-");
const brMoney=String.raw`(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}`;
const cents=(s:string)=>Number(s.replace(/[.,]/g,""));
const unsupported="O PDF precisa trazer um cronograma com número, vencimento e valor ou um resumo de parcelas mensais com valor fixo, quantidade e primeiro vencimento.";
export function parseContract(text:string) {
  const lines=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().split(/\r?\n/).map(l=>l.replace(/\s+/g," ").trim());
  const full=lines.join(" ");
  const reference=lines.map(loanContractNumber).find(Boolean);
  const funding=loanFunding(lines.filter(l=>/modalidade|produto|consignado|antecipacao (?:do |de )?(?:fgts|saque aniversario)/.test(l)).slice(0,5).join(" "));
  const installments:Installment[]=[];
  if (/\b(?:situacao|status)(?: do contrato)?\s*[:\-]?\s*(?:quitad[oa]|liquidad[oa])\b|^termo de quitacao integral\b/.test(full))
    return {reference,funding,installments,settled:true};
  // Read only unambiguous schedule rows. Extra monetary columns require an explicit parser for that layout.
  const table=new RegExp(String.raw`^(?:parcela\s+)?(\d{1,3})\s*[-|; ]+\s*(\d{2}/\d{2}/\d{4})\s*[-|; ]+\s*(?:r\$\s*)?(${brMoney})(?:\s+(paga|pago|quitada|em aberto|a vencer|pendente|vencida))?$`);
  let tableRows=0;
  let moneyColumns:string[]=[];
  const columnNames=/valor (?:da )?(?:parcela|prestacao)|prestacao|amortizacao|juros|saldo devedor|seguro|iof|tarifa/g;
  for(const line of lines) {
    if (/^(?:parcela\s+)?\d{1,3}\s*[-|; ]+\s*\d{2}\/\d{2}\/\d{4}/.test(line)) tableRows++;
    if(/vencimento/.test(line)) moneyColumns=(line.split("vencimento").pop() ?? "").match(columnNames) ?? [];
    const details=/^(?:parcela\s+)?(\d{1,3})\s+(\d{2}\/\d{2}\/\d{4})\s+(.+)$/.exec(line);
    if(details && moneyColumns.length>0) {
      const values=details[3].match(new RegExp(brMoney,"g")) ?? [];
      const indexes=moneyColumns.map((h,i)=>/prestacao|parcela/.test(h)?i:-1).filter(i=>i>=0);
      const suffix=details[3].replace(new RegExp("(?:r\\$\\s*)?"+brMoney,"g"),"").trim();
      if(values.length===moneyColumns.length && indexes.length===1 && /^(?:paga|pago|quitada|em aberto|a vencer|pendente|vencida)?$/.test(suffix)) {
        installments.push({number:Number(details[1]),date:iso(details[2]),cents:cents(values[indexes[0]]),paid:["paga","pago","quitada"].includes(suffix)});
      }
      continue;
    }
    const match=table.exec(line);
    if(match) installments.push({number:Number(match[1]),date:iso(match[2]),cents:cents(match[3]),paid:["paga","pago","quitada"].includes(match[4])});
  }
  const stated=/(?:quantidade|numero|total) de (?:parcelas|prestacoes)\s*[:\-]?\s*(\d{1,3})\b/.exec(full)?.[1];
  if(tableRows && (installments.length!==tableRows || stated && Number(stated)!==installments.length))
    throw Error("O cronograma do PDF tem linhas ou colunas que não consegui identificar com segurança.");
  if(!installments.length) {
    const count=Number(stated ?? /\b(\d{1,3}) (?:parcelas|prestacoes) mensais/.exec(full)?.[1]);
    const amount=new RegExp(String.raw`(?:valor (?:da|de cada) (?:parcela|prestacao)|(?:parcelas|prestacoes) mensais(?: e (?:fixas|iguais))? de)\s*[:\-]?\s*(?:r\$\s*)?(${brMoney})\b`).exec(full)?.[1];
    const first=/(?:primeiro vencimento|(?:vencimento (?:da )?)?(?:primeira|1[ªa]) (?:parcela|prestacao)(?:\s*[-–]\s*vencimento)?)\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/.exec(full)?.[1];
    if (!amount || !first || !validDate(iso(first)) || !(count>=1 && count<=maxInstallments) ||
        count>1 && !/\b(?:mensais|mensal)\b/.test(full) || /\b(?:sac|parcelas variaveis|parcela balao)\b/.test(full)) throw Error(unsupported);
    const anchor=iso(first);
    for(let i=0;i<count;i++) {
      const month=moveMonth(anchor.slice(0,7),i);
      const last=new Date(Date.parse(moveMonth(month,1)+"-01T00:00:00Z")-86400000).getUTCDate();
      installments.push({number:i+1,date:month+"-"+String(Math.min(Number(anchor.slice(-2)),last)).padStart(2,"0"),cents:cents(amount),paid:false});
    }
  }
  installments.sort((a,b)=>a.number-b.number);
  if(installments.length>maxInstallments || installments.some((p,i)=>p.number!==i+1 || !validDate(p.date) || !p.cents ||
    p.cents>999999999999 || (i>0 && installments[i-1].date>=p.date))) throw Error("Confira a sequência, os vencimentos e os valores no PDF.");
  return {reference,funding,installments,settled:false};
}

export function contractRecords(plan:ReturnType<typeof parseContract>,bank:Bank,key:string):Due[] {
  const product=plan.funding==="payroll" ? "Consignado" : plan.funding==="fgts" ? "Antecipação FGTS" : "Empréstimo";
  return plan.installments.map(p=>({id:`pdf:${bank}:${key}:${p.number}`,bank,kind:"emprestimo",
    title:`${product}${plan.reference ? " · Contrato "+plan.reference.slice(0,36) : ""} · Parcela ${p.number}/${plan.installments.length}`,
    date:p.date,cents:p.cents,paid:p.paid}));
}

export function validContractRecords(rows:unknown):rows is Due[] {
  if(!Array.isArray(rows) || !rows.length || rows.length>maxInstallments) return false;
  const prefix=typeof rows[0]?.id==="string" ? rows[0].id.split(":").slice(0,3).join(":") : "";
  return rows.every((r,i)=>validateDue(r) && r.kind==="emprestimo" && r.bank===rows[0].bank &&
    new RegExp("^pdf:"+r.bank+":[a-f0-9]{64}$").test(prefix) && r.id===prefix+":"+(i+1) && (!i || rows[i-1].date<r.date));
}
