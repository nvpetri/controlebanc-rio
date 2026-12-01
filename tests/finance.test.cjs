// Run with node --test tests/finance.test.cjs. Transpile only project TypeScript
// through the TypeScript compiler already used by the application.
const fs = require("node:fs");
const Module = require("node:module");
const assert = require("node:assert/strict");
const test = require("node:test");
const ts = require("typescript");
Module._extensions[".ts"] = Module._extensions[".tsx"] = (mod, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename,"utf8"),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
  });
  mod._compile(outputText, filename);
};
const { cashTotals, classify, sampleData, validateDue }=require("../lib/finance.ts");
const {readBank, normalizeTx, ownsIntegration}=require("../lib/pluggy.ts");
const t=(id,bank,cents,more={})=>({id,bank,cents,title:id,date:"2026-12-01",rail:"bank",pending:false,internal:false,...more});
const reference="pix-provider-ref-812345";
test("Pix próprio, compras no crédito e agendamentos não duplicam o caixa",()=>{
  const rows=classify([
    t("sal","itau",250000),t("deb","itau",-34000),
    t("ida","itau",-32000,{ref:reference}),t("volta","nubank",32000,{ref:reference}),
    t("cartao","nubank",-34000,{rail:"card"}),t("agendado","picpay",-3300,{pending:true})
  ],{});
  assert.deepEqual(cashTotals(rows),{incoming:250000,outgoing:34000});
  assert.deepEqual(rows.filter(x=>x.internal).map(x=>x.id),["ida","volta"]);
});
test("dois Pix de mesmo valor, sem referência comum, permanecem distintos",()=>{
  const rows=[t("a","itau",-12000),t("b","picpay",12000)];
  assert.deepEqual(cashTotals(classify(rows,{})),{incoming:12000,outgoing:12000});
  assert.deepEqual(cashTotals(classify(rows,{a:true,b:true})),{incoming:0,outgoing:0});
});
test("validação rejeita centavos fracionários e datas inexistentes",()=>{
  const due=sampleData("2026-12","2026-12-01").due[0];
  assert.ok(validateDue(due));assert.equal(validateDue({...due,date:"2026-02-30"}),false);
  assert.equal(validateDue({...due,cents:10.2}),false);assert.equal(validateDue({...due,cents:0}),false);
});
test("apenas o e-mail autorizado pode acessar a integração",()=>{
  assert.equal(ownsIntegration({},"teste@example.invalid"),false);
  assert.equal(ownsIntegration({FINANCE_OWNER_EMAIL:"owner@example.invalid"},"outro@example.invalid"),false);
  assert.equal(ownsIntegration({FINANCE_OWNER_EMAIL:"Owner@example.invalid"},"owner@example.invalid"),true);
});
test("uma configuração ausente não chama o provedor",async()=>{
  let called=false;
  const result=await readBank({},"itau","2026-12",()=>{called=true;throw Error();});
  assert.equal(result.state,"missing");assert.equal(result.balance,null);assert.equal(called,false);
});
test("páginas de extrato são reunidas e deduplicadas, e o saldo do cartão fica fora do saldo em contas",async()=>{
  const config={PLUGGY_CLIENT_ID:"demo",PLUGGY_CLIENT_SECRET:"fixture",PLUGGY_ITAU_ITEM_ID:"test-item"};
  const tx=(id,amount,extra={})=>({id,amount,description:id,currencyCode:"BRL",date:"2026-12-01",type:amount>=0?"CREDIT":"DEBIT",status:"POSTED",...extra});
  const urls=[];
  const mock=async(input,opts)=>{
    const u=new URL(input);urls.push(u);assert.equal(u.origin,"https://api.pluggy.ai");
    if(u.pathname==="/auth"){assert.equal(opts.method,"POST");return Response.json({apiKey:"test-key"});}
    assert.equal(opts.headers["X-API-KEY"],"test-key");
    switch(u.pathname){
      case "/items/test-item":return Response.json({status:"UPDATED",lastUpdatedAt:"2026-12-01T03:00:00Z"});
      case "/accounts":return Response.json({results:[
        {id:"checking",type:"BANK",currencyCode:"BRL",balance:402.31},
        {id:"savings",type:"BANK",currencyCode:"BRL",balance:0},
        {id:"card",type:"CREDIT",subtype:"CREDIT_CARD",currencyCode:"BRL",balance:67.5,name:"Cartão"}
      ]});
      case "/v2/transactions":{
        const a=u.searchParams.get("accountId");
        if(a==="card")return Response.json({results:[tx("compra",67.5,{type:"DEBIT"})],next:null});
        if(a==="savings")return Response.json({results:[],next:null});
        assert.equal(u.searchParams.get("dateFrom"),"2026-09-01T00:00:00.000Z");
        assert.equal(u.searchParams.get("dateTo"),"2027-01-31T23:59:59.999Z");
        return u.searchParams.has("after")? Response.json({results:[tx("a",180),tx("b",-67.5)],next:null}):Response.json({results:[tx("a",180)],next:"?accountId=checking&after=nextPage"});
      }
      case "/bills":return Response.json({results:[{id:"f",dueDate:"2026-12-13",totalAmount:67.5,totalAmountCurrencyCode:"BRL"}]});
      case "/loans":return Response.json({results:[{id:"l",currencyCode:"BRL",productName:"Contrato",payments:{contractOutstandingBalance:2000},dueDate:"2028-12-01"}]});
      default:throw Error("rota inesperada");
    }
  };
  const data=await readBank(config,"itau","2026-12",mock,"2026-12-01");
  assert.equal(data.state,"ok");assert.deepEqual(data.warnings,[]);assert.equal(data.balance,40231);
  assert.equal(data.tx.length,3);assert.deepEqual(cashTotals(data.tx),{incoming:18000,outgoing:6750});
  assert.equal(data.bills[0].cents,6750);assert.equal(data.loans[0].balance,200000);assert.equal(data.loans[0].installments,null);
  assert.ok(urls.some(u=>u.searchParams.get("after")==="nextPage"));
});
test("consentimento expirado não zera o saldo nem consulta os produtos",async()=>{
  const mock=async input=>new URL(input).pathname==="/auth"?Response.json({apiKey:"x"}):Response.json({status:"UPDATED",consentExpiresAt:"2000-01-01T00:00:00Z"});
  const data=await readBank({PLUGGY_CLIENT_ID:"a",PLUGGY_CLIENT_SECRET:"b",PLUGGY_NUBANK_ITEM_ID:"c"},"nubank","2026-12",mock);
  assert.equal(data.balance,null);assert.equal(data.state,"error");assert.match(data.warnings[0],/autorização/);
});
test("CPF mascarado não identifica transferência própria",()=>{
  const person={documentNumber:{type:"CPF",value:"***.123.456-**"}};
  const data=normalizeTx({id:"a",description:"Pix",amount:-9,currencyCode:"BRL",date:"2026-12-01",type:"DEBIT",status:"POSTED",paymentData:{payer:person,receiver:person}},"itau",{id:"bank",type:"BANK"});
  assert.equal(data.internal,false);
});

test("agenda sugere somente débitos bancários agendados e preserva IDs por instituição",()=>{
  const {bankSuggestions,emptyBank}=require("../lib/finance.ts");
  const bank=emptyBank("infinitepay","ok");
  bank.bills=[{id:"infinitepay:bill:01",bank:"infinitepay",title:"Fatura",date:"2026-12-15",cents:21000}];
  const pending=t("tx","infinitepay",-4000,{scheduled:true,pending:true});
  const suggestions=bankSuggestions([bank],[pending,pending,{...pending,id:"c",rail:"card"},
    {...pending,id:"x",internal:true},{...pending,id:"y",cents:3000},{...pending,id:"z",date:"2026-11-30"}],"2026-12-01");
  assert.deepEqual(suggestions.map(x=>[x.id,x.cents]),[["infinitepay:scheduled:tx",4000],["infinitepay:bill:01",21000]]);
  assert.ok(suggestions.every(validateDue));
});

