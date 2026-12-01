const fold = (value:string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g,"")
  .toLowerCase().trim().replace(/\s+/g," ");

const loanCategories = new Set([
  "loans","emprestimos","financing","financiamento","real estate financing","financiamento imobiliario",
  "vehicle financing","financiamento de veiculos","student loan","emprestimo estudantil",
  "loan repayment","pagamento de emprestimo",
]);
const loanProduct = /\b(?:emprestimos?|financiament[oa]s?|consignado|credito pessoal|crediario|capital de giro)\b/;
const repayment = /\b(?:parc(?:ela)?s?|prestac(?:ao|oes)|pagamento|pgto|pagto|amortizacao|amortiz|debito|deb|liquidacao|quitacao)\b/;
const unrelated = /\b(?:tarifas?|juros|mora|iof|seguros?|estorno|devolucao|liberacao|desembolso|simulacao|proposta|fatura|cheque especial|interest|overdraft|fees?|refund|reversal)\b/;

export function isLoanDebit(row:{description?:string;descriptionRaw?:string;category?:string;operationType?:string}) {
  const category=fold(row.category ?? "");
  const descriptions=[row.description,row.descriptionRaw].filter((s):s is string=>!!s).map(fold);
  if (unrelated.test(category) || descriptions.some(s=>unrelated.test(s))) return false;
  const classified=loanCategories.has(category);
  const operation=row.operationType;
  if (operation && !["OPERACAO_CREDITO","OUTROS","BOLETO","CONVENIO_ARRECADACAO"].includes(operation)) return false;
  // A boleto or convenio is just a payment rail. Require loan-specific evidence as well.
  return classified || descriptions.some(s=>loanProduct.test(s) && (repayment.test(s) || operation==="OPERACAO_CREDITO"));
}

const counterPattern = /\b(?:parcela|parc|presta[cç][aã]o)\.?\s*(?:n[º°o.]\s*)?(\d{1,3})\s*(?:\/|de\s+)(\d{1,3})\b/i;
const genericTitle = /^(?:movimentacao|(?:pagamento|debito)(?: (?:automatico|de boleto))?|pgto|pagto|boleto|outros)$/;

export function loanStatementTitle(title:string, raw?:string) {
  const original=raw?.trim();
  if (original && (genericTitle.test(fold(title)) || !counterPattern.test(title) && counterPattern.test(original))) return original;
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
