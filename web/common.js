/* 三句开店 · 公共脚本：接口、转义、价格、二维码、摊位码海报 */
(function () {
  'use strict';
  var S = window.Santou = {};

  /* 前后端分离：前端是纯静态页面，可单独部署；把 window.SANTOU_API_BASE 指向后端地址即可（默认同源） */
  S.base = function () { return String(window.SANTOU_API_BASE || '').replace(/\/+$/, ''); };

  S.api = function (path, body) {
    var cross = !!S.base();
    var opt = body === undefined ? { headers: {}, credentials: cross ? 'include' : 'same-origin' } : {
      method: 'POST', credentials: cross ? 'include' : 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Santou': '1' }, body: JSON.stringify(body)
    };
    return fetch(S.base() + path, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) { var e = new Error(data.error || ('请求失败 ' + r.status)); e.data = data; e.status = r.status; throw e; }
        return data;
      });
    });
  };

  /* 浅色/深色主题：theme-init.js 已按「手动 > 系统」在 <html> 上写好 data-theme，这里负责切换与按钮同步 */
  S.theme = {
    KEY: 'santou_theme',
    get: function () { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; },
    set: function (t, remember) {
      t = t === 'dark' ? 'dark' : 'light';
      var root = document.documentElement;
      root.setAttribute('data-theme', t);
      root.setAttribute('data-theme-src', remember ? 'user' : 'system');
      try {
        if (remember) localStorage.setItem(S.theme.KEY, t); else localStorage.removeItem(S.theme.KEY);
      } catch (e) { /* 隐私模式下存不了就算了，本次会话内仍然生效 */ }
      S.theme.sync();
      try { window.dispatchEvent(new CustomEvent('santou:theme', { detail: { theme: t } })); } catch (e) { /* 老浏览器忽略 */ }
    },
    toggle: function () { S.theme.set(S.theme.get() === 'dark' ? 'light' : 'dark', true); },
    sync: function () {
      var dark = S.theme.get() === 'dark';
      Array.prototype.forEach.call(document.querySelectorAll('[data-theme-toggle]'), function (b) {
        b.textContent = dark ? '切换浅色' : '切换深色';
        b.setAttribute('aria-pressed', dark ? 'true' : 'false');
        b.title = dark ? '现在是深色，点一下换成浅色' : '现在是浅色，点一下换成深色';
      });
    }
  };
  document.addEventListener('DOMContentLoaded', function () {
    S.theme.sync();
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-toggle]'), function (b) {
      b.addEventListener('click', S.theme.toggle);
    });
    /* 没手动选过时，跟着系统偏好变 */
    try {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var onChange = function () {
        if (document.documentElement.getAttribute('data-theme-src') !== 'user') {
          S.theme.set(mq.matches ? 'dark' : 'light', false);
        }
      };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
      else if (mq.addListener) mq.addListener(onChange);
    } catch (e) { /* 不支持就算了 */ }
  });

  S.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  S.num = function (v) { return v == null ? '' : (Math.round(v * 100) / 100).toString(); };

  S.priceHtml = function (p) {
    if (p.price == null) return '<span class="price">价格面议</span>';
    return '<span class="price">¥' + S.num(p.price) + (p.unit ? '<small>/' + S.esc(p.unit) + '</small>' : '') +
      (p.priceNote ? '<small>' + S.esc(p.priceNote) + '</small>' : '') + '</span>';
  };
  S.priceText = function (p) {
    if (p.price == null) return '价格面议';
    return '¥' + S.num(p.price) + (p.unit ? '/' + p.unit : '') + (p.priceNote || '');
  };

  S.fmtSec = function (s) {
    s = Math.max(0, Math.round(s));
    var m = Math.floor(s / 60), r = s % 60;
    return m ? (m + ' 分 ' + (r < 10 ? '0' : '') + r + ' 秒') : (r + ' 秒');
  };
  S.clock = function (ms) {
    var s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60), r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  };

  S.toast = function (msg, bad) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(S._tt);
    S._tt = setTimeout(function () { t.className = 'toast' + (bad ? ' bad' : ''); }, 2600);
  };

  S.copy = function (text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { S.toast('链接已复制'); });
    }
    var ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); S.toast('链接已复制'); } catch (e) { S.toast('复制失败，请手动复制', true); }
    document.body.removeChild(ta);
    return Promise.resolve();
  };

  S.img = function (name) { return name ? S.base() + '/img/' + encodeURIComponent(name) : ''; };

  S.THEME = {
    amber: ['#d4500f', '#f2a516', '#fff3e3'], teal: ['#0d7a87', '#3fb7b0', '#e4f6f5'],
    green: ['#2f8a3e', '#8cc63f', '#ecf8e6'], indigo: ['#3b55c9', '#7d93f2', '#edf0ff'],
    rose: ['#c2285e', '#f2759e', '#fff0f5'], slate: ['#4f5b66', '#8fa0ad', '#f0f3f5']
  };
  S.applyTheme = function (el, theme) {
    Object.keys(S.THEME).forEach(function (k) { el.classList.remove('theme-' + k); });
    el.classList.add('theme-' + (S.THEME[theme] ? theme : 'slate'));
  };

  /* 二维码：画在 canvas 上，四周留 4 格白边 */
  S.drawQR = function (canvas, text, size, dark) {
    var qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    var n = qr.getModuleCount(), quiet = 4, cell = Math.floor(size / (n + quiet * 2));
    var real = cell * (n + quiet * 2);
    canvas.width = real; canvas.height = real;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, real, real);
    ctx.fillStyle = dark || '#1d1410';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
    }
    return canvas;
  };

  function wrap(ctx, text, maxWidth, maxLines) {
    var lines = [], line = '';
    for (var i = 0; i < text.length; i++) {
      var test = line + text[i];
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line); line = text[i];
        if (lines.length === maxLines) break;
      } else { line = test; }
    }
    if (lines.length < maxLines && line) lines.push(line);
    if (lines.length === maxLines && lines.join('').length < text.length) {
      var last = lines[maxLines - 1];
      while (last && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
      lines[maxLines - 1] = last + '…';
    }
    return lines;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /* 摊位码海报：1080×1520，可打印贴在摊位上 */
  S.poster = function (shop, url) {
    var W = 1080, H = 1520, col = S.THEME[shop.theme] || S.THEME.slate;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d'), font = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
    ctx.fillStyle = '#fff9f2'; ctx.fillRect(0, 0, W, H);
    var g = ctx.createLinearGradient(0, 0, W, 640);
    g.addColorStop(0, col[0]); g.addColorStop(1, col[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, 640);
    ctx.globalAlpha = .12; ctx.fillStyle = '#fff';
    for (var i = 0; i < 9; i++) { ctx.beginPath(); ctx.arc(80 + i * 130, 640, 70, Math.PI, 0); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = '600 34px ' + font; ctx.textBaseline = 'top';
    ctx.fillText('黎黄陂路 OPC 市集', 80, 72);
    ctx.fillStyle = '#fff'; ctx.font = '800 96px ' + font;
    wrap(ctx, shop.shopName, W - 160, 1).forEach(function (l) { ctx.fillText(l, 80, 128); });
    ctx.font = '500 40px ' + font; ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.fillText((shop.owner ? '摊主 · ' + shop.owner + '　' : '') + shop.category, 80, 250);
    ctx.font = '400 34px ' + font;
    wrap(ctx, shop.intro || '', W - 160, 2).forEach(function (l, k) { ctx.fillText(l, 80, 318 + k * 50); });
    var qs = 600, qx = (W - qs) / 2, qy = 470;
    ctx.save(); ctx.shadowColor = 'rgba(60,30,10,.18)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12;
    ctx.fillStyle = '#fff'; roundRect(ctx, qx - 30, qy - 30, qs + 60, qs + 60, 36); ctx.fill(); ctx.restore();
    var q = S.drawQR(document.createElement('canvas'), url, qs, '#1d1410');
    ctx.drawImage(q, qx, qy, qs, qs);
    ctx.fillStyle = col[0]; ctx.font = '800 52px ' + font; ctx.textAlign = 'center';
    ctx.fillText('扫码看店 · 问问店铺', W / 2, qy + qs + 70);
    ctx.fillStyle = '#5a4738'; ctx.font = '500 34px ' + font;
    var y = qy + qs + 150;
    if (shop.hoursText) { ctx.fillText('出摊　' + shop.hoursText, W / 2, y); y += 54; }
    var top = (shop.products || []).slice(0, 3).map(function (p) { return p.name + ' ' + S.priceText(p); }).join('　');
    if (top) { wrap(ctx, top, W - 140, 2).forEach(function (l) { ctx.fillText(l, W / 2, y); y += 50; }); }
    ctx.fillStyle = '#8b7768'; ctx.font = '400 28px ' + font;
    ctx.fillText('三句开店 · 摊主说三句话开的店　' + (shop.payment && shop.payment.length ? '支持' + shop.payment.join('、') : ''), W / 2, H - 70);
    return new Promise(function (res) { cv.toBlob(function (b) { res(b); }, 'image/png'); });
  };

  S.download = function (blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  };

  S.ICON = {
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    pay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7z"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>'
  };
})();
