// Run with node --test tests/finance.test.cjs. Transpile only project TypeScript
// through the TypeScript compiler already used by the application.
const fs = require("node:fs");
const Module = require("node:module");
const assert = require("node:assert/strict");
const test = require("node:test");
const ts = require("typescript");
Module._extensions[".ts"] = (mod, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename,"utf8"),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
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
  const data=await readBank(config,"itau","2026-12",mock);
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
    const data=await readBank({...itauConfig,[key]:"item"},bank,"2026-12",client);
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
  for(const bank of ["nubank","mercadopago"]) {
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
  Module._extensions[".tsx"]=(mod,filename)=>{
    const result=ts.transpileModule(fs.readFileSync(filename,"utf8"),{
      compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
    });
    mod._compile(result.outputText,filename);
  };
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
  assert.match(html,/Total informado · Vencimento em 21 dez/);
  assert.doesNotMatch(html,/Vencimento estimado em 23 dez/);
});

const {buildAgenda, reserveWindow, planningGaps}=require("../lib/agenda.ts");
const {emptyBank}=require("../lib/finance.ts");
const scheduled=(bank,id,date,cents,more={})=>t(id,bank,cents,{title:id,date,scheduled:true,pending:true,...more});
const cycle=(bank,id,date,cents,more={})=>({id:bank+":bill:"+id,bank,cardId:"card",title:"Fatura "+bank,date,cents,...more});
test("no dia do salário a reserva lista banco e vencimento até a véspera do próximo recebimento, inclusive na virada do ano",()=>{
  const nu=emptyBank("nubank","ok"), itau=emptyBank("itau","ok"), mp=emptyBank("mercadopago","ok");
  nu.bills=[cycle("nubank","dec","2026-12-24",64000,{closing:"2026-12-15"})];
  itau.planningTx=[
    t("sal","itau",220000,{title:"Salário",salary:true,date:"2026-12-20"}),
    scheduled("itau","proximo","2027-01-05",180000,{salary:true}),
    scheduled("itau","debito","2026-12-24",-64000,{title:"Pagamento de fatura Nubank",billPayment:true}),
    scheduled("itau","internet","2026-12-26",-10000),
    scheduled("itau","aluguel","2027-01-05",-86000),
    scheduled("itau","pix","2026-12-22",-30000,{internal:true})
  ];
  mp.loans=[{id:"mp:l",title:"Crédito",bank:"mercadopago",balance:120000,installments:4,end:null,
    installmentsDue:[{id:"mercadopago:installment:1",bank:"mercadopago",title:"Parcela do crédito",date:"2027-01-02",cents:30000}]}];
  const plan=buildAgenda([nu,itau,mp],[],{},"2026-12","2026-12-20");
  const reserve=reserveWindow(plan.entries,plan.income,"2026-12-20","2026-12-20");
  assert.equal(reserve.total,104000);assert.equal(reserve.end,"2027-01-04");
  assert.equal(reserve.next.date,"2027-01-05");assert.equal(reserve.rows.length,3);
  assert.deepEqual(reserve.rows.map(r=>[r.date,r.debitBank??r.bank]),[
    ["2026-12-24","itau"],["2026-12-26","itau"],["2027-01-02","mercadopago"]]);
  assert.equal(reserve.rows[0].closing.date,"2026-12-15");
});
test("sem contratos o histórico reconhece salário, adiantamento e empréstimo, evita Pix e respeita a última parcela",()=>{
  const bank=emptyBank("itau","ok"); bank.planningTx=[];
  for(const [m,n] of [["10",1],["11",2]]) {
    for(const [id,d,amount,more] of [
      ["sal","05",250000,{title:"Folha de pagamento",salary:true}],
      ["vale","20",105000,{title:"Folha de pagamento",salary:true}],
      ["loan","13",-38000,{title:"Parcela de empréstimo "+n+"/8",loanPayment:true}],
      ["final","16",-7900,{title:"Financiamento moto parcela "+(n+6)+"/8",loanPayment:true}],
      ["own","25",-11000,{title:"Aluguel",internal:true}],["pix","18",-5000,{title:"Pix enviado"}]
    ]) bank.planningTx.push(t(id+m,"itau",amount,{date:"2026-"+m+"-"+d,...more}));
  }
  let plan=buildAgenda([bank],[],{},"2026-12","2026-12-01");
  assert.deepEqual(plan.income.filter(i=>i.date.startsWith("2026-12")).map(i=>[i.date,i.state]),[["2026-12-05","forecast"],["2026-12-20","forecast"]]);
  assert.deepEqual(plan.entries.filter(e=>e.date.startsWith("2026-12")).map(e=>[e.title,e.date,e.cents,e.source]),
    [["Parcela de empréstimo 3/8","2026-12-13",38000,"history"]]);
  bank.planningTx.push(scheduled("itau","nova","2026-12-14",-38100,{title:"Parcela de empréstimo 3/8",loanPayment:true}));
  plan=buildAgenda([bank],[],{},"2026-12","2026-12-01");
  assert.deepEqual(plan.entries.filter(e=>e.date.startsWith("2026-12")).map(e=>[e.source,e.cents]),[["scheduled",38100]]);
  bank.planningTx.at(-1).pending=false;
  plan=buildAgenda([bank],[],{},"2026-12","2026-12-15");
  assert.equal(plan.entries.find(e=>e.date==="2026-12-14").paid,true);
  assert.equal(reserveWindow(plan.entries,plan.income,"2026-12-15","2026-12-15").total,0);
});
test("a fatura parcial vira total oficial uma única vez, com vencimento e fechamento distintos",()=>{
  const bank=emptyBank("nubank","ok");
  const card={id:"card",bank:"nubank",name:"Gold",lastFour:"0001",due:"2026-11-24",closing:"2026-11-15",
    invoices:[],cycleCents:{"2026-12":18570},activity:[],balance:280000};
  bank.cards=[card];
  const build=()=>buildAgenda([bank],[],{},"2026-12","2026-12-01").entries.filter(e=>e.date.startsWith("2026-12"));
  assert.deepEqual(build().map(e=>[e.date,e.cents,e.source,e.closing]),[["2026-12-24",18570,"cycle",{date:"2026-12-15",estimated:true}]]);
  card.invoices=[cycle("nubank","dec","2026-12-23",32500,{closing:"2026-12-14"})];
  bank.bills=[...card.invoices];
  assert.deepEqual(build().map(e=>[e.date,e.cents,e.source,e.closing]),[["2026-12-23",32500,"invoice",{date:"2026-12-14",estimated:false}]]);
  card.invoices=[];bank.bills=[];card.cycleCents={};card.due=null;
  card.activity=[t("avulsa","nubank",-9900,{rail:"card",date:"2026-12-03",pending:true})];
  assert.equal(build().length,0);
  assert.match(planningGaps([bank],"2026-12","2026-12-03").join(" "),/vencimento ainda sem data.*compra sem ciclo definido/);
  card.due="2026-12-23";
  assert.equal(build()[0].cents,null);
  assert.equal(reserveWindow(build(),[],"2026-12-01","2026-12-01").unknown,1);
});
test("baixa parcial comprovada e débito agendado do restante entram uma só vez na reserva",()=>{
  const nu=emptyBank("nubank","ok");
  const bill=cycle("nubank","dec","2026-12-24",60000,{closing:"2026-12-15"});
  nu.bills=[bill];
  nu.planningTx=[
    t("credit","nubank",30000,{rail:"card",cardId:"card",date:"2026-12-17",billPayment:true}),
    t("debit","nubank",-30000,{date:"2026-12-17",billPayment:true}),
    scheduled("nubank","agendado","2026-12-24",-30000,{title:"Pagamento da fatura",billPayment:true})
  ];
  const plan=buildAgenda([nu],[],{},"2026-12","2026-12-20");
  assert.equal(plan.entries.length,1);assert.equal(plan.entries[0].cents,30000);assert.equal(plan.entries[0].paid,false);
  assert.equal(plan.entries[0].originalCents,60000);
  assert.equal(reserveWindow(plan.entries,[],"2026-12-20","2026-12-20").total,30000);
});
test("cadastros e baixas anteriores sobrevivem à sincronização e dados ambíguos não liquidam duas faturas",()=>{
  const itau=emptyBank("itau","ok");
  const bill=cycle("itau","a","2026-12-24",80000);
  const saved={id:"antiga",kind:"cartao",bank:"itau",title:"Meu cartão",date:bill.date,cents:bill.cents,paid:true};
  itau.bills=[bill];
  let plan=buildAgenda([itau],[saved],{},"2026-12","2026-12-20");
  assert.equal(plan.entries.length,1);assert.equal(plan.entries[0].paid,true);assert.equal(plan.entries[0].savedId,saved.id);
  itau.bills.push({...bill,id:"itau:bill:b",cardId:"other"});
  itau.planningTx=[t("pagamento","itau",-80000,{date:"2026-12-23",billPayment:true})];
  plan=buildAgenda([itau],[],{},"2026-12","2026-12-24");
  assert.equal(plan.entries.filter(e=>e.paid).length,0);
});
test("pagamentos no ciclo seguinte quitam a fatura anterior da mesma conta e as compras do ciclo aberto consideram estornos",async()=>{
  const mock=provider(u=>{
    if(u.pathname==="/items/itau-item")return {status:"UPDATED"};
    if(u.pathname==="/accounts")return {results:[{...simpleCard,creditData:{balanceDueDate:"2026-12-24",balanceCloseDate:"2026-12-15"}}]};
    if(u.pathname==="/loans")return {results:[]};
    if(u.pathname==="/bills")return {results:[
      {...invoice("out","2026-10-24",500),billClosingDate:"2026-10-15"},
      {...invoice("nov","2026-11-24",480),billClosingDate:"2026-11-15",payments:[{id:"pg",amount:505,currencyCode:"BRL"}],financeCharges:[{id:"j",amount:5,currencyCode:"BRL"}]}
    ]};
    if(u.pathname==="/v2/transactions")return {results:[
      creditTx("compras","2026-12-03",{}, {amount:140}),creditTx("estorno","2026-12-05",{}, {type:"CREDIT",amount:10,status:"POSTED"}),
      creditTx("pagamento","2026-12-04",{}, {type:"CREDIT",description:"Pagamento recebido",amount:45,status:"POSTED"})
    ]};
  });
  const data=await readBank(itauConfig,"itau","2026-12",mock);
  assert.equal(data.cards[0].cycleCents["2026-12"],13000);
  assert.equal(data.cards[0].activity[0].cycleEstimated,true);
  const october=await readBank(itauConfig,"itau","2026-10",mock);
  assert.equal(october.bills[0].settled,true);
  assert.equal(october.cards[0].invoices.find(b=>b.date.startsWith("2026-11")).settled,undefined);
});
test("a consulta mensal de contingência preserva histórico de salário e mantém o extrato no mês selecionado",async()=>{
  const mock=provider(u=>{
    if(u.pathname==="/items/itau-item")return {status:"UPDATED"};
    if(u.pathname==="/accounts")return {results:[bankAccount]};
    if(u.pathname==="/loans")return {results:[]};
    if(u.pathname==="/v2/transactions") {
      const m=u.searchParams.get("dateFrom").slice(0,7);
      if(m!==u.searchParams.get("dateTo").slice(0,7) || m==="2027-01") return new Response(null,{status:422});
      return {results:[{id:m,date:m+"-20",description:"Crédito salário",amount:1300,type:"CREDIT",status:"POSTED"}]};
    }
  });
  const data=await readBank(itauConfig,"itau","2026-12",mock);
  assert.equal(data.tx.length,1);assert.equal(data.planningTx.length,4);assert.ok(data.planningTx.every(t=>t.salary));
  assert.ok(data.warnings.some(w=>w.includes("histórico")));
});
test("agendamento parcial em outro banco divide a reserva por instituição e por data de recebimento",()=>{
  const nu=emptyBank("nubank","ok"), itau=emptyBank("itau","ok");
  nu.bills=[cycle("nubank","dez","2026-12-24",60000)];
  itau.planningTx=[scheduled("itau","parte","2026-12-19",-20000,{title:"Pagamento de fatura Nubank",billPayment:true}),
    scheduled("itau","salario","2026-12-20",160000,{title:"Salário",salary:true})];
  const plan=buildAgenda([nu,itau],[],{},"2026-12","2026-12-15");
  assert.equal(plan.entries.length,1);
  assert.equal(reserveWindow(plan.entries,plan.income,"2026-12-15","2026-12-15","itau").total,20000);
  assert.equal(reserveWindow(plan.entries,plan.income,"2026-12-20","2026-12-15","nubank").total,40000);
  assert.equal(reserveWindow(plan.entries,plan.income,"2026-12-20","2026-12-15","itau").total,0);
});
test("um débito efetivado substitui o agendado com a mesma referência mesmo se o banco alterar o ID",()=>{
  const bank=emptyBank("itau","ok");
  bank.planningTx=[scheduled("itau","previsto","2026-12-12",-27500,{ref:reference,accountId:"conta"}),
    t("baixa","itau",-27500,{ref:reference,accountId:"conta",date:"2026-12-12"})];
  const plan=buildAgenda([bank],[],{},"2026-12","2026-12-12");
  assert.equal(plan.entries.filter(e=>!e.paid).length,0);
});
