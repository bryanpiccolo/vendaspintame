# Rotina diária do painel

Todo dia, com a venda fechada até ontem:

1. Consultas do Shopify (`node scripts/build.mjs --consultas`) salvas com `scripts/salvar.mjs` em `.dados/`.
2. Preços e produtos: `scripts/precos_dados.mjs` (GraphQL do Shopify, sempre a consulta de `--consulta`, que traz ativos,
   rascunhos e ocultos + banco do Controle de Precificação). Rascunhos e ocultos vão em `rascunhos`: só aparecem na aba
   Estoque (filtro Rascunhos), sem previsão nem compra; as demais abas usam só os ativos.
3. Estoque do Bling por depósito: `scripts/bling_estoque.mjs` (`--lotes`, listProducts com id, `--ids`, getStockBalance).
   Se a ferramenta run-analytics-query da Shopify não estiver disponível: rode cada consulta por graphql_query com `shopifyqlQuery(query: $q) { tableData { columns { name dataType } rows } parseErrors }` e converta com `scratchpad/gql2ql.py` (mesmo formato de linhas).
4. Vendas novas do Mercado Livre: `scripts/ml_vendas.mjs` (`--consulta` imprime uma chamada por loja do ML no Bling, hoje duas: 206280473 e 206047200; `--novos` com as respostas das duas, getSalesOrder dos novos, merge).
   Vendas novas da Amazon: o mesmo com `CANAL=amazon` (histórico em scratchpad/amz/amazon_vendas.json; arquivo `.dados/amazon_vendas.json`, dataset `amazon_vendas` do painel do Claude).
   Nada de dados pessoais dos compradores.
5. **Alerta de transferência para o escritório (todo dia):**
   `node scripts/transferencia_email.mjs .dados <estado_anterior.json> <saída>` com o estado guardado no painel do Claude
   (`alertas/transferencia_ml`). Se `enviar.txt` = `sim`: confira no Gmail (enviados) que o mesmo assunto não foi
   enviado hoje, envie `email.txt` (texto puro) para comercial@pintame.com.br e grave o novo estado.
6. Segunda-feira: e-mail semanal de ruptura (`scripts/ruptura_email.mjs`, estado em `alertas/ruptura_semanal`), em 3 blocos: Escritório (x vendas do ML), Correios (x vendas do site) e Full ML (sem fonte por enquanto). Precisa de estoque_bling.json, ml_vendas.json e precos.json na pasta.
7. **Foto do estoque (todo dia, antes dos arquivos do painel):**
   `node scripts/foto_estoque.mjs .dados <fotos_anteriores.json>` com o histórico guardado no painel do Claude
   (`alertas/fotos_estoque`, campo `json`). Grava `fotos` dentro de `estoque_bling.json`, que a Leitura do analista da
   aba Estoque usa para mostrar o que é novo no dia e na semana. Depois grave o novo histórico em `alertas/fotos_estoque`.
   Durante a Black Friday (até 30/11), as consultas de promoção (promo_loja, promo_sessoes, promo_produtos e
   promo_est do dia) mudam todo dia.
8. Arquivos dos datasets do painel do Claude (estados, historico_produtos, promocoes, precificacao, estoque_bling,
   ml_vendas) e, por último, `scripts/publicar.sh` (apaga `.dados`).
