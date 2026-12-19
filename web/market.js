/* 市集总览：所有已上线的小摊 */
(function () {
  'use strict';
  var S = window.Santou, esc = S.esc, $ = function (id) { return document.getElementById(id); };
  var all = [], filter = '全部';

  function card(s) {
    var pic = s.banner ? '<img src="' + S.img(s.banner) + '" alt="" loading="lazy">' : esc((s.top[0] || {}).emoji || '🛍️');
    var goods = s.top.map(function (p) {
      return '<span>' + esc(p.name) + (p.price != null ? ' <b>¥' + S.num(p.price) + (p.priceNote || '') + '</b>' : '') + '</span>';
    }).join('');
    return '<a class="stall theme-' + esc(s.theme) + '" href="/s/' + esc(s.id) + '">' +
      '<div class="stall-top">' + pic + '<span class="open' + (s.open.open ? ' on' : '') + '"><span class="dot"></span>' +
      esc(s.open.open ? '营业中' : (s.open.open === false ? '已收摊' : '时间问摊主')) + '</span><span class="cat">' + esc(s.category) + '</span></div>' +
      '<div class="stall-body"><h2>' + esc(s.shopName) + '</h2><p class="who">' + esc([s.owner ? '摊主 ' + s.owner : '', s.hoursText].filter(Boolean).join(' · ')) + '</p>' +
      '<p class="intro">' + esc(s.intro) + '</p><div class="goods">' + goods + '</div></div></a>';
  }

  function draw() {
    var list = all.filter(function (s) {
      return filter === '全部' || (filter === '营业中' ? s.open.open : s.category === filter);
    });
    $('grid').innerHTML = list.map(card).join('') || '<p class="empty">这个分类暂时没有小摊。</p>';
    Array.prototype.forEach.call($('filters').children, function (b) { b.classList.toggle('on', b.textContent === filter); });
  }

  S.api('/api/market').then(function (d) {
    all = d.shops;
    var cats = [];
    all.forEach(function (s) { if (cats.indexOf(s.category) < 0) cats.push(s.category); });
    $('filters').innerHTML = ['全部', '营业中'].concat(cats).map(function (c) { return '<button type="button">' + esc(c) + '</button>'; }).join('');
    var openN = all.filter(function (s) { return s.open.open; }).length;
    $('counts').innerHTML = '<span><b>' + all.length + '</b>家小摊</span><span><b>' + openN + '</b>家正在营业</span><span><b>' +
      all.reduce(function (n, s) { return n + s.count; }, 0) + '</b>件在售</span>';
    $('marketUrl').textContent = d.shareUrl;
    try { S.drawQR($('marketQR'), d.shareUrl, 300); } catch (e) { /* 忽略 */ }
    draw();
  });
  $('filters').addEventListener('click', function (e) {
    if (e.target.tagName === 'BUTTON') { filter = e.target.textContent; draw(); }
  });
  $('copyMarket').addEventListener('click', function () { S.copy($('marketUrl').textContent); });
})();
