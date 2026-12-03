# Contas em Dia

Aplicativo web privado, em português, para consolidar PicPay, Itaú, Nubank, Mercado Pago e InfinitePay. A demonstração tem dados fictícios. O modo **Minhas contas** usa a agenda privada do usuário e consulta os bancos configurados.

## Usar no iPhone

O Contas em Dia pode ser instalado pelo Safari. Abra o endereço HTTPS privado no iPhone e entre com a mesma conta do ChatGPT usada no computador. Toque em **Compartilhar → Adicionar à Tela de Início**, ative **Abrir como App da Web** e toque em **Adicionar**. O app abre em tela própria, usa internet e consulta os bancos no servidor ao abrir. O computador pode ficar desligado.

### Aproveitar a configuração do PC

1. No computador, abra o endereço **privado** do aplicativo. Entre em **Minhas contas → Conexões → Selecionar .dev.vars**.
2. Escolha o arquivo que já funciona no app local, confira os bancos e confirme em **Salvar neste app privado**. O navegador descarta as outras variáveis. Apenas as credenciais e os identificadores da Pluggy são enviados por HTTPS. A API valida as credenciais antes de salvar e a tela mostra o resultado da consulta a cada banco.
3. Para carregar compromissos e alterações salvos apenas no Windows, atualize o código local, abra **Conexões → Exportar agenda → Baixar agenda** no app local e use **Importar agenda do PC** no endereço privado. A cópia em JSON contém dados financeiros legíveis. Guarde-a em local privado. A importação traz apenas registros novos e preserva os que já têm o mesmo identificador.
4. Depois, use o mesmo endereço privado nos dois aparelhos. A cópia em localhost continua independente. O endereço privado exibe a mesma agenda no PC e no iPhone.

A configuração importada pode ser substituída por uma nova lista ou removida em **Conexões**. Remover as credenciais do app mantém a agenda e as autorizações bancárias na Pluggy. Não publique credenciais, arquivos de agenda ou contratos.

### Hospedagem privada

A importação só fica disponível com identidade autenticada, acesso restrito ao titular e sem credenciais Pluggy fixas no ambiente. Configure `FINANCE_OWNER_EMAIL` e `FINANCE_SETTINGS_KEY` nos segredos do servidor. A chave deve conter 32 bytes aleatórios codificados em Base64. Trocar a chave exige importar a configuração novamente. A migração `0001_private_pluggy` guarda a configuração cifrada por AES-GCM, associada ao usuário autenticado. A agenda é armazenada separadamente. As rotas pessoais usam `Cache-Control: private, no-store`. Não há cache offline dos dados bancários.

## Conectar as contas pessoais

