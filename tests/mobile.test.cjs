const fs = require("node:fs");
const Module = require("node:module");
const assert = require("node:assert/strict");
const test = require("node:test");
const {DatabaseSync} = require("node:sqlite");
const ts = require("typescript");
Module._extensions[".ts"] = Module._extensions[".tsx"] = (mod, filename) => {
  const {outputText} = ts.transpileModule(fs.readFileSync(filename,"utf8"),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
  });
  mod._compile(outputText, filename);
};
const {validSettings,parseLocalSettings,connectedBanks} = require("../lib/pluggy-settings");
const {seal,unseal} = require("../lib/settings-crypto");
const {readAgendaCopy} = require("../lib/agenda-copy");
const settings = {PLUGGY_CLIENT_ID:"example", PLUGGY_CLIENT_SECRET:"test-only",
  PLUGGY_ITAU_ITEM_ID:crypto.randomUUID(), PLUGGY_NUBANK_LOANS_ITEM_ID:crypto.randomUUID()};
const material = () => require("node:crypto").randomBytes(32).toString("base64");

test("Importação do Windows ignora outras variáveis e bloqueia itens repetidos entre bancos",()=>{
  const data = "\ufeff"+Object.entries(settings).map(([k,v])=>k+'="'+v+'" # exemplo').join("\r\n")
    +"\r\nPLUGGY_PICPAY_ITEM_ID=\r\nOTHER_SECRET=other\r\nFINANCE_OWNER_EMAIL=ignored";
  assert.deepEqual(parseLocalSettings(data),settings);
  assert.deepEqual(connectedBanks(settings),["itau","nubank"]);
  assert.equal(parseLocalSettings(data+"\nPLUGGY_CLIENT_ID=new"),null);
  assert.equal(parseLocalSettings(data+"\nPLUGGY_PICPAY_ITEM_ID="+settings.PLUGGY_ITAU_ITEM_ID),null);
  assert.equal(parseLocalSettings("PLUGGY_CLIENT_ID=example"),null);
  assert.equal(validSettings({...settings,FINANCE_OWNER_EMAIL:"extra"}),false);
  assert.equal(validSettings({...settings,PLUGGY_ITAU_ITEM_ID:"invalid"}),false);
});

test("Configuração criptografada exige o titular, a chave e o conteúdo originais",async()=>{
  const key=material();
  const envelope=await seal(settings,key,"A");
  assert.equal(envelope.includes(settings.PLUGGY_CLIENT_SECRET),false);
  assert.notEqual(await seal(settings,key,"A"),envelope);
  assert.deepEqual(await unseal(envelope,key,"A"),settings);
  await assert.rejects(unseal(envelope,key,"B"));
  await assert.rejects(unseal(envelope,material(),"A"));
  await assert.rejects(unseal(envelope.slice(0,-6),key,"A"));
});

test("Instalação em tela própria com ícones PNG opacos nas dimensões declaradas",()=>{
  const manifest = JSON.parse(fs.readFileSync("public/app.webmanifest"));
  assert.equal(manifest.display,"standalone");
  assert.equal(manifest.start_url,"/");
  assert.equal(manifest.scope,"/");
  const icons = [...manifest.icons,{src:"/apple-touch-icon.png",sizes:"180x180"}];
  for (const {src,sizes} of icons) {
    const buf = fs.readFileSync("public"+src);
    assert.equal(buf.toString("ascii",1,4),"PNG");
    assert.equal(buf.readUInt32BE(16)+"x"+buf.readUInt32BE(20),sizes);
    assert.equal(buf[25],2);
  }
});

// Isolated SQLite binding for testing the same Drizzle statements as hosted D1.
function memoryDb() {
  const sqlite = new DatabaseSync(":memory:");
  for (const path of fs.readdirSync("drizzle").filter(p=>p.endsWith(".sql")).sort()) {
    sqlite.exec(fs.readFileSync("drizzle/"+path,"utf8"));
  }
  return {
    sqlite,
    prepare(sql) {
      const statement=sqlite.prepare(sql);
      return {bind(...args) { return {
        run:()=>statement.run(...args),
        raw:()=>statement.all(...args).map(r=>Object.values(r)),
        all:()=>({results:statement.all(...args)})
      }; }};
    },
    batch(queries) {
      sqlite.exec("BEGIN");
      try {
        const results=queries.map(q=>q.all());
        sqlite.exec("COMMIT");
        return results;
      } catch(e) {sqlite.exec("ROLLBACK");throw e;}
    }
  };
}

