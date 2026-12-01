import {moveMonth, type BankData, type Bill, type Payday, type Tx} from "./finance";

// Only explicit payroll and identified household/loan debits are eligible for forecasts.
export function cashPlan(rows: Tx[], month: string, today: string): Required<Pick<BankData,"upcoming"|"regularExpenses"|"paydays">> {
  const next = moveMonth(month,1);
  const upcoming = rows.filter(t => t.scheduled && t.date.startsWith(next));
  const paydays: Payday[] = [];
  const regularExpenses: Bill[] = [];
  const groups = new Map<string,Tx[]>();
  for (const t of rows) {
    if (t.internal || t.rail !== "bank") continue;
    if (t.payroll && t.cents > 0 && t.scheduled && t.date >= today) paydays.push({date:t.date,estimated:false});
    if (!(t.payroll && t.cents > 0) && !(t.cents < 0 && (t.loanPayment || t.recurringBill))) continue;
    const name = t.title.trim().toLocaleLowerCase("pt-BR").replace(/\s+/g," ");
    const series = t.payroll ? "pay:"+name+":"+(Number(t.date.slice(-2)) <= 15 ? 1 : 2) : "due:"+name;
    const group = groups.get(series) ?? [];
    group.push(t);
    groups.set(series,group);
  }
  const anchor = today.slice(0,7);
  for (const group of groups.values()) {
    // Match exactly one posting in each of the three immediately preceding complete months.
    const history = [-3,-2,-1].map(offset => group.filter(t => !t.pending && t.date.startsWith(moveMonth(anchor,offset))));
    if (history.some(period => period.length !== 1)) continue;
    const samples = history.map(period => period[0]);
    const last = samples[2];
    const days = samples.map(t => Number(t.date.slice(-2))).sort((a,b)=>a-b);
    if (days[2]-days[0] > 3) continue;
    if (!last.payroll && !samples.every(t => t.cents === last.cents)) continue;
    for (const target of [month,next]) {
      if (target < anchor || target > moveMonth(anchor,1) || group.some(t => t.date.startsWith(target))) continue;
      const lastDay = new Date(Date.parse(moveMonth(target,1)+"-01T00:00:00Z")-1).getUTCDate();
      const date = target+"-"+String(Math.min(days[1],lastDay)).padStart(2,"0");
      if (date < today) continue;
      if (last.payroll) paydays.push({date,estimated:true});
      else regularExpenses.push({id:last.bank+":recurring:"+last.id+":"+target,title:last.title,bank:last.bank,
        date,cents:-last.cents,kind:last.loanPayment ? "emprestimo" : "conta"});
    }
  }
  return {upcoming,regularExpenses,paydays};
}
