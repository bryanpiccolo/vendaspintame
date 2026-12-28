// E-mail semanal de ruptura em 3 blocos (Escritório/ML, Correios/site, Full ML): em cada um, peças sem estoque e
// peças que acabam nas próximas 2 semanas no ritmo de venda do canal que aquele estoque abastece.
//
// Uso:
//   node scripts/ruptura_email.mjs --consultas            consultas (ShopifyQL) necessárias, em JSON {nome: consulta}
//   node scripts/ruptura_email.mjs <pasta .dados> <estado_anterior.json|-> <pasta de saída>
//     <pasta .dados>: consultas do painel + estoque_bling.json (com depósitos), ml_vendas.json e precos.json
//     gera na pasta de saída: assunto.txt, email.html, email.txt e estado.json (a guardar para a próxima semana)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
process.env.NAO_RODAR = '1';
const B = await import('./build.mjs');
await import('../src/previsao.js'); // define globalThis.Previsao
const Previsao = globalThis.Previsao;

const NOMES = ['estados', 'diario', 'produtos_hist', 'produtos_rec', 'estoque_ontem', 'dias_sem_estoque'];
const DIAS_PRE = 14; // pré-ruptura: acaba nos próximos 14 dias
// Mesmos produtos que ficam fora do risco de ruptura na aba Estoque (src/estoque.js).
const FORA = [/copa do mundo|futebol|amarelinho|⚽/i, /camiseta adulto/i, /camiseta bolso/i, /^kit de \d+ canetinhas/i, /scrunchie/i, /^cal[cç]a/i, /estojo|lancheira/i, /mochila/i, /bermuda|short/i, /casaco|blus[aã]o|moletom|jaqueta/i, /embalagem|envelope|sacola/i];

const todas = B.consultas();
if (process.argv[2] === '--consultas') { console.log(JSON.stringify(Object.fromEntries(NOMES.map((n) => [n, todas[n]])), null, 2)); process.exit(0); }
const [, , pasta, anterior, saida] = process.argv;
if (!pasta || !anterior || !saida) { console.error('Uso: node scripts/ruptura_email.mjs <pasta .dados> <estado_anterior.json|-> <pasta de saída>'); process.exit(1); }