test("parcela informada pelo banco mantém cartão e fatura mesmo pendente",()=>{
  const card={type:"CREDIT",id:"abc",currencyCode:"BRL"};
  const tx={id:"p",type:"DEBIT",amount:51,date:"2026-12-30",status:"PENDING"};
  const meta={installmentNumber:2,totalInstallments:5,billId:"invoice"};
  const row=normalizeTx({...tx,creditCardMetadata:meta},"itau",card);
  assert.deepEqual(row.installment,{number:2,total:5});
  assert.equal(row.cardId,"abc");
  assert.equal(row.billId,"itau:bill:invoice");
  assert.equal(row.scheduled,false);
  assert.equal(normalizeTx(tx,"itau",card).installment,undefined);
  assert.equal(normalizeTx({...tx,creditCardMetadata:{...meta,installmentNumber:6}},"itau",card).installment,undefined);
});

function provider(handler) {
  return async (url,options)=>{
    const u=new URL(url);
    if(u.pathname==="/auth") return Response.json({apiKey:"fixture"});
    assert.equal(options.headers["X-API-KEY"],"fixture");
    const payload=await handler(u);
    if(payload===undefined) throw new Error("Endpoint inesperado: "+u.pathname);
    return payload instanceof Response ? payload : Response.json(payload);
  };
}
const itauConfig={PLUGGY_CLIENT_ID:"app",PLUGGY_CLIENT_SECRET:"fixture",PLUGGY_ITAU_ITEM_ID:"itau-item"};
const simpleCard={id:"cartao",name:"Visa Platinum",type:"CREDIT",subtype:"CREDIT_CARD",currencyCode:"BRL",
  balance:1200,number:"xxxx2222",creditData:{balanceDueDate:"2026-11-19",creditLimit:4000,availableCreditLimit:2800}};
const bankAccount={id:"conta",name:"Conta",type:"BANK",currencyCode:"BRL",balance:130};
const creditTx=(id,date,meta={},extra={})=>({id,date,description:id,type:"DEBIT",amount:25,status:"PENDING",creditCardMetadata:meta,...extra});
const invoice=(id,dueDate,totalAmount)=>({id,dueDate,totalAmount,totalAmountCurrencyCode:"BRL"});

test("cada banco busca até o mês seguinte sem misturar ciclos, extrato e sugestões da agenda",async()=>{
  const {bankIds,bankSuggestions}=require("../lib/finance.ts");
  for(const bank of bankIds) {
    const key="PLUGGY_"+bank.toUpperCase()+"_ITEM_ID";
    const windows={};
    const client=provider(u=>{
      switch(u.pathname) {
        case "/items/item":return {status:"UPDATED"};
        case "/accounts":return {results:[simpleCard,bankAccount]};
        case "/bills":return {results:[invoice("anterior","2026-11-19",650),invoice("atual","2026-12-20",250),
          invoice("seguinte","2027-01-18",320)]};
        case "/loans":return {results:[]};
        case "/v2/transactions":{
          const account=u.searchParams.get("accountId");
          windows[account]=[u.searchParams.get("dateFrom"),u.searchParams.get("dateTo")];
          if(account==="conta")return {results:[]};
          return {results:[
            creditTx("antes","2026-11-23",{billForecastDate:"2026-12"}),
            creditTx("vinculada","2026-12-03",{billId:"atual",billForecastDate:"2027-01"},{status:"POSTED"}),
            creditTx("vinculada","2026-12-03",{billForecastDate:"2027-01"}),
            creditTx("posterior","2027-01-03",{billForecastDate:"2026-12"}),
            creditTx("proxima","2026-12-29",{billForecastDate:"2027-01",installmentNumber:2,totalInstallments:3}),
            creditTx("sem-ciclo","2026-11-29",{}),
            creditTx("confirmada-sem-ciclo","2026-12-11",{},{status:"POSTED"}),
            creditTx("estorno","2026-12-12",{billForecastDate:"2026-12"},{type:"CREDIT"}),
            creditTx("outra","2026-10-29",{billForecastDate:"2026-12"})
          ]};
        }
      }
    });
    const data=await readBank({...itauConfig,[key]:"item"},bank,"2026-12",client,"2026-12-01");
    assert.equal(data.state,"ok");
    assert.deepEqual(windows.cartao,["2026-11-01T00:00:00.000Z","2027-01-31T23:59:59.999Z"]);
    assert.deepEqual(windows.conta,["2026-09-01T00:00:00.000Z","2027-01-31T23:59:59.999Z"]);
    assert.equal(data.cards.length,1);
    const card=data.cards[0];
    assert.deepEqual(card.activity.filter(t=>t.billMonth==="2026-12").map(t=>t.title),["antes","vinculada","posterior"]);
    assert.deepEqual(card.activity.filter(t=>t.billMonth==="2027-01").map(t=>t.title),["proxima"]);
    assert.deepEqual(card.activity.filter(t=>!t.billMonth).map(t=>t.title),["sem-ciclo","confirmada-sem-ciclo"]);
    assert.equal(card.activity.find(t=>t.title==="vinculada").pending,false);
    assert.ok(data.tx.every(t=>t.date.startsWith("2026-12")));
    assert.deepEqual(bankSuggestions([data],data.tx,"2026-12-01").map(d=>[d.date,d.cents]),[["2026-12-20",25000]]);
    assert.deepEqual(cashTotals(data.tx),{incoming:0,outgoing:0});
  }
});
test("vencimento estimado respeita o mês, o ano bissexto e um vencimento explícito",()=>{
  const {cardDueForMonth,cardTitle}=require("../lib/finance.ts");
  const sample={bank:"nubank",name:"Gold final 2222",lastFour:"2222",due:"2028-01-31",invoices:[]};
  assert.equal(cardTitle(sample),"Nubank Gold · final 2222");
  assert.equal(cardTitle({...sample,bank:"itau",name:"Itau Visa Platinum (2222)"}),"Itaú Visa Platinum · final 2222");
  assert.deepEqual(cardDueForMonth(sample,"2028-02","2028-02"),{date:"2028-02-29",estimated:true});
  assert.deepEqual(cardDueForMonth({...sample,due:"2028-02-25"},"2028-02","2028-02"),{date:"2028-02-25",estimated:false});
  assert.equal(cardDueForMonth(sample,"2028-03","2028-02"),null);
  assert.equal(cardDueForMonth(sample,"2028-02","2028-03"),null);
});
test("o item de crédito adicional importa contratos sem alterar as contas do item principal",async()=>{
  for(const bank of require("../lib/finance.ts").bankIds) {
    const requested=[], code=bank.toUpperCase();
    const config={PLUGGY_CLIENT_ID:"app",PLUGGY_CLIENT_SECRET:"fixture",
      ["PLUGGY_"+code+"_ITEM_ID"]:"personal",["PLUGGY_"+code+"_LOANS_ITEM_ID"]:"credito"};
    const mock=provider(u=>{
      requested.push([u.pathname,u.searchParams.get("itemId")]);
      if(u.pathname==="/items/personal") return {status:"UPDATED",connector:{name:"MeuPluggy",products:["ACCOUNTS"]}};
      if(u.pathname==="/items/credito") return {status:"UPDATED",connector:{products:["LOANS"]}};
      if(u.pathname==="/accounts") return {results:[bankAccount]};
      if(u.pathname==="/v2/transactions") return {results:[]};
      if(u.pathname==="/loans") return {results:[
        {id:"contrato",productName:"Crédito pessoal",currencyCode:"BRL",payments:{contractOutstandingBalance:251.23},
          installments:{dueInstallments:2,balloonPayments:[{dueDate:"2026-12-13",amount:{value:12,currencyCode:"BRL"}}]}},
        {id:"parcial",productName:"Sem moeda",payments:{contractOutstandingBalance:10000}}
      ]};
    });
    const data=await readBank(config,bank,"2026-12",mock);
    assert.equal(data.balance,13000);
    assert.deepEqual(requested.filter(([p])=>p==="/loans"),[["/loans","credito"]]);
    assert.deepEqual(requested.filter(([p])=>p==="/accounts"),[["/accounts","personal"]]);
    assert.deepEqual(data.loans.map(l=>[l.title,l.balance,l.installments]),[["Crédito pessoal",25123,2],["Sem moeda",null,null]]);
    assert.equal(data.loans[0].installmentsDue[0].cents,1200);
    assert.equal(data.loanNotice,undefined);
  }
});
test("empréstimos distinguem falta de cobertura, consentimento, indisponibilidade e retorno vazio",async()=>{
  const base={status:"UPDATED",connector:{isOpenFinance:true,products:["LOANS"]}};
  for(const [detail,loanResult,resources,expected] of [
    [{connector:{name:"MeuPluggy",products:["ACCOUNTS"]}},{results:[]},null,/MeuPluggy/],
    [{products:["ACCOUNTS"]},{results:[]},null,/não inclui o produto/],
    [{statusDetail:{loans:{warnings:[{code:"LOAN_001"}]}}},{results:[]},null,/precisa ser autorizado/],
    [{resourcesCollectedAt:"2026-12-01"},{results:[]},[{type:"LOAN",status:"PENDING_AUTHORISATION"}],/aguardando autorização/],
    [{resourcesCollectedAt:"2026-12-01"},{results:[]},[{type:"LOAN",status:"AVAILABLE"}],/ainda não entregou/],
    [{},{results:[]},null,/ainda não retornou/],
    [{},new Response(null,{status:503}),null,/consulta de contratos falhou/],
    [{},new Response(null,{status:403}),null,/recusou o acesso/]
  ]) {
    const mock=provider(u=>{
      if(u.pathname==="/items/itau-item") return {...base,...detail};
      if(u.pathname==="/loans") return loanResult;
      if(u.pathname==="/items/itau-item/resources" && resources) return {results:resources};
      if(u.pathname==="/accounts") return {results:[bankAccount]};
      if(u.pathname==="/v2/transactions") return {results:[]};
    });
    const data=await readBank(itauConfig,"itau","2026-12",mock);
    assert.match(data.loanNotice,expected);assert.deepEqual(data.loans,[]);assert.equal(data.balance,13000);
  }
});
test("débitos de parcela explícitos podem ir para a agenda sem criar contratos",()=>{
  const {bankSuggestions,emptyBank}=require("../lib/finance.ts");
  const row=(description,operationType,type="DEBIT")=>normalizeTx({id:"d",description,operationType,
    date:"2026-12-16",amount:19,type,status:"PENDING"},"itau",bankAccount);
  const pagamento=row("Pagamento de empréstimo","OPERACAO_CREDITO");
  assert.equal(pagamento.loanPayment,true);
  assert.equal(row("Pix parcela de empréstimo","PIX").loanPayment,false);
  assert.equal(row("Tarifa","OPERACAO_CREDITO").loanPayment,false);
  assert.equal(row("Parcela empréstimo","OPERACAO_CREDITO","CREDIT").loanPayment,false);
  const bank=emptyBank("itau","ok");
  assert.equal(bankSuggestions([bank],[pagamento],"2026-12-01")[0].kind,"emprestimo");
  assert.deepEqual(bank.loans,[]);
});

