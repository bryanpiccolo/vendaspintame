// Aba "Vendas mês a mês": card "Vendas do site por origem" (Meta Ads, remarketing, Google, orgânico, direto...).
// Lê as vendas do Shopify por origem do pedido (referrer e UTMs do pedido = último clique antes da compra):
//   origens: por mês desde o ano passado; origens_ontem: o dia de ontem.
// O período segue o seletor da aba (window.desenhaOrigens(p), chamado em drawCards).
(() => {
  const ORDEM = ['Meta Ads', 'Remarketing', 'Google Ads', 'Google orgânico', 'Instagram e Facebook orgânico', 'E-mail e WhatsApp', 'Direto', 'Outros'];
  const low = (s) => String(s == null ? '' : s).toLowerCase().trim();
  const origem = (r) => {
    const rs = low(r.order_referrer_source), rn = low(r.order_referrer_name), us = low(r.order_utm_source), um = low(r.order_utm_medium), uc = low(r.order_utm_campaign);
    if (/^(email|e-mail|klaviyo|ghl|martz|sendpulse|whatsapp|wpp|mailchimp|shopify_email|rdstation)$/.test(us) || um === 'email' || rs === 'email') return 'E-mail e WhatsApp';
    if (/rmk|rkm|remarket|retarget|misto_quente|\u21aa/.test(uc + ' ' + um)) return 'Remarketing';
    if (us === 'igshopping' || (us === 'ig' && um === 'social')) return 'Instagram e Facebook orgânico';
    if (/^(facebook|fb|meta|ig|instagram|an|messenger|social)$/.test(us) || /^(instagram|facebook)_/.test(us)) return 'Meta Ads';
    if (us === 'google') return um === 'product_sync' || um === 'organic' || /organic/.test(uc) ? 'Google orgânico' : 'Google Ads';
    if (us) return 'Outros';
    if (rs === 'search' || /^(google|bing|yahoo|duckduckgo)$/.test(rn)) return 'Google orgânico';
    if (rs === 'social' || /^(instagram|facebook|linktr|linktree|threads)$/.test(rn)) return 'Instagram e Facebook orgânico';
    if (rn === 'whatsapp') return 'E-mail e WhatsApp';
    if (!rn || /^(pintame|pintamemais|android|shopify|pagar|brave|wl)$/.test(rn)) return 'Direto';
    return 'Outros';
  };
  const linhas = (id) => {
    if (!window.dash || typeof dash.data !== 'function') return null;
    const d = dash.data(id);
    if (!d || d.status !== 'ok') return null;
    const x = d.data;
    return Array.isArray(x) ? x : x && Array.isArray(x.rows) ? x.rows : null;
  };
  const n = (v) => (v == null || v === '' ? 0 : +v || 0);
  const soma = (rows) => {
    const o = new Map(ORDEM.map((k) => [k, { pedidos: 0, gmv: 0 }]));
    for (const r of rows) { const a = o.get(origem(r)); a.pedidos += n(r.orders); a.gmv += n(r.gross_sales) + n(r.discounts) + n(r.shipping_charges); }
    const tot = [...o.values()].reduce((s, a) => s + a.gmv, 0);
    return { o, tot };
  };
  const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
  const int = new Intl.NumberFormat('pt-BR');
  let ultimo = null;
  window.desenhaOrigens = (p) => {
    if (p) ultimo = p; else p = ultimo || window.__pmP;
    const tb = document.querySelector('#tabela-origens tbody'), tit = document.getElementById('origens-periodo');
    if (!tb || !p) return;
    const M = linhas('origens'), O = linhas('origens_ontem');
    if (!M) { tb.innerHTML = '<tr><td class="pm-txt" colspan="6">Carregando…</td></tr>'; return; }
    const mes = (r) => String(r.month || r.day || '').slice(0, 7);
    let atual, ant;
    if (p === 'ontem') { atual = O || []; ant = null; }
    else if (p.startsWith('m:')) { const m = p.slice(2), ma = (+m.slice(0, 4) - 1) + m.slice(4); atual = M.filter((r) => mes(r) === m); ant = M.filter((r) => mes(r) === ma); }
    else { const a = p.slice(2), aa = String(+a - 1); atual = M.filter((r) => mes(r).startsWith(a + '-')); ant = M.filter((r) => mes(r).startsWith(aa + '-')); }
    const A = soma(atual), B = ant && ant.length ? soma(ant) : null;
    if (tit) tit.textContent = p === 'ontem' ? 'Ontem' : p.startsWith('m:') ? 'Mês ' + p.slice(7, 9) + '/' + p.slice(2, 6) : 'Ano ' + p.slice(2);
    const max = Math.max(...[...A.o.values()].map((a) => a.gmv), 1);
    const html = [];
    for (const k of ORDEM) {
      const a = A.o.get(k); if (!a.pedidos && !a.gmv && !(B && B.o.get(k).gmv)) continue;
      const part = A.tot ? a.gmv / A.tot : 0, b = B ? B.o.get(k) : null, pb = B && B.tot ? b.gmv / B.tot : null;
      html.push('<tr><td class="pm-txt">' + k + '</td><td>' + int.format(a.pedidos) + '</td><td>' + brl.format(a.gmv) + '</td><td><span class="pm-orig-bar" style="width:' + Math.round(60 * a.gmv / max) + 'px"></span>' + pct.format(part) + '</td><td>' + (a.pedidos ? brl.format(a.gmv / a.pedidos) : '—') + '</td><td>' + (pb == null ? '—' : pct.format(pb)) + '</td></tr>');
    }
    const tp = [...A.o.values()].reduce((s, a) => s + a.pedidos, 0);
    html.push('<tr class="pm-total"><td class="pm-txt"><b>Total do site</b></td><td><b>' + int.format(tp) + '</b></td><td><b>' + brl.format(A.tot) + '</b></td><td>100%</td><td>' + (tp ? brl.format(A.tot / tp) : '—') + '</td><td>' + (B ? '100%' : '—') + '</td></tr>');
    tb.innerHTML = html.join('');
  };
  window.OrigemPedido = origem;
  if (window.dash && typeof dash.onData === 'function') { try { dash.onData(() => window.desenhaOrigens()); } catch (e) { /* sem onData */ } }
  window.desenhaOrigens();
})();
