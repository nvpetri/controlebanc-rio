import {moveMonth, type BankData, type Payday, type Tx} from "./finance";
import {loanContractNumber, loanSeries, projectedLoanTitle} from "./loan-payments";

function historyFor(group:Tx[], anchor:string, today:string) {
  const months=[-3,-2,-1].map(offset=>group.filter(t=>!t.pending && t.date<=today && t.date.startsWith(moveMonth(anchor,offset))));
  const last=months[2][0];
  if (!last || months.some(m=>m.length>1) || months[1].length!==1) return [];
  const samples=months.flat();
  const counter=last.loanPayment ? loanSeries(last.title) : undefined;
  const lastNumber=counter?.number;
  if (lastNumber) {
    const consecutive=samples.every((t,i)=>loanSeries(t.title).number===lastNumber-(samples.length-1-i));
    return consecutive ? samples : [];
  }
  return samples.length===3 ? samples : [];
}

// Forecasts use only identified payroll, loan payments, or household bills.
export function cashPlan(rows: Tx[], month: string, today: string): Required<Pick<BankData,"upcoming"|"regularExpenses"|"paydays">> {
  const next=moveMonth(month,1);
  const upcoming=rows.filter(t=>t.scheduled && t.date.startsWith(next));
  const paydays: Payday[]=[];
  const regularExpenses: NonNullable<BankData["regularExpenses"]>=[];
  const groups=new Map<string,Tx[]>();
  const settlements=new Map<string,string>();
  for (const t of rows) {
    if (t.internal || t.rail!=="bank") continue;
    if (t.loanEvent==="settlement") {
      const number=loanContractNumber(t.title);
      if (number && !t.pending && t.date<=today) settlements.set(number,t.date);
    }
    if (t.loanEvent || t.loanFunding) continue;
    if (t.payroll && t.cents>0 && t.scheduled && t.date>=today) paydays.push({date:t.date,estimated:false});
    if (!(t.payroll && t.cents>0) && !(t.cents<0 && (t.loanPayment || t.recurringBill))) continue;
    const name=t.title.trim().toLocaleLowerCase("pt-BR").replace(/\s+/g," ");
    let series="due:"+name;
    if (t.payroll) series="pay:"+name+":"+(Number(t.date.slice(-2))<=15 ? 1 : 2);
    if (t.loanPayment) {
      const {key}=loanSeries(t.title);
      if (!key) continue;
      series="loan:"+key;
    }
    const group=groups.get(series) ?? [];
    group.push(t);
    groups.set(series,group);
  }
  const anchor=today.slice(0,7);
  const nextAnchor=moveMonth(anchor,1);
  for (const group of groups.values()) {
    const current=group.filter(t=>t.date.startsWith(anchor));
    const postedThisMonth=current.some(t=>!t.pending && t.date<=today);
    for (const target of [month,next]) {
      if (target<anchor || target>nextAnchor || group.some(t=>t.date.startsWith(target))) continue;
      const basis=target===nextAnchor && postedThisMonth ? nextAnchor : anchor;
      const samples=historyFor(group,basis,today);
      const last=samples.at(-1);
      if (!last) continue;
      const number=last.loanPayment && loanContractNumber(last.title);
      if (number && (settlements.get(number) ?? "")>=last.date) continue;
      const days=samples.map(t=>Number(t.date.slice(-2))).sort((a,b)=>a-b);
      if (days[days.length-1]-days[0]>3 || !last.payroll && !samples.every(t=>t.cents===last.cents)) continue;
      const usualDay=days.length===3 ? days[1] : Number(last.date.slice(-2));
      const counter=last.loanPayment ? loanSeries(last.title) : undefined;
      let title=last.title;
      const lastNumber=counter?.number;
      if (lastNumber && counter.total) {
        const offset=target===basis ? 1 : 2;
        if (lastNumber+offset>counter.total) continue;
        // A second debit or an inconsistent scheduled installment makes the series ambiguous.
        const expectedCurrent=basis===nextAnchor ? lastNumber : lastNumber+1;
        if (current.length>1 || current.some(t=>loanSeries(t.title).number!==expectedCurrent || t.cents!==last.cents)) continue;
        title=projectedLoanTitle(title,lastNumber+offset,counter.total);
      }
      const lastDay=new Date(Date.parse(moveMonth(target,1)+"-01T00:00:00Z")-1).getUTCDate();
      const date=target+"-"+String(Math.min(usualDay,lastDay)).padStart(2,"0");
      if (date<today) continue;
      if (last.payroll) paydays.push({date,estimated:true});
      else regularExpenses.push({id:last.bank+":recurring:"+last.id+":"+target,title,bank:last.bank,
        date,cents:-last.cents,kind:last.loanPayment ? "emprestimo" : "conta",evidenceIds:samples.map(t=>t.id)});
    }
  }
  return {upcoming,regularExpenses,paydays};
}