const R = {};
for (const n of NOMES) {
  const j = JSON.parse(await readFile(path.join(pasta, n + '.json'), 'utf8'));
  if (j.query && j.query.trim() !== todas[n].trim()) throw new Error(`O arquivo ${n}.json é de outra consulta`);
  R[n] = B.normaliza(j, n);
}
const ref = B.ref;
const mes = (r) => String(r.month || r.day).slice(0, 7), dia = (r) => String(r.day).slice(0, 10);
const P = ['month', 'product_type', 'product_title', 'product_variant_title', 'net_items_sold', 'gross_sales', 'discounts', 'sales_reversals', 'net_sales', 'shipping_charges', 'cost_of_goods_sold', 'gross_profit'];
const D = {
  referencia: ref,
  mensal: B.somaPor(R.estados, mes).map(({ _k, ...v }) => ({ month: _k + '-01', ...v })),
  diario_total: B.somaPor(R.diario, dia).map(({ _k, ...v }) => ({ day: _k, ...v })).sort((a, b) => (a.day < b.day ? -1 : 1)),
  produtos: B.compacta([...R.produtos_hist, ...R.produtos_rec], P),
  estoque_ontem: R.estoque_ontem.map((r) => ({ month: ref, ...r })), // sem compactar: mantém o SKU das variantes zeradas
  dias_sem_estoque: R.dias_sem_estoque,
  // estoque físico pelo Bling: <pasta>/estoque_bling.json (scripts/bling_estoque.mjs); sem ele, fica o do Shopify
  estoque_bling: existsSync(path.join(pasta, 'estoque_bling.json')) ? JSON.parse(await readFile(path.join(pasta, 'estoque_bling.json'), 'utf8')) : null,
  // só produtos ativos no Shopify: lista em <pasta>/precos.json (scripts/precos_dados.mjs); sem ela, entram todos
  ativos: existsSync(path.join(pasta, 'precos.json')) ? Previsao.ativosDe(JSON.parse(await readFile(path.join(pasta, 'precos.json'), 'utf8')).produtos) : null,
};
if (!D.estoque_bling) console.error('Aviso: sem estoque_bling.json na pasta; o estoque vem do Shopify.');
if (!D.ativos) console.error('Aviso: sem precos.json na pasta; rascunhos e arquivados entram na lista.');
// Três blocos, cada estoque contra as vendas do canal que ele abastece:
// 1. Escritório (Bling, depósito Escritório) x vendas do Mercado Livre: mesma conta do quadro de transferência (Previsao.transferenciaML)
// 2. Correios (Bling, depósito Log + Floripa) x vendas do site: a previsão da aba Estoque com o saldo só dos Correios
// 3. Full do Mercado Livre: ainda sem fonte de estoque (o Bling não tem depósito do Full)
const limite = Previsao.addDias(ref, DIAS_PRE);
const ml = existsSync(path.join(pasta, 'ml_vendas.json')) ? JSON.parse(await readFile(path.join(pasta, 'ml_vendas.json'), 'utf8')) : null;
if (!D.estoque_bling || !D.estoque_bling.depositos) throw new Error('Falta estoque_bling.json com o saldo por depósito');
// --- Correios: troca o saldo total pelo saldo dos Correios (coluna 5) antes da previsão
const DC = { ...D, estoque_bling: { ...D.estoque_bling, itens: D.estoque_bling.itens.map((x) => { const y = x.slice(); if (y[5] != null) y[3] = y[5]; return y; }) } };
const resC = Previsao.calcula(DC, { prazo: 22, cobertura: 60 });
const itC = resC.itens.filter((i) => i.share > 0 && !FORA.some((re) => re.test(i.produto) || re.test(i.categoria)));
const chave = (i) => i.produto + ' | ' + i.variante;
const corSem = itC.filter((i) => i.estoque <= 0);
const corPre = itC.filter((i) => i.estoque > 0 && i.ruptura && i.ruptura !== 'agora' && i.ruptura <= limite);
corSem.sort((a, b) => (b.vendas_janela - a.vendas_janela) || a.produto.localeCompare(b.produto, 'pt-BR'));
corPre.sort((a, b) => (a.ruptura < b.ruptura ? -1 : a.ruptura > b.ruptura ? 1 : 0) || (b.vendas_janela - a.vendas_janela));
// --- Escritório: peças do Mercado Livre que venderam nos últimos 28 dias (ou entraram no sortimento do ML)
const resT = Previsao.calcula(D, { prazo: 22, cobertura: 60 });
const TM = ml ? Previsao.transferenciaML({ ...D, ml_vendas: ml }, resT, { dias: 30, reserva: 30 }) : null;
const rowsML = TM ? TM.rows.filter((r) => r.esc != null && (r.v > 0 || r.novoML)) : [];
const escSem = rowsML.filter((r) => r.esc <= 0);
const escPre = rowsML.filter((r) => r.esc > 0 && r.diasEsc != null && r.diasEsc <= DIAS_PRE).map((r) => ({ ...r, ruptura: Previsao.addDias(ref, Math.max(1, Math.floor(r.diasEsc))) }));
const nomeML = (n) => n.replace(/\s*(Tam\.?|Tamanho)\s*:\s*/gi, ' - tam ').replace(/Cor( Ribana)?\s*:\s*/gi, '').replace(/;/g, ' ').replace(/\s+/g, ' ').trim();
escSem.sort((a, b) => b.v - a.v || nomeML(a.nome).localeCompare(nomeML(b.nome), 'pt-BR'));
escPre.sort((a, b) => a.diasEsc - b.diasEsc);