test("cartão que recusa datas futuras conserva o extrato do mês e sinaliza a cobertura parcial",async()=>{
  const mock=provider(u=>{
    if(u.pathname==="/items/itau-item")return {status:"UPDATED"};
    if(u.pathname==="/accounts")return {results:[simpleCard]};
    if(u.pathname==="/loans" || u.pathname==="/bills")return {results:[]};
    if(u.pathname==="/v2/transactions"){
      if(!u.searchParams.get("dateTo").startsWith("2026-12-31"))return new Response(null,{status:422});
      return {results:[creditTx("compras","2026-12-03",{})]};
    }
  });
  const data=await readBank(itauConfig,"itau","2026-12",mock);
  assert.equal(data.tx.length,1);
  assert.equal(data.cards[0].activity.length,1);
  assert.equal(data.cards[0].transactionsUnavailable,true);
  assert.ok(data.warnings.some(w=>w.includes("mês selecionado")));
});
test("a indisponibilidade da conta principal não encobre contratos de outra conexão autorizada",async()=>{
  const mock=provider(u=>{
    if(u.pathname==="/items/principal")return {status:"LOGIN_ERROR"};
    if(u.pathname==="/items/emprestimos")return {status:"UPDATED"};
    if(u.pathname==="/loans")return {results:[{id:"a",currencyCode:"BRL",productName:"Crédito pessoal"}]};
  });
  const data=await readBank({...itauConfig,PLUGGY_NUBANK_ITEM_ID:"principal",PLUGGY_NUBANK_LOANS_ITEM_ID:"emprestimos"},"nubank","2026-12",mock);
  assert.equal(data.state,"error");
  assert.equal(data.loans[0].title,"Crédito pessoal");
  assert.equal(data.balance,null);
});
test("a Agenda destaca a fatura do mês e identifica previsão, compras sem ciclo e próximo mês",()=>{
  const React=require("react");
  const {renderToStaticMarkup}=require("react-dom/server");
  const {CreditCards}=require("../app/credit-cards.tsx");
  const {emptyBank}=require("../lib/finance.ts");
  const bank=emptyBank("itau","ok");
  const card={id:"card",bank:"itau",name:"Visa Platinum",lastFour:"6789",balance:80000,limit:200000,available:120000,
    due:"2026-11-23",invoices:[],activity:[
      t("pendente","itau",-3300,{rail:"card",cardId:"card",billMonth:"2027-01",pending:true}),
      t("sem-ciclo","itau",-6000,{rail:"card",cardId:"card",pending:true})
    ]};
  bank.cards=[card];
  const render=()=>renderToStaticMarkup(React.createElement(CreditCards,{data:[bank],month:"2026-12",currentMonth:"2026-12",expanded:true}));
  let html=render();
  assert.match(html,/Itaú Visa Platinum · final 6789/);
  assert.match(html,/\/banks\/itau.png/);
  assert.match(html,/Vencimento estimado em 23 dez/);
  assert.doesNotMatch(html,/23 nov/);
  assert.match(html,/Compras com fatura a confirmar/);
  assert.match(html,/janeiro de 2027 · 1 pendente/);
  assert.match(html,/Total da fatura ainda não informado/);
  card.invoices.push({id:"oficial",cardId:"card",bank:"itau",date:"2026-12-21",title:"Dezembro",cents:21000});
  html=render();
  assert.match(html,/Saldo a pagar a confirmar/);
  assert.match(html,/Total emitido R\$\s*210,00 · Vencimento em 21 dez/);
  assert.doesNotMatch(html,/Vencimento estimado em 23 dez/);
});

