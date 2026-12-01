import type {LoanEvent, LoanFunding} from "./finance";

const fold = (value:string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g,"")
  .toLowerCase().trim().replace(/\s+/g," ");

const loanCategories = new Set([
  "loans","emprestimos","financing","financiamento","real estate financing","financiamento imobiliario",
  "vehicle financing","financiamento de veiculos","student loan","emprestimo estudantil",
  "loan repayment","pagamento de emprestimo",
]);
const loanProduct = /\b(?:emprestimos?|financiament[oa]s?|consignad[oa]s?|credito (?:pessoal|do trabalhador)|crediario|capital de giro)\b/;
const repayment = /\b(?:parc(?:ela)?s?|prestac(?:ao|oes)|pagamento|pgto|pagto|amortizacao|amortiz|debito|deb|liquida(?:cao|do)|quita(?:cao|do))\b/;
const unrelated = /\b(?:tarifas?|juros|mora|iof|seguros?|estorno|devolucao|liberacao|desembolso|simulacao|proposta|fatura|cheque especial|interest|overdraft|fees?|refund|reversal)\b/;

export function loanFunding(label:string):LoanFunding|undefined {
  const text=fold(label.replace(/[_-]/g," "));
  if (/\b(?:consignad[oa]s?|credito do trabalhador|com consignacao|desconto em folha)\b/.test(text)) return "payroll";
  if (/\bfgts\b/.test(text) && /\b(?:antecipacao|saque aniversario|emprestimo (?:do |de )?fgts|credito (?:do |de )?fgts)\b/.test(text)) return "fgts";
  if (/\bantecipacao (?:do |de )?saque aniversario\b/.test(text)) return "fgts";
}

export function loanContractNumber(label:string) {
  const match=/\bcontr(?:ato)?\.?\s*(?:n[º°o.]?\s*)?[:#-]?\s*([a-z0-9]+(?:[-/.][a-z0-9]+)*)/i.exec(fold(label));
  return match && /\d/.test(match[1]) ? match[1] : undefined;
}

type StatementRow = {description?:string;descriptionRaw?:string;category?:string;operationType?:string};

export function isLoanDebit(row:{description?:string;descriptionRaw?:string;category?:string;operationType?:string}) {
  const category=fold(row.category ?? "");
  const descriptions=[row.description,row.descriptionRaw].filter((s):s is string=>!!s).map(fold);
  if (unrelated.test(category) || descriptions.some(s=>unrelated.test(s))) return false;
  const classified=loanCategories.has(category);
  const operation=row.operationType;
  if (operation && !["OPERACAO_CREDITO","OUTROS","BOLETO","CONVENIO_ARRECADACAO"].includes(operation)) return false;
  // A boleto or convenio is just a payment rail. Require loan-specific evidence as well.
  return classified || descriptions.some(s=>(loanProduct.test(s) || loanFunding(s)) && (repayment.test(s) || operation==="OPERACAO_CREDITO") ||
    operation==="OPERACAO_CREDITO" && settled.test(s));
}

const notMovement=/\b(?:estorno|cancelamento|reembolso|devolucao|simulacao|oferta|proposta|tarifa|juros|iof|seguro|portabilidade de salario)\b/;
const released=/\b(?:liberacao|liberad[oa]|contratacao|contratad[oa]|desembolso|deposito de emprestimo|credito (?:do|de) emprestimo|loan disbursement)\b/;
const settled=/\b(?:quita(?:cao|do)|liquida(?:cao|do)|pagamento (?:integral|total)(?: do| de)? emprestimo)\b/;
const partial=/\b(?:parcial|parc(?:ela)?s?|prestac(?:ao|oes))\b/;

export function loanMovement(row:StatementRow,cents:number):{event:LoanEvent|"installment";funding?:LoanFunding}|undefined {
  if (!cents) return;
  const labels=[row.description,row.descriptionRaw,row.category].filter(Boolean).join(" ");
  const text=fold(labels.replace(/[_-]/g," "));
  if (notMovement.test(text)) return;
  const funding=loanFunding(text);
  const product=loanProduct.test(text) || !!funding || loanCategories.has(fold(row.category ?? "")) ||
    row.operationType==="OPERACAO_CREDITO" && (settled.test(text) || released.test(text));
  if (!product) return;
  if (cents>0) {
    const namedAdvance=funding==="fgts" && /\bantecipacao\b/.test(text);
    const namedCredit=funding==="payroll" && !repayment.test(text) && !/\b(?:salario|folha de pagamento|parcela)\b/.test(text);
    if (namedAdvance || released.test(text) || (namedCredit && (!row.operationType || ["OPERACAO_CREDITO","OUTROS"].includes(row.operationType))) ||
      (row.operationType==="OPERACAO_CREDITO" && !repayment.test(text)))
      return {event:"release",funding};
    return;
  }
  const full=settled.test(text) && !partial.test(text);
  const identifiedTransfer=full && !!loanContractNumber(labels) && ["PIX","TED","TRANSFERENCIA_MESMA_INSTITUICAO"].includes(row.operationType ?? "");
  if (!identifiedTransfer && !isLoanDebit(row)) return;
  return {event:full ? "settlement" : "installment",funding};
}

const counterPattern = /\b(?:parcela|parc|presta[cç][aã]o)\.?\s*(?:n[º°o.]\s*)?(\d{1,3})\s*(?:\/|de\s+)(\d{1,3})\b/i;
const genericTitle = /^(?:movimentacao|(?:pagamento|debito)(?: (?:automatico|de boleto))?|pgto|pagto|boleto|outros)$/;

export function loanStatementTitle(title:string, raw?:string) {
  const original=raw?.trim();
  if (original && (genericTitle.test(fold(title)) || !counterPattern.test(title) && counterPattern.test(original) ||
    !loanContractNumber(title) && loanContractNumber(original) || !loanFunding(title) && loanFunding(original) ||
    !settled.test(fold(title)) && settled.test(fold(original)))) return original;
  return title;
}

export function loanSeries(title:string) {
  const match=counterPattern.exec(title);
  const number=Number(match?.[1]), total=Number(match?.[2]);
  const key=fold(title);
  if (!match) return {key:genericTitle.test(key) ? "" : key};
  if (number<1 || total<number) return {key:""};
  // Preserve the product and contract reference; only the installment number changes.
  return {key:fold(title.replace(counterPattern,"parcela de "+total)),number,total};
}

export function projectedLoanTitle(title:string, number:number, total:number) {
  return title.replace(counterPattern,"Parcela "+number+" de "+total);
}