// ---------- texto ----------
const br = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
const n0 = (v) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(v);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const nome = (i) => i.produto.replace(/ Infantil para Colorir| para Colorir| Infantil|\s*\+\s*(\d+\s*)?canetinhas/gi, '').replace(/\s+/g, ' ').trim();
const tam = (i) => (i.tamanho && i.tamanho !== 'Único' ? i.tamanho : (i.variante !== 'Default Title' ? i.variante : 'Único'));
const ascii = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E\n]/g, '').replace(/ +/g, ' ').trim();
// lista "sem estoque" em ordem alfabética (produto e depois tamanho, 02 antes de 10)
const ordena = (xs) => xs.slice().sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base', numeric: true }));
const lido = new Date(D.estoque_bling.gerado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const blocos = [
  { titulo: 'ESTOQUE ESCRITORIO (abastece o Mercado Livre)', base: 'vendas do Mercado Livre',
    sem: ordena(escSem.map((r) => `${nomeML(r.nome)} - Correios: ${n0(r.cor)}`)),
    pre: escPre.map((r) => `${nomeML(r.nome)} - restam ${n0(r.esc)} - acaba por volta de ${br(r.ruptura)} - Correios: ${n0(r.cor)}`),
    vazio: ml ? null : 'Sem o arquivo de vendas do Mercado Livre nesta semana.' },
  { titulo: 'ESTOQUE CORREIOS (abastece o site)', base: 'vendas do site',
    sem: ordena(corSem.map((i) => `${nome(i)} - tam ${tam(i)}`)),
    pre: corPre.map((i) => `${nome(i)} - tam ${tam(i)} - restam ${n0(i.estoque)} - acaba por volta de ${br(i.ruptura)}`) },
  { titulo: 'FULL MERCADO LIVRE', sem: [], pre: [], vazio: 'Ainda sem o estoque do Full: o Bling nao tem deposito do Full. Entra aqui quando tivermos essa informacao.' },
];

const T = ['Bom dia!', '', `Ruptura de estoque - estoque do Bling lido em ${lido}, vendas ate ${br(ref)}.`, `Sem estoque = zerado e com venda. Pre-ruptura = acaba ate ${br(limite)} no ritmo de venda atual.`];
const H = [`<div style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:760px">`, `<p>Bom dia!</p>`, `<p>Ruptura de estoque - estoque do Bling lido em ${esc(lido)}, vendas até ${br(ref)}.<br>Sem estoque = zerado e com venda. Pré-ruptura = acaba até ${br(limite)} no ritmo de venda atual.</p>`];
blocos.forEach((b, n) => {
  T.push('', '==============================', `${n + 1}. ${b.titulo}`, '==============================');
  H.push(`<h2 style="font-size:17px;margin:24px 0 6px">${n + 1}. ${esc(b.titulo)}</h2>`);
  if (b.vazio) { T.push(b.vazio); H.push(`<p>${esc(b.vazio)}</p>`); return; }
  T.push('', `SEM ESTOQUE (${b.sem.length})`); H.push(`<p><b>Sem estoque (${b.sem.length})</b></p><ul>`);
  if (b.sem.length) b.sem.forEach((l) => { T.push('- ' + l); H.push(`<li>${esc(l)}</li>`); }); else { T.push('Nenhuma.'); H.push('<li>Nenhuma.</li>'); }
  T.push('', `PRE-RUPTURA - ACABAM ATE ${br(limite)} (${b.pre.length})`); H.push(`</ul><p><b>Pré-ruptura - acabam até ${br(limite)} (${b.pre.length})</b></p><ul>`);
  if (b.pre.length) b.pre.forEach((l) => { T.push('- ' + l); H.push(`<li>${esc(l)}</li>`); }); else { T.push('Nenhuma.'); H.push('<li>Nenhuma.</li>'); }
  H.push('</ul>');
});
const nota = 'Como funciona - Escritorio: pecas do Mercado Livre (venderam no ML nos ultimos 28 dias), estoque do deposito Escritorio contra o ritmo de venda do ML; ao lado, quanto tem nos Correios para transferir. Correios: estoque do deposito Correios (Log + Floripa) contra a previsao de venda do site da aba Estoque do painel; so produtos ativos no site, sem Copa do Mundo e Futebol, camisetas adulto e com bolso, kits de canetinhas, scrunchie, calcas, estojos e lancheiras, mochilas, bermudas e shorts, casacos e moletons e embalagens.';
T.push('', nota); H.push(`<p style="font-size:11px;color:#777;margin-top:22px">${esc(nota)}</p></div>`);
const sem = corSem, pre = corPre;
const assuntoTxt = ascii(`Ruptura de estoque - semana ${br(ref)} - Escritorio: ${escSem.length} sem estoque, ${escPre.length} acabando - Correios: ${corSem.length} sem estoque, ${corPre.length} acabando`);
const novosSem = 0, novosPre = 0, repostos = [];
await mkdir(saida, { recursive: true });
await writeFile(path.join(saida, 'assunto.txt'), assuntoTxt);
await writeFile(path.join(saida, 'email.html'), H.join('\n'));
await writeFile(path.join(saida, 'email.txt'), T.map(ascii).join('\n'));
await writeFile(path.join(saida, 'estado.json'), JSON.stringify({ referencia: ref, ruptura: sem.map(chave), pre: pre.map(chave), escritorio: { ruptura: escSem.map((r) => r.k), pre: escPre.map((r) => r.k) } }));
console.log(`ok: escritorio ${escSem.length} sem estoque e ${escPre.length} em pre-ruptura; correios ${corSem.length} sem estoque e ${corPre.length} em pre-ruptura`);
