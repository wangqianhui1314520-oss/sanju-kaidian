/* 可信溯源页：原话、商品逐项核对、红线记录、可信戳 */
(function () {
  'use strict';
  var S = window.Santou, esc = S.esc;
  var $ = function (id) { return document.getElementById(id); };
  var sid = (location.pathname.match(/^\/s\/([a-z0-9-]+)/) || [])[1];
  $('tBack').href = '/s/' + sid;

  function render(t) {
    $('trace').setAttribute('aria-busy', 'false');
    $('tName').textContent = t.shopName + ' · 可信溯源';
    document.title = t.shopName + ' · 可信溯源';
    var v = t.verified;
    var src = t.source || {}, byAI = src.source === 'ai' && src.model;
    var how = byAI ? '云端 AI 整理（' + esc(src.model) + '）＋原话核对' : '规则整理＋原话核对';
    $('tBadge').innerHTML = v ? '<span class="trust-badge">' + S.ICON.shield + '已核对</span>' : '<span class="chip warn">未上线核对</span>';
    var html = '';
    if (v) {
      html += '<div class="trace-card"><h2>可信戳</h2><p class="trace-ok">' + S.ICON.check + ' 摊主已确认上线' +
        (v.by === 'admin' ? '，运营方已复核' : '') + '</p><p class="muted small">核对时间：' + esc(S.fmtWhen(v.at)) +
        ' · 整理方式：' + how + '</p></div>';
    }
    html += '<div class="trace-card"><h2>摊主原话</h2>';
    (t.sentences || []).filter(Boolean).forEach(function (s, i) {
      html += '<div class="trace-quote">第' + (i + 1) + '句：' + esc(s) + '</div>';
    });
    html += '</div>';
    html += '<div class="trace-card"><h2>商品逐项核对</h2>';
    (t.products || []).forEach(function (p) {
      html += '<div class="my-10"><b>' + esc(p.name) + '</b>' + (p.price != null ? ' <span class="price">¥' + S.num(p.price) + '</span>' : '') +
        '<div class="trace-quote">原话：' + esc(p.quote || '（摊主后来补充）') + '</div></div>';
    });
    html += '</div>';
    var log = t.redlineLog || {}, issues = log.issues || [], blocks = log.blocks || [];
    html += '<div class="trace-card"><h2>红线自检记录</h2>';
    if (!issues.length && !blocks.length) {
      html += '<p class="trace-ok">' + S.ICON.check + ' 未发现夸大说法，商品和价格都对得上原话。</p>';
    } else {
      issues.forEach(function (i) {
        html += '<p class="' + (i.level === 'warn' ? 'trace-warn' : 'trace-ok') + '">' + (i.level === 'warn' ? '待确认：' : '已处理：') + esc(i.text) + '</p>';
      });
      blocks.forEach(function (b) { html += '<p class="trace-block">拦截：' + esc(b.text) + '</p>'; });
    }
    html += '<p class="muted small mt-10">“最、第一、绝对、100%、秒杀”等绝对化或夸大说法不会出现在店铺页；原话没提到的背书词和数字也会被拦下。</p></div>';

    var cfg = t.models || {};
    html += '<div class="trace-card"><h2>AI 使用说明</h2>' +
      '<p class="muted small">店铺文字整理：' + (byAI ? esc(src.model) : '未调用云端模型（规则整理）') + '</p>' +
      '<p class="muted small">店招与商品配图：' + (t.artModel ? esc(t.artModel) + '（示意插画，以摊位实物为准）' : '未使用 AI 配图') + '</p>' +
      '<p class="muted small">店铺智能体问答：' + (cfg.configured && cfg.chat ? esc(cfg.chat) + '，只按摊主原话回答' : '规则回答（未配置云端模型）') + '</p>' +
      '<p class="muted small">本机当前配置的模型：文字 ' + (cfg.chat ? esc(cfg.chat) : '未配置') +
      '；配图 ' + (cfg.image ? esc(cfg.image) : '未配置') + '。</p></div>';
    $('tBody').innerHTML = html;
  }

  S.api('/api/shop/' + sid + '/trace').then(render).catch(function () {
    $('trace').setAttribute('aria-busy', 'false');
    $('tBody').innerHTML = '<div class="trace-card"><p class="muted">没有找到这家店的溯源记录，可能还没上线。</p></div>';
  });
})();