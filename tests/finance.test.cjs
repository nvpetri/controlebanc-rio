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
        assert.equal(u.searchParams.get("dateFrom"),"2026-12-01T00:00:00.000Z");
        assert.equal(u.searchParams.get("dateTo"),"2026-12-31T23:59:59.999Z");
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
