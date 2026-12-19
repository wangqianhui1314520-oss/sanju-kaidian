/* 店铺页：顾客看店、问店铺智能体、扫码分享 */
(function () {
  'use strict';
  var S = window.Santou, esc = S.esc;
  var $ = function (id) { return document.getElementById(id); };
  var m = location.pathname.match(/^\/s\/([a-z0-9-]+)/);
  var sid = m && m[1];
  var preview = /[?&]preview=1/.test(location.search);
  var shop = null, busy = false;

  $('sendBtn').innerHTML = S.ICON.send;

  function load() {
    return S.api('/api/shop/' + sid + (preview ? '?preview=1' : '')).then(render).catch(function () {
      $('shop').innerHTML = '<div class="missing"><h1>没有找到这家小店</h1><p class="muted">可能还没上线，或者摊主已经收摊下线了。</p>' +
        '<p><a class="btn" href="/market">逛逛黎黄陂路 OPC 市集</a></p></div>';
    });
  }

  function card(p, wide) {
    var pic = p.image
      ? '<img src="' + S.img(p.image) + '" alt="' + esc(p.name) + (p.imageAI ? '（AI 示意图）' : '') + '" loading="lazy">' +
        (p.imageAI ? '<span class="ai-tag">AI 示意图</span>' : '')
      : '<span class="emoji" aria-hidden="true">' + esc(p.emoji || '🛍️') + '</span>';
    return '<article class="card' + (wide ? ' wide' : '') + '"><div class="pic">' + pic + '</div><div class="body">' +
      '<h3>' + esc(p.name) + '</h3>' + S.priceHtml(p) +
      (p.deal ? '<span class="deal">' + esc(p.deal) + '</span>' : '') +
      (p.desc ? '<p class="desc">' + esc(p.desc) + '</p>' : '') + '</div></article>';
  }

  function render(s) {
    shop = s;
    document.title = s.shopName + ' · 黎黄陂路 OPC 市集';
    S.applyTheme(document.body, s.theme);
    $('shop').setAttribute('aria-busy', 'false');
    var hero = $('hero');
    if (s.banner) {
      $('heroArt').style.backgroundImage = 'url("' + S.img(s.banner) + '")';
      hero.classList.add('has-art');
      $('bannerTag').classList.toggle('hidden', !s.bannerAI);
    } else {
      $('heroArt').style.backgroundImage = '';
      hero.classList.remove('has-art');
      $('bannerTag').classList.add('hidden');
    }
    $('cat').textContent = s.category;
    $('name').textContent = s.shopName;
    $('owner').textContent = s.owner ? '摊主 · ' + s.owner : '';
    $('sampleTag').classList.toggle('hidden', !s.sample);
    $('draftTag').classList.toggle('hidden', s.status === 'online');
    $('intro').textContent = s.intro || '';
    var st = $('status');
    if (s.open && s.open.open !== null) {
      st.className = 'status' + (s.open.open ? ' open' : '');
      st.innerHTML = '<span class="dot"></span>' + esc(s.open.text);
    } else { st.className = 'status hidden'; }

    var facts = [];
    facts.push('<li>' + S.ICON.pin + '<span><b>' + esc(s.stall || '黎黄陂路 OPC 市集') + '</b></span></li>');
    if (s.hoursText) facts.push('<li>' + S.ICON.clock + '<span>' + esc(s.hoursText) + '</span></li>');
    if (s.payment && s.payment.length) {
      facts.push('<li>' + S.ICON.pay + '<span class="pays">' + s.payment.map(function (p) { return '<span class="pay">' + esc(p) + '</span>'; }).join('') + '</span></li>');
    }
    (s.notes || []).forEach(function (n) { facts.push('<li>' + S.ICON.info + '<span>' + esc(n) + '</span></li>'); });
    $('facts').innerHTML = facts.join('');

    var prods = s.products || [];
    $('goodsCount').textContent = prods.length + ' 件';
    $('cards').innerHTML = prods.map(function (p, i) { return card(p, prods.length % 2 === 1 && i === 0); }).join('');
    $('aiNote').classList.toggle('hidden', !(s.bannerAI || prods.some(function (p) { return p.imageAI; })));

    var qs = [];
    (s.faq || []).forEach(function (f) { if (qs.length < 4) qs.push(f.q); });
    ['现在开着吗？', '可以怎么付款？'].forEach(function (q) { if (qs.length < 5 && qs.indexOf(q) < 0) qs.push(q); });
    $('chips').innerHTML = qs.map(function (q) { return '<button type="button">' + esc(q) + '</button>'; }).join('');

    $('sentences').innerHTML = (s.sentences || []).filter(Boolean).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
    $('said').classList.toggle('hidden', !(s.sentences || []).filter(Boolean).length);
    var ai = s.aiInfo || {}, aiParts = [];
    if (ai.source === 'ai' && ai.text) aiParts.push('文字由 ' + ai.text + ' 整理');
    if (ai.image) aiParts.push('配图由 ' + ai.image + ' 生成（示意插画）');
    $('aiLine').textContent = aiParts.length ? '本页 AI 使用：' + aiParts.join('；') + '。' : '本页未使用云端 AI 模型，由规则整理。';
    enhance(s);
    applyLayout(s);
    $('shareUrl').textContent = s.shareUrl;
    try { S.drawQR($('qr'), s.shareUrl, 300); } catch (e) { /* 二维码库没加载到时不影响看店 */ }
    if (!preview && !render.viewed) {
      render.viewed = true;
      S.api('/api/shop/' + sid + '/view', {}).catch(function () {});
    }
  }

  function enhance(s) {
    var badge = $('trustBadge');
    if (s.verified) {
      badge.classList.remove('hidden');
      badge.href = '/s/' + sid + '/trace';
      badge.innerHTML = S.ICON.shield + '已核对 · 看溯源';
    } else { badge.classList.add('hidden'); }
    $('traceLink').href = '/s/' + sid + '/trace';
    $('calLink').href = '/s/' + sid + '/calendar.ics';
    if (s.marketName) { $('marketLink').textContent = s.marketName; document.title = s.shopName + ' · ' + s.marketName; }
    if ((s.products || []).length) {
      $('rvProduct').innerHTML = s.products.map(function (p) { return '<option>' + esc(p.name) + '</option>'; }).join('');
    }
    if ((s.modules || {}).stamp !== false) {
      $('stampReward').textContent = '集满 ' + (s.stampReward || 6) + ' 章有小礼';
      if (s.status === 'online') {
        $('stampCode').textContent = S.stampCode();
        loadStamp();
      } else {
        $('stampCode').textContent = '上线后生成';
      }
    }
  }

  function loadStamp() {
    S.api('/api/shop/' + sid + '/stamp', { code: S.stampCode() }).then(function (c) {
      var n = c.reward || 6, html = '';
      for (var i = 0; i < n; i++) html += '<span class="' + (i < c.count ? 'on' : '') + '">' + (i < c.count ? '✓' : '') + '</span>';
      $('stampDots').innerHTML = html;
    }).catch(function () {});
  }

  function applyLayout(s) {
    var layout = s.layout || [], mods = s.modules || {}, shopEl = $('shop'), foot = shopEl.querySelector('.foot');
    shopEl.querySelectorAll('.text-block').forEach(function (n) { n.remove(); });
    var present = {};
    layout.forEach(function (b) {
      var node;
      if (b.type === 'text') {
        node = document.createElement('section');
        node.className = 'text-block'; node.setAttribute('data-block', 'text');
        node.textContent = b.text || '';
      } else { node = shopEl.querySelector('[data-block="' + b.type + '"]'); }
      if (!node) return;
      present[b.type] = true;
      var off = (b.type === 'booking' && mods.booking === false) || (b.type === 'stamp' && mods.stamp === false);
      node.classList.toggle('hidden', off);
      shopEl.insertBefore(node, foot);
    });
    shopEl.querySelectorAll('[data-block]').forEach(function (n) {
      if (!present[n.getAttribute('data-block')]) n.classList.add('hidden');
    });
  }

  function bubble(cls, html) {
    var d = document.createElement('div');
    d.className = 'msg ' + cls;
    d.innerHTML = html;
    $('chat').appendChild(d);
    d.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return d;
  }

  function ask(q) {
    q = (q || '').trim();
    if (!q || busy || !shop) return;
    busy = true;
    $('sendBtn').disabled = true;
    bubble('me', esc(q));
    var wait = bubble('bot typing', '<span class="spinner"></span> 正在看摊主怎么说的…');
    S.api('/api/shop/' + sid + '/ask', { q: q }).then(function (r) {
      wait.className = 'msg bot' + (r.known ? '' : ' unknown');
      var meta = r.known ? (r.source === 'ai' ? '店铺智能体 · 按摊主原话回答' : '店铺智能体 · 按摊主原话（规则）')
        : '摊主没提到这个，问题已转告摊主';
      wait.innerHTML = esc(r.answer) + '<span class="meta">' + meta + '</span>';
    }).catch(function (e) {
      wait.className = 'msg bot unknown';
      wait.innerHTML = esc(e.message || '网络不太好，稍后再问') + '<span class="meta">没有发送成功</span>';
    }).then(function () {
      busy = false;
      $('sendBtn').disabled = false;
    });
  }

  $('askForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var q = $('q').value;
    $('q').value = '';
    ask(q);
  });
  $('chips').addEventListener('click', function (e) {
    if (e.target.tagName === 'BUTTON') ask(e.target.textContent);
  });
  $('copyLink').addEventListener('click', function () { if (shop) S.copy(shop.shareUrl); });
  $('savePoster').addEventListener('click', function () {
    if (!shop) return;
    S.poster(shop, shop.shareUrl).then(function (b) { S.download(b, '摊位码_' + shop.shopName + '.png'); });
  });
  $('subBtn').addEventListener('click', function () {
    var c = $('subContact').value.trim();
    S.api('/api/shop/' + sid + '/subscribe', { contact: c }).then(function () {
      S.toast(c ? '已订阅，出摊会提醒你' : '已记下，出摊动态见店铺页');
      $('subContact').value = '';
    }).catch(function (e) { S.toast(e.message, true); });
  });
  $('reserveForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var body = { product: $('rvProduct').value, qty: +$('rvQty').value || 1,
      pickup: $('rvPickup').value.trim(), contact: $('rvContact').value.trim() };
    $('rvBtn').disabled = true;
    S.api('/api/shop/' + sid + '/reserve', body).then(function () {
      $('rvStatus').className = 'gen-status'; $('rvStatus').textContent = '已留货！到摊位报联系方式取货付款。';
      $('reserveForm').reset();
    }).catch(function (e) { $('rvStatus').className = 'gen-status bad'; $('rvStatus').textContent = e.message; })
      .then(function () { $('rvBtn').disabled = false; });
  });
  window.addEventListener('message', function (e) {
    if (e.origin === location.origin && e.data === 'reload') load();
  });
  window.SantouShop = { ask: ask, reload: load };
  load();
})();
