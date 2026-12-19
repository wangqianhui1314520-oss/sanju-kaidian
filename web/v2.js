/* 三句开店 v2 · 公共助手：可信徽章、日历、留货、集章、装修、登录 */
(function () {
  'use strict';
  var S = window.Santou = window.Santou || {};
  Object.assign(S.ICON, {
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 9h18M8 3v4M16 3v4"/></svg>',
    ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M13 6v12"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4"/><path d="M5 12v8h14v-8M12 8v12M12 8s-1.5-4-4-4-2.5 4 4 4zM12 8s1.5-4 4-4 2.5 4-4 4z"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
    brush: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.06 11.9l8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08M7 14c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 1.96 4 1.96 2.2 0 4-1.8 4-4.04a3 3 0 0 0-3-3z"/></svg>'
  });

  S.fmtWhen = function (v) {
    if (!v) return '';
    var d = new Date(typeof v === 'number' ? v : String(v).replace(' ', 'T'));
    if (isNaN(d)) return String(v);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  /* 顾客集章码：本机随机生成并记住，摊主凭码确认，避免自己刷章 */
  S.stampCode = function () {
    var c = localStorage.getItem('santou_stamp_code');
    if (!c) {
      c = String(Math.floor(1000 + Math.random() * 9000));
      localStorage.setItem('santou_stamp_code', c);
    }
    return c;
  };

  S.BLOCK_LABEL = { hero: '店招', facts: '介绍与出摊信息', products: '在售商品', ask: '问问店铺',
    share: '扫码分享', said: '摊主原话', text: '自定义文字', booking: '留货预订', stamp: '熟客集章' };

  /* 登录态（远程摊主/运营方）；本机免登录 */
  S.me = function () { return S.api('/api/auth/me'); };
  S.login = function (phone, password) { return S.api('/api/auth/login', { phone: phone, password: password }); };
  S.logout = function () { return S.api('/api/auth/logout', {}); };
})();