const {buildAgenda,reserveTotals,payPeriod}=require("../lib/agenda.ts");
const {cashPlan}=require("../lib/bank-planning.ts");
const {emptyBank}=require("../lib/finance.ts");
const today="2026-12-20", december="2026-12";
const bill=(id,date,cents,extra={})=>({id:"itau:bill:"+id,cardId:"card",bank:"itau",title:"Fatura Itaú",date,cents,...extra});
function cardFixture() {
  return {id:"card",bank:"itau",name:"Visa",lastFour:"1100",balance:391676,due:"2026-12-24",closing:"2026-12-15",cycleAmounts:{[december]:65445},invoices:[]};
}
test("ao receber dia 20 a reserva traz a fatura de 24 e os débitos até a véspera do próximo salário",()=>{
  const bank=emptyBank("itau","ok");
  const invoice=bill("dez","2026-12-24",65445,{closing:"2026-12-15"});
  bank.bills=[invoice];bank.cards=[{...cardFixture(),invoices:[invoice]}];
  const debit=t("agua","itau",-12000,{date:"2027-01-03",pending:true,scheduled:true});
  const payday={date:"2027-01-05",estimated:false};
  const nextPay=payPeriod(december,today,[{date:today,estimated:false},payday]);
  assert.deepEqual(nextPay,{start:today,end:"2027-01-04",next:payday});
  const expense=t("cash","itau",-400,{pending:true,scheduled:true,date:payday.date});
  const rows=buildAgenda([bank],[debit,debit,expense],[],december,today);
  const untilPay=rows.filter(r=>r.date>=nextPay.start && r.date<=nextPay.end);
  assert.deepEqual(untilPay.map(r=>[r.bank,r.date,r.cents]),[["itau","2026-12-24",65445],["itau","2027-01-03",12000]]);
  assert.equal(untilPay[0].closing,"2026-12-15");
  assert.deepEqual(reserveTotals(untilPay),{informed:77445,forecast:0,unknown:0});
  assert.equal(payPeriod(december,today,[]).end,"2026-12-31");
  const React=require("react");
  const {PayPlan}=require("../app/pay-plan.tsx");
  const html=require("react-dom/server").renderToStaticMarkup(React.createElement(PayPlan,{month:december,today,rows,paydays:[payday],ready:true,canShowTotal:true}));
  assert.match(html,/774,45/);assert.match(html,/Fechamento em 15 dez/);assert.match(html,/24 dez/);assert.match(html,/03 jan/);
});
test("previsão é substituída pelo documento, sem usar limite ou atribuir uma data inventada",()=>{
  const bank=emptyBank("itau","ok"), card=cardFixture();
  bank.cards=[card];
  const rows=()=>buildAgenda([bank],[],[],december,today).filter(r=>r.month===december);
  assert.deepEqual(reserveTotals(rows()),{informed:0,forecast:65445,unknown:0});
  card.due=null;
  assert.equal(rows()[0].date,null);assert.equal(rows()[0].cents,65445);
  assert.deepEqual(reserveTotals(rows()),{informed:0,forecast:0,unknown:1});
  card.cycleAmounts={};assert.equal(rows()[0].cents,null);
  const actual=bill("emitida","2026-12-24",69500);
  card.invoices=[actual];bank.bills=[actual];
  assert.equal(rows().length,1);assert.equal(rows()[0].estimated,undefined);assert.equal(reserveTotals(rows()).informed,69500);
  actual.remaining=0;assert.equal(rows()[0].paid,true);assert.equal(reserveTotals(rows()).informed,0);
});
test("cadastro antigo, importação com baixa e débito bancário da mesma fatura reconciliam uma vez",()=>{
  const bank=emptyBank("itau","ok"), invoice=bill("emitida","2026-12-24",69500);
  bank.bills=[invoice];
  const manual={id:"antigo",kind:"cartao",date:invoice.date,bank:"itau",title:"Minha fatura",cents:69500,paid:false};
  const scheduled=t("agendado","itau",-69500,{cardPayment:true,pending:true,scheduled:true,date:invoice.date});
  const result=buildAgenda([bank],[scheduled],[manual],december,today);
  assert.equal(result.length,1);assert.equal(result[0].saved.id,"antigo");assert.match(result[0].note,/já agendado/);
  assert.equal(reserveTotals(result).informed,69500);
  const linked={...manual,id:invoice.id,paid:true};
  assert.deepEqual(reserveTotals(buildAgenda([bank],[],[linked],december,today)),{informed:0,forecast:0,unknown:0});
  const posted=t("pg","itau",-5500,{date:today});
  const saved={...manual,id:"itau:scheduled:pg",kind:"conta",cents:5500,date:today};
  assert.equal(buildAgenda([], [posted],[saved],december,today)[0].bankPaid,true);
  const two=buildAgenda([bank],[],[manual,{...manual,id:"segundo"}],december,today);
  assert.equal(two.length,3);
});
test("baixa da fatura usa pagamentos do ciclo imediatamente seguinte do mesmo cartão",async()=>{
  const payment=(id,amount)=>({id,amount,paymentDate:"2026-12-12",currencyCode:"BRL"});
  const fee=(id,type,amount,additionalInfo)=>({id,type,amount,additionalInfo,currencyCode:"BRL"});
  const base=invoice("a","2026-12-12",100);
  Object.assign(base,{billClosingDate:"2026-12-04",payments:[payment("ciclo-anterior",100)],financeCharges:[]});
  const following=invoice("b","2027-01-12",200);
  const bills=[base,following];
  const mock=provider(u=>{
    if(u.pathname==="/items/itau-item")return {status:"UPDATED"};
    if(u.pathname==="/accounts")return {results:[simpleCard]};
    if(u.pathname==="/bills")return {results:bills};
    return {results:[]};
  });
  const read=async()=>(await readBank(itauConfig,"itau",december,mock,today)).bills[0];
  assert.equal((await read()).remaining,null);
  following.financeCharges=[fee("iof","IOF",5),fee("info","OTHER",30,"Saldo em atraso")];
  following.payments=[payment("p",75),payment("p",75)];
  assert.equal((await read()).remaining,3000);
  following.payments.push(payment("p2",30));const settled=await read();
  assert.equal(settled.closing,"2026-12-04");assert.equal(settled.remaining,0);
  following.dueDate="2027-02-12";assert.equal((await read()).remaining,null);
  following.dueDate="2027-01-12";following.financeCharges.push(fee("outro","OTHER",2,"Origem desconhecida"));
  assert.equal((await read()).remaining,null);
  const bank=emptyBank("itau","ok");bank.bills=[await read()];
  const row=buildAgenda([bank],[],[],december,today)[0];assert.ok(row.verify);assert.equal(row.paid,false);
});
test("subtotal do cartão usa a competência, estornos e fechamento e exclui pagamento de fatura",async()=>{
  const mock=provider(u=>{
    if(u.pathname==="/items/itau-item")return {status:"UPDATED"};
    if(u.pathname==="/accounts")return {results:[{...simpleCard,creditData:{balanceDueDate:"2026-12-24",balanceCloseDate:"2026-12-15"}}]};
    if(u.pathname==="/bills")return {results:[{...invoice("nov","2026-11-24",100),billClosingDate:"2026-11-15"}]};
    if(u.pathname==="/v2/transactions")return {results:[
      creditTx("compra","2026-12-02",{billForecastDate:december},{amount:120}),
      creditTx("compra","2026-12-02",{billForecastDate:december},{amount:120}),
      creditTx("limitada","2026-12-09",{},{amount:10}),
      creditTx("fora","2026-12-18",{},{amount:70}),
      creditTx("estorno","2026-12-08",{billForecastDate:december},{amount:-25,type:"CREDIT",operationType:"ESTORNO"}),
      creditTx("pagamento","2026-12-02",{billForecastDate:december},{amount:-40,type:"CREDIT",operationType:"PAGAMENTO_FATURA"})
    ]};
    return {results:[]};
  });
  const bank=await readBank(itauConfig,"itau",december,mock,today);
  assert.equal(bank.cards[0].cycleAmounts[december],10500);
  const r=buildAgenda([bank],bank.tx,[],december,today).find(r=>r.month===december);
  assert.equal(r.estimated,true);assert.equal(r.date,"2026-12-24");assert.equal(r.cents,10500);
});
test("previsões exigem três meses consistentes e cedem ao lançamento bancário do mês",()=>{
  const sample=(m,day,title,value,extra)=>t(m+title,"itau",value,{date:m+"-"+day,title,...extra});
  const rows=["2026-09","2026-10","2026-11"].flatMap(m=>[
    sample(m,"20","Adiantamento salarial",90000,{payroll:true}),sample(m,"15","Conta de internet",-9900,{recurringBill:true}),
    sample(m,"10","Pix aleatório",-8400,{})]);
  let plan=cashPlan(rows,december,"2026-12-01");
  assert.deepEqual(plan.paydays,[{date:"2026-12-20",estimated:true},{date:"2027-01-20",estimated:true}]);
  assert.deepEqual(plan.regularExpenses.map(r=>[r.date,r.cents]),[["2026-12-15",9900],["2027-01-15",9900]]);
  rows.push(sample(december,"14","Conta de internet",-10200,{recurringBill:true,pending:true,scheduled:true}));
  rows.push(sample(december,"18","Adiantamento salarial",88500,{payroll:true,pending:true,scheduled:true}));
  plan=cashPlan(rows,december,"2026-12-01");
  assert.equal(plan.regularExpenses.some(r=>r.date.startsWith(december)),false);
  assert.deepEqual(plan.paydays.filter(p=>p.date.startsWith(december)),[{date:"2026-12-18",estimated:false}]);
  assert.deepEqual(cashPlan(rows.slice(3),december,"2026-12-01").regularExpenses,[]);
});
test("cronograma mensal do contrato estima parcela PRICE com histórico estável e preserva valor desconhecido",async()=>{
  const releases=["09","10","11"].map(m=>({installmentId:m,paidDate:"2026-"+m+"-28",paidAmount:150.5,currencyCode:"BRL",isOverParcelPayment:false}));
  const loan={id:"contrato",productName:"Crédito pessoal",currencyCode:"BRL",installmentPeriodicity:"MONTHLY",amortizationScheduled:"PRICE",
    firstInstallmentDueDate:"2026-02-28",dueDate:"2027-03-28",payments:{contractOutstandingBalance:450,releases},installments:{dueInstallments:3}};
  const mock=provider(u=>{
    if(u.pathname==="/items/itau-item")return {status:"UPDATED"};
    return {results:u.pathname==="/loans"?[loan]:[]};
  });
  const read=async()=>{
    const bank=await readBank(itauConfig,"itau",december,mock,today);
    return buildAgenda([bank],bank.tx,[],december,today);
  };
  let entries=await read();assert.deepEqual(entries.map(r=>[r.date,r.cents]),[["2026-12-28",15050],["2027-01-28",15050]]);
  loan.amortizationScheduled="SAC";entries=await read();assert.equal(entries[0].cents,null);
  loan.payments.contractOutstandingBalance=0;assert.deepEqual(await read(),[]);
});