test("Servidor exige titular e mesma origem, valida a Pluggy, protege e remove a configuração",async(t)=>{
  const owner={userId:"owner",email:"owner@example.test"};
  const env={DB:memoryDb(), FINANCE_OWNER_EMAIL:owner.email, FINANCE_SETTINGS_KEY:material()};
  let visitor=null;
  // Test-only doubles for platform identity and the provider. No external requests.
  const saved=Module._load;
  t.mock.method(Module,"_load",function(id,...args) {
    if (id==="cloudflare:workers") return {env};
    if (id==="../../chatgpt-auth") return {getChatGPTUser:async()=>visitor};
    return saved.call(this,id,...args);
  });
  let valid=true;
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    assert.equal(url,"https://api.pluggy.ai/auth");
    assert.equal(init.redirect,"manual");
    return Response.json(valid?{apiKey:"fixture"}:{},{status:valid?200:401});
  });
  const {POST}=require("../app/api/configuracao/route");
  const {loadSettings}=require("../db/integration");
  const req=(action="save",origin="https://example.test")=>new Request("https://example.test/api/configuracao",{
    method:"POST",headers:{"Content-Type":"application/json",Origin:origin},
    body:JSON.stringify({action,settings})
  });
  assert.equal((await POST(req())).status,401);
  visitor={userId:"other",email:"other@example.test"};
  assert.equal((await POST(req())).status,403);
  visitor=owner;
  assert.equal((await POST(req("save","https://other.test"))).status,403);
  const response=await POST(req());
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true});
  assert.match(response.headers.get("Cache-Control"),/no-store/);
  assert.equal(env.DB.sqlite.prepare("select sealed from integracoes").get().sealed.includes(settings.PLUGGY_CLIENT_SECRET),false);
  valid=false;
  assert.equal((await POST(req())).status,503);
  assert.deepEqual(await loadSettings(env,owner),{...settings,FINANCE_OWNER_EMAIL:owner.email});
  assert.deepEqual(await loadSettings(env,{...owner,userId:"another-id"}),{});
  const local={...settings,FINANCE_OWNER_EMAIL:owner.email};
  assert.equal(await loadSettings(local,owner),local);
  assert.equal((await POST(req("remove"))).status,200);
  assert.deepEqual(await loadSettings(env,owner),{});
  env.DB.sqlite.close();
});

test("Agenda do PC conserva baixas e classificações e pode ser importada duas vezes",async()=>{
  const {drizzle}=require("drizzle-orm/d1");
  const {addMissing}=require("../db/agenda-copy");
  const binding=memoryDb(),db=drizzle(binding);
  const due=Array.from({length:24},(_,n)=>({id:"test-"+n,title:"Parcela",kind:"emprestimo",
    bank:"itau",date:"2026-12-10",cents:1099,paid:true,owner:"ignored"}));
  const copy=readAgendaCopy({due,overrides:{"tx-1":false},other:"ignored"});
  assert.equal(Object.hasOwn(copy,"other"),false);
  assert.equal(Object.hasOwn(copy.due[0],"owner"),false);
  assert.equal(readAgendaCopy({due:[due[0],due[0]],overrides:{}}),null);
  assert.equal(readAgendaCopy({due:[{...due[0],date:"2026-02-30"}],overrides:{}}),null);
  await addMissing(db,"owner",copy);
  copy.due[0].paid=false;
  copy.overrides["tx-1"]=true;
  await addMissing(db,"owner",copy);
  const query=(sql)=>binding.sqlite.prepare(sql).get();
  assert.equal(query("select count(*) as n from compromissos where owner='owner' and paid=1").n,24);
  assert.equal(query("select count(*) as n from compromissos").n,24);
  assert.equal(query("select internal from classificacoes").internal,0);
  binding.sqlite.close();
});
