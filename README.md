# Contas em Dia

Aplicativo web privado, em português, para consolidar PicPay, Itaú, Nubank, Mercado Pago e InfinitePay. A demonstração tem dados fictícios. O modo **Minhas contas** usa a agenda privada do usuário e consulta os bancos configurados.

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

## Agenda com dados do banco

Em **Novo vencimento**, o painel lista faturas, débitos bancários agendados e parcelas de empréstimo com data e valor informados para o mês selecionado. Ao escolher uma fatura, confira o valor em aberto. Para vincular um compromisso manual, selecione o lançamento existente da mesma instituição. Uma única coincidência de data e valor já vem selecionada para confirmação. O vínculo preserva a descrição, o valor e a data cadastrados e identifica o compromisso pelo ID bancário nas consultas seguintes.

## Leitura dos valores

- O saldo representa o último saldo bancário fornecido em reais. A seleção do mês filtra o extrato e os vencimentos. A data do saldo aparece no cartão da instituição, quando informada.
- O fluxo soma entradas e saídas efetivadas nas contas. Compras no crédito e transações pendentes aparecem no extrato. O pagamento da fatura entra no fluxo como débito bancário.
- A identificação de transferências próprias usa, quando disponíveis, dados de titularidade, categoria explícita ou a mesma referência nas duas pontas com valores opostos. Uma movimentação também pode ser reclassificada no extrato. Quando as duas pontas vierem sem identificação, marque ambas.
- A agenda mostra compromissos cadastrados, com baixa manual. Uma fatura bancária pode ser incluída após conferência do valor em aberto. O total apresentado pelo emissor pode incluir valores que já foram pagos. O aplicativo não estima parcelas a partir do valor total ou do vencimento final do empréstimo.
- O Meu Pluggy depende dos produtos que cada instituição fornece. Boletos ainda não pagos não são descobertos automaticamente por DDA. Cadastre contas domésticas e parcelas cujo cronograma não foi disponibilizado na agenda.
- A agenda e as reclassificações pessoais ficam no D1 por usuário. A demonstração usa armazenamento local. A API lê saldos e extratos no servidor e entrega apenas os campos de exibição às telas. Não há iniciação de pagamentos.

## Desenvolvimento

Node 22.13+ e npm. A aplicação usa React, Vinext e Cloudflare Workers, com D1. Para desenvolvimento use `npm ci`, `npm run build` e aplique a migração local uma vez:

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_sturdy_omega_flight.sql
npm run dev
```

Use a demonstração para testar sem credenciais. O modo pessoal requer a identidade autenticada fornecida pela hospedagem privada do ChatGPT Sites. Um servidor alternativo deve prover sua própria autenticação confiável antes das rotas pessoais. Segredos locais, quando necessários, ficam em um arquivo .dev.vars ignorado pelo Git.

O adaptador está em lib/pluggy.ts. As consultas usam POST /auth, GET /items/{id}, GET /accounts, GET /v2/transactions com cursor, GET /bills e GET /loans. Os testes de regras financeiras e do adaptador usam respostas simuladas e estão em tests/finance.test.cjs.