test("a baixa opcional de uma fatura automática é idempotente e respeita o dono da agenda",async()=>{
  const {DatabaseSync}=require("node:sqlite");
  const {drizzle}=require("drizzle-orm/sqlite-proxy");
  const {resolve}=require("node:path");
  const sqlite=new DatabaseSync(":memory:");
  try {
    sqlite.exec(fs.readFileSync(resolve(__dirname,"../drizzle/0000_sturdy_omega_flight.sql"),"utf8"));
    const query=async(sql,params,method)=>{
      const stmt=sqlite.prepare(sql);
      if(method==="run"){stmt.run(...params);return {rows:[]};}
      return {rows:stmt.all(...params).map(row=>Object.values(row))};
    };
    const db=drizzle(query,async queries=>{
      sqlite.exec("BEGIN");
      try {
        const result=[];
        for(const q of queries) result.push(await query(q.sql,q.params,q.method));
        sqlite.exec("COMMIT");return result;
      } catch(e){sqlite.exec("ROLLBACK");throw e;}
    });
    let owner="fixture-a";
    const filename=resolve(__dirname,"../app/api/carteira/route.ts");
    const api=new Module(filename,module);
    api.filename=filename;api.paths=Module._nodeModulePaths(__dirname);
    const originalRequire=api.require.bind(api);
    api.require=id=>{
      if(id==="../../../db")return {getDb:()=>db};
      if(id==="../../chatgpt-auth")return {getChatGPTUser:async()=>({userId:owner})};
      return originalRequire(id);
    };
    Module._extensions[".ts"](api,filename);
    const send=body=>api.exports.POST(new Request("https://app.invalid/api/carteira",{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
    const record={id:"itau:bill:test",title:"Fatura",bank:"itau",kind:"cartao",date:"2026-12-24",cents:4000,paid:false};
    assert.equal((await send({action:"confirm",record})).status,200);
    assert.equal((await send({action:"confirm",record})).status,200);
    const wallet=await (await api.exports.GET()).json();
    assert.equal(wallet.due.length,1);assert.equal(wallet.due[0].paid,true);
    const key="a".repeat(64);
    const records=Array.from({length:12},(_,i)=>({...record,kind:"emprestimo",id:"pdf:itau:"+key+":"+(i+1),
      date:"2027-"+String(i+1).padStart(2,"0")+"-12",paid:i===0}));
    assert.equal((await send({action:"contract",records})).status,200);
    assert.equal((await send({action:"contract",records:records.slice(0,10)})).status,409);
    assert.equal((await send({action:"contract",records:records.map(r=>({...r,paid:false}))})).status,200);
    let imported=(await (await api.exports.GET()).json()).due.filter(r=>r.id.startsWith("pdf:"));
    assert.equal(imported.length,12);assert.equal(imported.filter(r=>r.paid).length,1);
    owner="fixture-b";
    assert.equal((await send({action:"settle-contract",bank:"itau",key})).status,200);
    owner="fixture-a";
    assert.equal((await send({action:"settle-contract",bank:"itau",key})).status,200);
    imported=(await (await api.exports.GET()).json()).due.filter(r=>r.id.startsWith("pdf:"));
    assert.ok(imported.every(r=>r.paid));
    owner="fixture-b";assert.deepEqual((await (await api.exports.GET()).json()).due,[]);
    owner="fixture-a";assert.equal((await send({action:"paid",id:record.id,paid:false})).status,200);
    assert.equal((await (await api.exports.GET()).json()).due.find(d=>d.id===record.id).paid,false);
  } finally {sqlite.close();}
});

test("o painel abre na visão de reserva com agenda automática sem cadastro prévio",()=>{
  const React=require("react");
  const Dashboard=require("../app/dashboard.tsx").default;
  const html=require("react-dom/server").renderToStaticMarkup(React.createElement(Dashboard,{today:"2026-12-20"}));
  assert.match(html,/Quanto reservar/);assert.match(html,/Fechamento em 15 dez/);assert.match(html,/24 dez/);
  assert.doesNotMatch(html,/Conferir e adicionar/);
});

test("só uma conexão direta identificada usa saldo da fatura aberta como valor provisório",async()=>{
  const read=async connector=>{
    const mock=provider(u=>{
      if(u.pathname==="/items/itau-item")return {status:"UPDATED",connector};
      if(u.pathname==="/accounts")return {results:[{...simpleCard,creditData:{balanceDueDate:"2026-12-24",balanceCloseDate:"2026-12-15"}}]};
      return {results:[]};
    });
    const bank=await readBank(itauConfig,"itau",december,mock,today);
    return buildAgenda([bank],[],[],december,today).find(r=>r.month===december);
  };
  assert.equal((await read({isOpenFinance:true,name:"Itaú"})).cents,null);
  assert.equal((await read({isOpenFinance:false,name:"Meu Pluggy"})).cents,null);
  const direct=await read({isOpenFinance:false,name:"Itaú Cartões"});
  assert.equal(direct.cents,120000);assert.equal(direct.estimated,true);
});

test("parcelamento 2 de 5 projeta apenas uma parcela para o próximo ciclo e cede à parcela ou fatura oficial",()=>{
  const bank=emptyBank("itau","ok");
  const card={...cardFixture(),cycleAmounts:{},invoices:[bill("dez","2026-12-24",30000)]};
  const current=t("p2","itau",-10000,{cardId:"card",title:"Loja 02/05",rail:"card",billMonth:december,installment:{number:2,total:5}});
  card.activity=[current];bank.cards=[card];
  const next=()=>buildAgenda([bank],[],[],december,today).filter(r=>r.month==="2027-01");
  assert.equal(next()[0].date,"2027-01-24");
  assert.deepEqual(reserveTotals(next()),{informed:0,forecast:10000,unknown:0});
  card.activity.push({...current,id:"p3",title:"Loja 03/05",billMonth:"2027-01",installment:{number:3,total:5}});
  card.cycleAmounts["2027-01"]=9999;
  assert.equal(next()[0].cents,9999);
  card.invoices.push(bill("jan","2027-01-26",31200));
  assert.deepEqual(reserveTotals(next()),{informed:31200,forecast:0,unknown:0});
});

test("o extrato pessoal antecipa parcelas numeradas e o lançamento do mês substitui a previsão",async()=>{
  const start="2026-12-01";
  function payment(id, date, number, extra={}) {
    return {id,date,type:"DEBIT",amount:135.80,status:"POSTED",description:"Débito automático",
      descriptionRaw:"Crédito pessoal contrato A - Prestacao "+number+"/12",...extra};
  }
  const rows=[payment("outubro","2026-10-12","09"),payment("novembro","2026-11-12","10")];
  const mock=provider(u=>{
    if(u.pathname==="/items/itau-item") return {status:"UPDATED",connector:{name:"MeuPluggy",products:["ACCOUNTS","TRANSACTIONS"]}};
    if(u.pathname==="/accounts") return {results:[bankAccount]};
    if(u.pathname==="/v2/transactions") return {results:rows};
    if(u.pathname==="/loans") return {results:[]};
  });
  const read=()=>readBank(itauConfig,"itau",december,mock,start);
  const agenda=(b,overrides={})=>buildAgenda([b],[...b.tx,...b.upcoming],[],december,start,overrides);
  let b=await read();
  assert.deepEqual(b.tx,[]);
  assert.deepEqual(b.loans,[]);
  assert.deepEqual(b.previousLoanPayments.map(r=>r.date),["2026-11-12","2026-10-12"]);
  assert.deepEqual(Object.keys(b.previousLoanPayments[0]).sort(),["cents","date","id","title"]);
  assert.deepEqual(agenda(b).map(r=>[r.date,r.cents,r.source]),[
    ["2026-12-12",13580,"forecast"],["2027-01-12",13580,"forecast"]]);
  assert.match(agenda(b)[0].title,/Parcela 11 de 12/);
  assert.match(agenda(b)[1].title,/Parcela 12 de 12/);
  assert.match(agenda(b)[0].note,/duas parcelas/);
  assert.deepEqual(agenda(b,{[b.previousLoanPayments[0].id]:true}),[]);

  rows.push(payment("dezembro","2026-12-14","11",{status:"PENDING"}));
  b=await read();
  assert.deepEqual(agenda(b).map(r=>[r.date,r.source]),[["2026-12-14","scheduled"],["2027-01-12","forecast"]]);
  assert.deepEqual(reserveTotals(agenda(b).filter(r=>r.month===december)),{informed:13580,forecast:0,unknown:0});
  rows[2].status="POSTED";
  b=await readBank(itauConfig,"itau",december,mock,"2026-12-15");
  assert.deepEqual(agenda(b).map(r=>r.month),["2027-01"]);
});

test("previsão de empréstimo respeita o fim, a sequência, o valor, a identidade e o dia das parcelas",()=>{
  const row=(m,n,extra={})=>t(m+n,"itau",-17850,{date:"2026-"+m+"-15",
    title:"Financiamento A · Parcela "+n+" de 12",loanPayment:true,...extra});
  const project=rows=>cashPlan(rows,december,"2026-12-01").regularExpenses.map(r=>r.date);
  assert.deepEqual(project([row("10",10),row("11",11)]),["2026-12-15"]);
  assert.deepEqual(project([row("10",11),row("11",12)]),[]);
  for(const rows of [[row("11",7)],[row("10",5),row("11",7)],
    [row("10",6),row("11",7,{cents:-17851})],[row("10",6),row("11",7,{date:"2026-11-25"})],
    [row("10",6),row("11",7,{title:"Financiamento B · Parcela 7 de 12"})],
    [row("10",6),row("11",7),row("11",8)],[row("10",6),row("11",7,{internal:true})],
    ["09","10","11"].map(m=>row(m,1,{title:"Débito automático"}))]) assert.deepEqual(project(rows),[]);
  const unnumbered=["09","10","11"].map(m=>row(m,1,{title:"Pagamento de empréstimo A"}));
  assert.deepEqual(project(unnumbered.slice(1)),[]);
  assert.deepEqual(project(unnumbered),["2026-12-15","2027-01-15"]);
  const recent=[row("11",1),row("12",2)];
  assert.deepEqual(project(recent),[]);
  const afterDebit=cashPlan(recent,december,"2026-12-20").regularExpenses;
  assert.deepEqual(afterDebit.map(r=>[r.date,r.title]),[["2027-01-15","Financiamento A · Parcela 3 de 12"]]);
});

test("categorias específicas identificam débitos de empréstimo e excluem juros, liberações, Pix e cartão",()=>{
  const input={id:"x",date:"2026-12-10",description:"Parcela",amount:10,type:"DEBIT",status:"POSTED"};
  const loan=(more,account=bankAccount)=>normalizeTx({...input,...more},"itau",account).loanPayment;
  assert.equal(loan({category:"Financiamento de veículos",operationType:"BOLETO"}),true);
  assert.equal(loan({category:"Real Estate Financing"}),true);
  assert.equal(loan({description:"PAGTO EMPRÉSTIMO",operationType:"OUTROS"}),true);
  for(const more of [{category:"Loans and Financing"},{category:"Interest charged",description:"PAGTO EMPRÉSTIMO"},
    {category:"Loans",descriptionRaw:"Estorno débito empréstimo"},{category:"Loans",description:"Liberação do empréstimo"},
    {category:"Loans",type:"CREDIT"},{category:"Loans",operationType:"PIX"},{description:"Parcela de compras"}]) assert.equal(loan(more),false);
  assert.equal(loan({category:"Loans"},simpleCard),false);
});

test("parcela oficial substitui apenas a previsão compatível no mesmo dia",()=>{
  const bank=emptyBank("itau","ok"), date="2026-12-15";
  bank.loans=[{id:"itau:loan:A",bank:"itau",title:"Contrato A",balance:50000,installments:3,end:null,
    installmentsDue:[{id:"itau:installment:A",bank:"itau",title:"Contrato A",cents:10000,date}]}];
  bank.regularExpenses=[10000,23000].map(cents=>({id:"historico-"+cents,kind:"emprestimo",bank:"itau",
    title:"Pagamento "+cents,date,cents,evidenceIds:["out","nov"]}));
  const entries=buildAgenda([bank],[],[],december,"2026-12-01");
  assert.deepEqual(reserveTotals(entries),{informed:10000,forecast:23000,unknown:0});
});

test("a tela reúne as cinco instituições em um aviso e mostra histórico, previsão e pendência de autorização",()=>{
  const React=require("react"), {renderToStaticMarkup}=require("react-dom/server");
  const {bankIds,personalLoanNotice}=require("../lib/finance.ts");
  const {LoanContracts}=require("../app/loan-contracts.tsx");
  const data=bankIds.map(bank=>({...emptyBank(bank,"ok"),loanNotice:personalLoanNotice}));
  const bank=data[0];
  bank.previousLoanPayments=[{id:"parcela-passada",date:"2026-11-10",title:"Financiamento anterior",cents:-12500}];
  const forecast={id:"prev",bank:bank.bank,kind:"emprestimo",title:"Crédito pessoal · Parcela 3 de 6",
    month:december,date:"2026-12-10",cents:12500,source:"forecast",note:"Previsão por duas parcelas mensais consecutivas",paid:false,estimated:true};
  const render=(entries=[],other={})=>renderToStaticMarkup(React.createElement(LoanContracts,{
    data,entries,transactions:[],overrides:{},loading:false,canEdit:true,onInstallment:()=>{},...other}));
  let html=render();
  assert.equal((html.match(/sem os contratos de empréstimo/g)||[]).length,1);
  assert.match(html,/Itaú · Nubank · PicPay · InfinitePay · Mercado Pago/);
  assert.match(html,/10\/11\/2026 · Efetivado/);
  assert.doesNotMatch(html,/Saldo devedor|Nova parcela|Nenhuma parcela identificada/);
  assert.match(render([forecast]),/Previsão por duas parcelas/);
  assert.match(render([],{overrides:{"parcela-passada":true}}),/Nenhuma parcela identificada/);
  const pending=t("id-agendado",bank.bank,-6500,{title:"Financiamento futuro",date:"2026-12-11",pending:true,scheduled:true,loanPayment:true});
  const entries=buildAgenda(data,[pending],[],december,"2026-12-01");
  html=render(entries,{transactions:[pending]});
  assert.equal((html.match(/Financiamento futuro/g)||[]).length,1);
  assert.match(html,/Débito já agendado no banco/);
  data[1].loanNotice="Há contrato aguardando autorização no aplicativo do banco.";
  assert.match(render(),/Há contrato aguardando autorização/);
  assert.doesNotMatch(render([],{loading:true}),/Nenhuma parcela|O Meu Pluggy/);
  const unavailable=render([],{data:bankIds.map(id=>emptyBank(id,"error"))});
  assert.equal((unavailable.match(/A consulta do extrato está indisponível/g)||[]).length,1);
  assert.doesNotMatch(unavailable,/Nenhuma parcela/);
});

// Synthetic bank statements. Exercise the adapter, agenda and card view together.
const cycleCard={...simpleCard,creditData:{balanceCloseDate:"2027-02-04",balanceDueDate:"2027-02-12"}};
const februaryBill={...invoice("feb","2027-02-12",1860),billClosingDate:"2027-02-04"};
function movement(id,date,description,amount,type="DEBIT",extra={}) {
  return {id,date,description,amount,type,status:"POSTED",currencyCode:"BRL",...extra};
}
async function snapshot({accounts=[bankAccount,cycleCard],bills=[],rows={},loans=[],asOf="2027-02-10",connector={name:"MeuPluggy"},month=asOf.slice(0,7)}={}) {
  const mock=provider(u=>{
    if(u.pathname==="/items/item") return {status:"UPDATED",connector,lastUpdatedAt:asOf};
    if(u.pathname==="/accounts") return {results:accounts};
    if(u.pathname==="/bills") return {results:Array.isArray(bills) ? bills : bills[u.searchParams.get("accountId")] ?? []};
    if(u.pathname==="/loans") return {results:loans};
    return {results:rows[u.searchParams.get("accountId")] ?? []};
  });
  return readBank({...itauConfig,PLUGGY_NUBANK_ITEM_ID:"item"},"nubank",month,mock,asOf);
}

test("pagamentos parciais na conta e no cartão abatem uma vez e aparecem por dia antes da próxima emissão",async()=>{
  const cash=movement("a","2027-02-06","Pagamento de fatura",1300);
  const card=movement("credito","2027-02-07","Pagamento recebido",1300,"CREDIT");
  const second=movement("b","2027-02-09","Pagamento da fatura",300);
  const bank=await snapshot({bills:[februaryBill],rows:{
    conta:[cash,cash,second,{...second,id:"futuro",date:"2027-02-11"},
      {...second,id:"pendente",status:"PENDING"},{...second,id:"outro-banco",description:"Pagamento de fatura Santander"}],
    cartao:[card,{...card,id:"cashback",description:"Cashback",operationType:"CASHBACK"}]}});
  const bill=bank.bills[0];
  assert.deepEqual([bill.cents,bill.remaining,bill.paymentSource],[186000,26000,"ledger"]);
  assert.deepEqual(bill.payments,[{date:"2027-02-06",cents:130000},{date:"2027-02-09",cents:30000}]);
  const saved={id:"cadastro",bank:"nubank",title:"Cartão",date:bill.date,kind:"cartao",cents:186000,paid:false};
  const agenda=buildAgenda([bank],bank.tx,[saved],"2027-02","2027-02-10");
  const invoiceRow=agenda.find(r=>r.id===bill.id);
  assert.equal(invoiceRow.cents,26000);assert.equal(invoiceRow.saved.id,saved.id);
  assert.deepEqual(reserveTotals(agenda),{informed:0,forecast:26000,unknown:0});
  const html=require("react-dom/server").renderToStaticMarkup(require("react").createElement(
    require("../app/credit-cards.tsx").CreditCards,{data:[bank],month:"2027-02",currentMonth:"2027-02",expanded:true}));
  assert.match(html,/Saldo estimado a pagar R\$\s*260,00/);
  assert.match(html,/Total emitido R\$\s*1\.860,00/);assert.match(html,/Pagamentos por dia/);
  assert.match(html,/Saldo estimado após o dia · R\$\s*560,00/);
});

test("comprovantes do emissor prevalecem sobre espelhos, preservam encargos e aceitam um novo pagamento parcial",async()=>{
  const receipt=(id,amount)=>({id,paymentDate:"2027-02-06",amount,currencyCode:"BRL"});
  const following={...invoice("mar","2027-03-12",420),payments:[receipt("p1",120),receipt("p2",80),receipt("p1",120)],
    financeCharges:[{id:"f",type:"IOF",amount:5,currencyCode:"BRL"}]};
  const credit=(id,amount,date)=>movement(id,date,"Pagamento recebido",amount,"CREDIT",{
    operationType:"PAGAMENTO_FATURA",creditCardMetadata:{billId:"mar"}});
  const rows={cartao:[credit("um",120,"2027-02-06"),credit("dois",80,"2027-02-06")],
    conta:[movement("espelho","2027-02-07","Pagamento de fatura",120)]};
  const read=async()=>(await snapshot({bills:[februaryBill,following],rows})).bills[0];
  let b=await read();
  assert.equal(b.paymentSource,"statement");assert.equal(b.remaining,166500);
  assert.deepEqual(b.payments,[{date:"2027-02-06",cents:20000}]);
  rows.cartao.push(credit("novo",500,"2027-02-09"));
  b=await read();assert.equal(b.remaining,116500);assert.equal(b.paymentSource,"ledger");assert.equal(b.fees,500);
});

test("um débito de fatura sem cartão identificável entre dois cartões fica para conferência",async()=>{
  const extra={...cycleCard,id:"segundo",number:"xxxx3333"};
  const p=movement("p","2027-02-08","Pagamento de fatura",100);
  const read=()=>snapshot({accounts:[bankAccount,cycleCard,extra],bills:{cartao:[februaryBill],
    segundo:[{...februaryBill,id:"outro-cartao"}]},rows:{conta:[p]}});
  let b=await read();
  assert.deepEqual(b.unassignedCardPayments,[{date:p.date,cents:10000}]);
  assert.ok(b.bills.every(f=>f.paymentUncertain && f.remaining===null));
  assert.equal(reserveTotals(buildAgenda([b],b.tx,[],"2027-02","2027-02-10")).unknown,2);
  p.description="Pagamento de fatura cartão final 3333";b=await read();
  assert.equal(b.bills.find(f=>f.cardId==="segundo").remaining,176000);
  assert.equal(b.bills.find(f=>f.cardId==="cartao").remaining,null);
});

test("pagamentos do emissor sem a lista de encargos dão saldo estimado e não uma baixa confirmada",async()=>{
  const following={...invoice("mar","2027-03-12",420),
    payments:[{id:"p",paymentDate:"2027-02-06",amount:1860,currencyCode:"BRL"}]};
  const bank=await snapshot({bills:[februaryBill,following]});
  const b=bank.bills[0];assert.equal(b.remaining,0);assert.equal(b.paymentSource,"partial");
  const row=buildAgenda([bank],bank.tx,[],"2027-02","2027-02-10").find(r=>r.id===b.id);
  assert.equal(row.estimated,true);assert.equal(row.bankPaid,false);
});

test("dois pagamentos iguais são distintos e estornar um deles recompõe o saldo",async()=>{
  const first=movement("p","2027-02-07","Pagamento recebido",140,"CREDIT");
  const second={...first,id:"q",date:"2027-02-09",amount:100};
  const reversed=movement("r","2027-02-10","Estorno de pagamento de fatura",100,"DEBIT",{operationType:"ESTORNO"});
  const bank=await snapshot({bills:[februaryBill],rows:{cartao:[first,{...first,id:"outro"},second,reversed],
    conta:[movement("espelho","2027-02-07","Pagamento de fatura",140)]}});
  assert.equal(bank.bills[0].remaining,158000);
  assert.deepEqual(bank.bills[0].payments,[{date:first.date,cents:28000},{date:second.date,cents:10000},{date:reversed.date,cents:-10000}]);
});

test("antecipação de fatura aberta reduz compras uma vez e preserva saldo direto já líquido",async()=>{
  const purchases=movement("loja","2027-02-03","Loja",360,"DEBIT",{creditCardMetadata:{billForecastDate:"2027-02"}});
  const pay=movement("p","2027-02-06","Pagamento de fatura",100);
  const rows={cartao:[purchases],conta:[pay]};
  const amounts=b=>buildAgenda([b],b.tx,[],"2027-02","2027-02-10").filter(r=>r.month==="2027-02").map(r=>r.cents);
  const bank=await snapshot({rows});assert.deepEqual(amounts(bank),[26000]);
  const direct=await snapshot({rows,accounts:[bankAccount,{...cycleCard,balance:260}],connector:{name:"Cartões",isOpenFinance:false}});
  assert.deepEqual(amounts(direct),[26000]);
  pay.amount=360;assert.deepEqual(amounts(await snapshot({rows})),[]);
});

test("extrato pessoal preserva o histórico e o painel oculta quitações e encerra só a previsão do contrato identificado",async()=>{
  const rows=[
    ...["10","11"].flatMap((m,i)=>["44","55"].map(n=>movement(n+m,"2026-"+m+"-07","Empréstimo contrato "+n+" · Parcela "+(i+1)+" de 6",80))),
    movement("q","2026-11-30","Quitação antecipada de empréstimo contrato 44",319),
    movement("consig","2026-11-29","Liberação de crédito consignado",900,"CREDIT"),
    movement("fgts","2026-11-28","Antecipação saque-aniversário FGTS",500,"CREDIT"),
    movement("saque","2026-11-27","Saque-aniversário FGTS",150,"CREDIT"),
    movement("s","2026-11-26","Depósito FGTS",300,"CREDIT"),
    movement("parcial","2026-11-25","Quitação parcial de empréstimo contrato 76",30)
  ];
  const bank=await snapshot({asOf:"2026-12-01",rows:{conta:rows}});
  assert.deepEqual(bank.loans,[]);
  assert.deepEqual(bank.previousLoanPayments.slice(0,3).map(t=>[t.date,t.loanEvent,t.loanFunding]),[
    ["2026-11-30","settlement",undefined],["2026-11-29","release","payroll"],["2026-11-28","release","fgts"]]);
  assert.equal(bank.previousLoanPayments.length,8);
  const entries=buildAgenda([bank],bank.tx,[],"2026-12","2026-12-01").filter(r=>r.kind==="emprestimo");
  assert.ok(entries.length && entries.every(r=>r.title.includes("55")));
  const html=require("react-dom/server").renderToStaticMarkup(require("react").createElement(
    require("../app/loan-contracts.tsx").LoanContracts,{data:[bank],entries,transactions:[],overrides:{},loading:false,canEdit:true,onInstallment:()=>{}}));
  assert.doesNotMatch(html,/Quitação identificada no extrato|Quitação total/i);
  assert.match(html,/Crédito liberado · Consignado/);assert.match(html,/Crédito liberado · Antecipação do FGTS/);
});

test("contrato informa o primeiro desconto futuro e a quitação, sem duplicar desconto em folha ou FGTS na reserva",async()=>{
  const first="2027-01-08", base={id:"folha",productName:"Crédito pessoal",type:"CREDITO_PESSOAL_COM_CONSIGNACAO",currencyCode:"BRL",
    firstInstallmentDueDate:first,payments:{contractOutstandingBalance:1000},installmentPeriodicity:"MONTHLY",dueDate:"2028-01-08"};
  const fgts={...base,id:"fundo",productName:"Antecipação do FGTS",type:undefined,
    installments:{balloonPayments:[{dueDate:first,amount:{value:180,currencyCode:"BRL"}}]}};
  const retired={...base,id:"encerrado",settlementDate:"2026-11-30"};
  const bank=await snapshot({accounts:[],asOf:"2026-12-01",loans:[base,fgts,retired]});
  assert.deepEqual(bank.loans.map(l=>[l.firstDue,l.funding,l.settledOn]),[
    [first,"payroll",null],[first,"fgts",null],[first,"payroll","2026-11-30"]]);
  const entries=buildAgenda([bank],[],[],"2026-12","2026-12-01");
  assert.deepEqual(entries.map(r=>r.funding).sort(),["fgts","payroll"]);
  assert.ok(entries.every(r=>r.date===first));
  assert.deepEqual(reserveTotals(entries),{informed:0,forecast:0,unknown:0});
});

test("liquidação em outra conta ou no contrato cancela somente as previsões com o mesmo número",async()=>{
  const payments=["10","11"].flatMap((m,i)=>["81","82","83"].map(ref=>movement(ref+m,"2026-"+m+"-06",
    "Parcela "+(i+1)+"/9 · Empréstimo contrato "+ref,55)));
  const bank=await snapshot({accounts:[bankAccount,{...bankAccount,id:"poupanca"}],asOf:"2026-12-01",
    loans:[{id:"closed",contractNumber:"82",currencyCode:"BRL",settlementDate:"2026-11-28"}],
    rows:{conta:payments,poupanca:[movement("fechamento","2026-11-30","Quitação de empréstimo contrato 81",290)]}});
  assert.ok(bank.regularExpenses.length>0 && bank.regularExpenses.every(r=>r.title.includes("83")));
});

test("PDF calcula mensalidades no fim do mês e exige valores e datas identificados",()=>{
  const {parseContract,contractRecords,validContractRecords}=require("../lib/contract-pdf.ts");
  const text="Contrato 123-9\nCrédito consignado\nQuantidade de parcelas: 3\nPeriodicidade: mensal\nPrimeiro vencimento: 31/01/2027\nValor da parcela: R$ 123,45";
  const pdf=parseContract(text);
  assert.deepEqual(pdf.installments.map(p=>p.date),["2027-01-31","2027-02-28","2027-03-31"]);
  const dues=contractRecords(pdf,"itau","a".repeat(64));
  assert.equal(validContractRecords(dues),true);assert.equal(validContractRecords([...dues,dues[0]]),false);
  assert.deepEqual(reserveTotals(buildAgenda([],[],dues,"2027-01","2027-01-02")),{informed:0,forecast:0,unknown:0});
  assert.deepEqual(parseContract("Contrato 15\nParcela Vencimento Valor\n1 10/02/2027 R$ 150,00 Paga\n2 10/03/2027 R$ 142,50").installments.map(p=>[p.cents,p.paid]),[[15000,true],[14250,false]]);
  assert.throws(()=>parseContract(text.replace("mensal","anual")));
  assert.throws(()=>parseContract("1 10/01/2027 100,00\n2 10/02/2027 10,00 80,00"));
  assert.equal(parseContract("Status do contrato: quitado").settled,true);
  assert.deepEqual(buildAgenda([{...emptyBank("itau","ok"),closedLoanNumbers:["123-9"]}],[],dues,"2027-01","2027-01-02"),[]);
});

test("Nubank calcula compras com competência e fatura ainda indisponível, parcela postada e estorno",async()=>{
  const known={...invoice("anterior","2027-01-12",40),billClosingDate:"2027-01-04"};
  const rows=[
    movement("a","2027-01-20","Loja",99,"DEBIT",{creditCardMetadata:{billId:"aberta",billForecastDate:"2027-02"}}),
    movement("b","2027-01-02","Compra parcelada",52,"DEBIT",{creditCardMetadata:{billPostDate:"2027-01-23",installmentNumber:2,totalInstallments:5}}),
    movement("c","2027-01-21","Estorno de compra",9,"CREDIT",{creditCardMetadata:{billForecastDate:"2027-02"}})];
  const bank=await snapshot({bills:[known],rows:{cartao:rows}});
  assert.equal(bank.cards[0].cycleAmounts["2027-02"],14200);
  const entries=buildAgenda([bank],bank.tx,[],"2027-02","2027-02-05");
  assert.equal(entries.find(r=>r.month==="2027-02").cents,14200);
  const issued=await snapshot({bills:[known,{...februaryBill,id:"aberta"}],rows:{cartao:rows}});
  assert.equal(issued.cards[0].invoices.find(i=>i.date==="2027-02-12").cents,186000);
});

test("lê um PDF de contrato no PDF.js e usa a coluna da prestação",async()=>{
  const text=["Contrato 8934","Parcela Vencimento Amortizacao Juros Valor da parcela",
    "1 10/02/2027 80,00 20,00 100,00","2 10/03/2027 81,00 19,00 100,00"];
  const stream="BT /F1 12 Tf 30 700 Td 16 TL "+text.map(line=>"("+line+") Tj T*").join("\n")+" ET";
  const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream"];
  let file="%PDF-1.4\n";const offsets=[0];
  for(const [i,object] of objects.entries()){offsets.push(file.length);file+=(i+1)+" 0 obj\n"+object+"\nendobj\n";}
  const start=file.length;
  file+="xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF";
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task=getDocument({data:new Uint8Array(Buffer.from(file)),useSystemFonts:true,isEvalSupported:false});
  try {
    const lines=await require("../lib/pdf-lines.ts").pdfLines(await task.promise);
    const result=require("../lib/contract-pdf.ts").parseContract(lines.join("\n"));
    assert.equal(result.reference,"8934");
    assert.deepEqual(result.installments.map(p=>[p.date,p.cents]),[["2027-02-10",10000],["2027-03-10",10000]]);
  } finally {await task.destroy();}
});

test("Nubank separa fatura aberta, parcelas futuras, saldo total e lançamentos sem ciclo",async()=>{
  const accounts=[{...cycleCard,balance:900,creditData:{balanceCloseDate:"2027-02-17",balanceDueDate:"2027-02-25"}}];
  const purchase=(id,amount,metadata)=>movement(id,"2027-02-02",id,amount,"DEBIT",{creditCardMetadata:metadata,status:"PENDING"});
  const rows={cartao:[purchase("ciclo",110,{billForecastDate:"2027-02"}),
    purchase("futura",480,{billForecastDate:"2027-03",installmentNumber:2,totalInstallments:4}),
    purchase("anterior",90,{billForecastDate:"2027-01",installmentNumber:2,totalInstallments:8}),
    purchase("sem-ciclo",220,{})]};
  const b=await snapshot({accounts,rows,bills:[{...invoice("j","2027-01-25",40),billClosingDate:"2027-01-17"}]});
  const {openCycleEstimate}=require("../lib/agenda.ts");
  assert.equal(openCycleEstimate(b.cards[0],"2027-02").amount,11000);
  assert.equal(openCycleEstimate(b.cards[0],"2027-03").amount,48000);
  assert.equal(b.cards[0].activity.find(r=>r.title==="sem-ciclo").billMonth,undefined);
  assert.equal(openCycleEstimate({...b.cards[0],transactionsUnavailable:true},"2027-02").amount,null);
});