1. Cadastre-se em [Meu Pluggy](https://meu.pluggy.ai) e autorize cada instituição no próprio fluxo bancário.
2. Entre no [Dashboard Pluggy](https://dashboard.pluggy.ai) com a mesma conta. Em Aplicações, abra sua aplicação, entre em Demo e clique em Conectar Conta. Selecione o conector **MeuPluggy**.
3. Em Itens Conectados copie o **itemId de cada banco**. Na aplicação, obtenha o Client ID e o Client Secret.
4. Defina os valores abaixo nos **segredos do servidor**. O e-mail de acesso ao painel identifica o titular autorizado a ler a integração. É possível começar com um banco e adicionar os demais. Use um item distinto por instituição.
5. Abra **Minhas contas**. Na aba **Conexões**, use **Consultar conexões** para reler os dados disponíveis. O provedor atualiza as conexões pessoais diariamente. Se a autorização expirar, renove o consentimento no provedor e confira os novos identificadores.

| Variável do servidor | Valor |
|---|---|
| FINANCE_OWNER_EMAIL | E-mail usado para entrar neste painel |
| PLUGGY_CLIENT_ID | Identificador da aplicação |
| PLUGGY_CLIENT_SECRET | Segredo da aplicação |
| PLUGGY_ITAU_ITEM_ID | Item da conexão Itaú |
| PLUGGY_NUBANK_ITEM_ID | Item da conexão Nubank |
| PLUGGY_PICPAY_ITEM_ID | Item da conexão PicPay |
| PLUGGY_INFINITEPAY_ITEM_ID | Item da conexão InfinitePay |
| PLUGGY_MERCADOPAGO_ITEM_ID | Item da conexão Mercado Pago |

[Guia oficial de acesso pessoal](https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use) · [Cobertura por instituição](https://docs.pluggy.ai/pt/docs/open-finance/overview)

### Empréstimos e parcelas

Em **Agenda → Importar contrato de empréstimo**, selecione um PDF com texto selecionável, confira o banco e confirme o cronograma. O leitor processa o documento no navegador. A agenda salva apenas as parcelas. São aceitas tabelas numeradas com vencimento e valor ou resumos de prestações mensais com quantidade, primeiro vencimento e valor unitário. O total do cronograma é a soma das prestações. Em contratos com quitação integral identificada e número de contrato, é possível zerar as parcelas importadas desse contrato. Quitações ficam fora dos vencimentos e os lançamentos bancários continuam no extrato.

A aplicação consulta `/loans` por instituição. A Pluggy lista o conector pessoal **MeuPluggy** sem cobertura para contratos. Para uma aplicação Pluggy com acesso a conectores regulados, uma conexão que ofereça o produto Empréstimos (LOANS) e tenha o consentimento para operações de crédito pode fornecer o contrato. O item deve pertencer à mesma aplicação das credenciais do servidor.

| Segredo opcional do servidor | Uso |
|---|---|
| PLUGGY_ITAU_LOANS_ITEM_ID | Conexão do Itaú exclusiva para a consulta de contratos |
| PLUGGY_PICPAY_LOANS_ITEM_ID | Conexão do PicPay exclusiva para a consulta de contratos |
| PLUGGY_INFINITEPAY_LOANS_ITEM_ID | Conexão da InfinitePay exclusiva para a consulta de contratos |
| PLUGGY_NUBANK_LOANS_ITEM_ID | Conexão do Nubank exclusiva para a consulta de contratos |
| PLUGGY_MERCADOPAGO_LOANS_ITEM_ID | Conexão do Mercado Pago exclusiva para a consulta de contratos |

Quando o item de empréstimos está ausente, o painel consulta os contratos pelo item principal do banco. **Empréstimos e parcelas** mostra as liberações, pagamentos e quitações identificáveis no período consultado, em ordem de data. Um crédito identificado como consignado ou antecipação do FGTS já aparece antes da primeira parcela. Quando o banco fornece o contrato, a tela mostra o primeiro vencimento e a data de quitação. Descontos previstos em folha ou no FGTS ficam fora da reserva em conta.

Dois débitos mensais de mesmo valor com numeração consecutiva permitem estimar a próxima parcela. Para descrições sem numeração, a previsão exige três meses consistentes. Uma quitação com o número do contrato encerra a previsão correspondente. Um pagamento genérico permanece no histórico. Saldo devedor e prazo final vêm do contrato.

[Cobertura do MeuPluggy](https://docs.pluggy.ai/en/docs/connections/connectors-coverage) · [Cobertura dos conectores regulados](https://docs.pluggy.ai/en/docs/open-finance/institutions-coverage)

## Agenda com dados do banco

Ao abrir **Minhas contas**, a agenda reúne as faturas emitidas, débitos bancários agendados e parcelas que a instituição informou com data e valor. **Quanto reservar** agrupa por dia e banco, com valores informados e previstos. No mês atual, a reserva vai de hoje até a véspera do próximo recebimento identificado. Sem essa data, vai até o fim do mês. Em outros meses, mostra o mês selecionado.

O painel usa créditos de folha já agendados ou estima o dia pelo histórico de três meses. Contas domésticas identificadas e parcelas de empréstimo com três débitos regulares do mesmo valor podem gerar uma previsão. Contratos mensais com início, fim e parcelas restantes também permitem projetar a data. Nos contratos PRICE, três pagamentos regulares de mesmo valor podem informar a estimativa da parcela. O app consulta novamente ao voltar para o painel após 15 minutos e durante o uso. A atualização na instituição acompanha a frequência da conexão Pluggy.

O fechamento e o vencimento aparecem quando o emissor fornece essas datas. Antes da emissão, compras e parcelas com competência identificada permitem estimar a fatura. Em **Cartões de crédito**, cada ciclo distingue total emitido, pagamentos por dia e saldo a pagar. O cálculo usa os pagamentos e encargos do ciclo seguinte quando disponíveis. Pagamentos já efetivados e identificáveis no extrato também permitem estimar o saldo entre emissões. O débito em conta e o crédito correspondente no cartão contam uma vez. Quando há mais de um cartão ou ciclo possível, o pagamento fica para conferência. Vencimentos passados sem confirmação de pagamento ficam em **Datas anteriores**.

**Adicionar avulso** permite incluir um compromisso particular. Os cadastros e baixas existentes continuam na agenda. Coincidências inequívocas de banco, tipo, data e valor (e descrição para contas comuns) aparecem uma vez. **Vincular vencimento já cadastrado** atende itens que precisem de uma associação explícita.

## Leitura dos valores

- O saldo representa o último saldo bancário fornecido em reais. A seleção do mês filtra o extrato e os vencimentos. A data do saldo aparece no cartão da instituição, quando informada.
- O fluxo soma entradas e saídas efetivadas nas contas. Compras no crédito e transações pendentes aparecem no extrato. O pagamento da fatura entra no fluxo como débito bancário.
- Na Agenda, cada cartão consulta lançamentos do mês anterior até o fim do mês seguinte. O identificador da fatura tem prioridade sobre o mês previsto pela Pluggy. Compras sem identificação de ciclo ficam agrupadas pela data do lançamento. O total oficial só aparece quando o banco informa a fatura. A estimativa de vencimento usa o dia informado para a fatura do mês anterior, limitado ao último dia do mês selecionado.
- A identificação de transferências próprias usa, quando disponíveis, dados de titularidade, categoria explícita ou a mesma referência nas duas pontas com valores opostos. Uma movimentação também pode ser reclassificada no extrato. Quando as duas pontas vierem sem identificação, marque ambas.
- O Meu Pluggy depende dos produtos que cada instituição fornece. Boletos ainda não pagos não são descobertos automaticamente por DDA. Somente dados compartilhados e previsões identificadas entram no planejamento.
- A agenda e as reclassificações pessoais ficam no D1 por usuário. A demonstração usa armazenamento local. A API lê saldos e extratos no servidor e entrega apenas os campos de exibição às telas. Não há iniciação de pagamentos.

## Desenvolvimento

Node 22.13+ e npm. A aplicação usa React, Vinext e Cloudflare Workers, com D1. Para desenvolvimento use `npm ci`, `npm run build` e aplique a migração local uma vez:

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_sturdy_omega_flight.sql
npm run dev
```

Use a demonstração para testar sem credenciais. O modo pessoal requer a identidade autenticada fornecida pela hospedagem privada do ChatGPT Sites. Um servidor alternativo deve prover sua própria autenticação confiável antes das rotas pessoais. Segredos locais, quando necessários, ficam em um arquivo .dev.vars ignorado pelo Git.

O adaptador está em lib/pluggy.ts. As consultas usam POST /auth, GET /items/{id}, GET /accounts, GET /v2/transactions com cursor, GET /bills e GET /loans. Os testes de regras financeiras e do adaptador usam respostas simuladas e estão em tests/finance.test.cjs.

Os logotipos locais identificam as respectivas instituições e vêm do catálogo [logos-bancos-br 0.8.6](https://github.com/rzmt/logos-bancos-br), com originais do diretório Open Finance. [Licença do catálogo](vendor/logos-bancos-br.LICENSE).

Rode `node --test tests/finance.test.cjs tests/mobile.test.cjs` para testar os cálculos, a instalação web, a transferência de agenda e o armazenamento das conexões.
