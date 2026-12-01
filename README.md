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

### Contratos do Nubank e do Mercado Pago

A aplicação consulta `/loans` por instituição. A Pluggy lista o conector pessoal **MeuPluggy** sem cobertura para contratos. Para uma aplicação Pluggy com acesso a conectores regulados, uma conexão do Nubank ou do Mercado Pago autorizada para operações de crédito pode fornecer esses dados. O item deve pertencer à mesma aplicação das credenciais do servidor.

| Segredo opcional do servidor | Uso |
|---|---|
| PLUGGY_NUBANK_LOANS_ITEM_ID | Conexão do Nubank exclusiva para a consulta de contratos |
| PLUGGY_MERCADOPAGO_LOANS_ITEM_ID | Conexão do Mercado Pago exclusiva para a consulta de contratos |

Quando o segredo está ausente, o painel consulta os contratos pelo item principal do banco. A Agenda mostra os contratos recebidos, eventuais pendências de autorização e débitos de parcela identificados no extrato. Um débito isolado não fornece o saldo devedor ou o cronograma do contrato.

[Cobertura do MeuPluggy](https://docs.pluggy.ai/en/docs/connections/connectors-coverage) · [Cobertura dos conectores regulados](https://docs.pluggy.ai/en/docs/open-finance/institutions-coverage)

## Agenda com dados do banco

Ao abrir **Minhas contas**, a agenda reúne faturas, débitos já agendados e parcelas com data e valor informados. O painel **Quanto separar para pagar** mostra as contas de hoje até a véspera do próximo salário ou adiantamento identificado, incluindo os vencimentos do mês seguinte quando necessário. Cada banco tem um subtotal e o detalhe por data. O seletor permite consultar um dia de recebimento futuro. Quando falta a próxima data de recebimento, o painel cobre até o fim do mês.

O app procura salários, adiantamentos, débitos de empréstimos e contas recorrentes em até três meses de histórico anterior. Pelo menos duas ocorrências em meses consecutivos, com datas e valores compatíveis, permitem projetar a próxima movimentação. A data de um débito passado serve como estimativa de quando separar o dinheiro. Um agendamento ou lançamento efetivo substitui a previsão correspondente. A instituição precisa identificar o recebimento ou fornecer uma descrição reconhecível.

O cartão entra uma vez por fatura. Enquanto o emissor fornece apenas compras atribuídas ao ciclo, a agenda identifica o valor parcial. Compras sem ciclo ou contas sem vencimento aparecem entre os dados a confirmar. A agenda exibe fechamento e vencimento separadamente, sinalizando as datas estimadas. O extrato mensal continua limitado ao mês selecionado.

## Leitura dos valores

- O saldo representa o último saldo bancário fornecido em reais. A seleção do mês filtra o extrato e os vencimentos. A data do saldo aparece no cartão da instituição, quando informada.
- O fluxo soma entradas e saídas efetivadas nas contas. Compras no crédito e transações pendentes aparecem no extrato. O pagamento da fatura entra no fluxo como débito bancário.
- Na Agenda, cada cartão consulta lançamentos do mês anterior até o fim do mês seguinte. O identificador da fatura tem prioridade sobre o mês previsto pela Pluggy. Compras sem identificação de ciclo ficam agrupadas pela data do lançamento. O total oficial só aparece quando o banco informa a fatura. A estimativa de vencimento usa o dia informado para a fatura do mês anterior, limitado ao último dia do mês selecionado.
- A identificação de transferências próprias usa, quando disponíveis, dados de titularidade, categoria explícita ou a mesma referência nas duas pontas com valores opostos. Uma movimentação também pode ser reclassificada no extrato. Quando as duas pontas vierem sem identificação, marque ambas.
- A agenda reconhece pagamentos registrados pelo banco quando identifica a fatura ou parcela correspondente. Um vencimento bancário que passou sem comprovação de baixa fica em **Pagamento a confirmar**. Cadastros anteriores continuam na agenda. **Já paguei**, **Conta avulsa** e o vínculo de um cadastro existente são opcionais.
- A cobertura depende de cada conexão. Um boleto avulso que ainda não apareceu no banco, no extrato ou no histórico fica fora da previsão. O aplicativo não divide o saldo devedor pelo número de parcelas para inventar um cronograma.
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
