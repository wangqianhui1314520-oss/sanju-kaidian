/* 运营方管理台：总览、店铺审核、摊主邀请、市集设置 */
(function () {
  'use strict';
  var S = window.Santou, esc = S.esc;
  var $ = function (id) { return document.getElementById(id); };
  var STATUS = { online: '在线', draft: '草稿', offline: '已下线' };

  function boot() {
    S.me().then(function (me) {
      if (me.role === 'guest') {
        $('loginBox').classList.remove('hidden');
        $('console').classList.add('hidden');
      } else {
        $('loginBox').classList.add('hidden');
        $('console').classList.remove('hidden');
        $('whoChip').textContent = (me.role === 'local' ? '本机管理' : me.name) + ' · 运营方';
        loadAll();
      }
    });
  }

  function loadAll() {
    S.api('/api/admin/overview').then(renderOverview).catch(function (e) { S.toast(e.message, true); });
    S.api('/api/admin/owners').then(renderOwners).catch(function () {});
    S.api('/api/admin/markets').then(renderMarkets).catch(function () {});
  }

  function renderOverview(d) {
    var s = d.shops;
    $('statGrid').innerHTML =
      stat(s.total, '店铺总数') + stat(s.online, '在线') + stat(s.draft, '草稿') + stat(s.offline, '已下线') +
      stat(d.views, '总浏览') + stat(d.questions, '总提问') + stat(d.owners.length, '摊主数');
    var max = Math.max.apply(null, d.unansweredClusters.map(function (c) { return c.count; }).concat([1]));
    $('clusters').innerHTML = d.unansweredClusters.length ? d.unansweredClusters.map(function (c) {
      return '<div class="cluster-row"><span class="c-label">' + esc(c.label) + '</span>' +
        '<span class="c-bar" data-w="' + Math.round(c.count / max * 160) + '"></span>' +
        '<b>' + c.count + '</b><span class="c-eg">' + c.examples.map(esc).join(' ／ ') + '</span></div>';
    }).join('') : '<p class="muted small">还没有未答问题。顾客问到店主没提到的，会自动聚到这里。</p>';
    $('clusters').querySelectorAll('.c-bar').forEach(function (el) { el.style.width = el.dataset.w + 'px'; });
    $('shopRows').innerHTML = d.shopList.map(function (x) {
      return '<tr><td data-label="店铺"><a href="/s/' + x.id + (x.status === 'online' ? '' : '?preview=1') + '" target="_blank" rel="noopener">' + esc(x.shopName) + '</a>' +
        (x.sample ? ' <span class="chip">样例</span>' : '') + '</td><td data-label="摊主">' + esc(x.owner || '—') + '</td>' +
        '<td data-label="状态"><span class="chip ' + (x.status === 'online' ? 'ok' : x.status === 'offline' ? 'bad' : 'warn') + '">' + (STATUS[x.status] || x.status) + '</span></td>' +
        '<td data-label="可信">' + (x.verified ? '<span class="trace-ok">已核对</span>' : '<span class="muted">—</span>') + '</td><td data-label="浏览">' + x.views + '</td>' +
        '<td data-label="操作"><a class="btn small" href="/s/' + x.id + '/trace" target="_blank" rel="noopener">溯源</a> ' +
        (x.status !== 'online' ? '<button class="btn small" data-act="approve" data-id="' + x.id + '">复核上线</button> ' : '') +
        (x.status === 'online' ? '<button class="btn small danger" data-act="offline" data-id="' + x.id + '">强制下线</button>' : '') + '</td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted">还没有店铺</td></tr>';
  }
  function stat(n, label) { return '<div class="stat"><b>' + n + '</b><span>' + label + '</span></div>'; }

  function renderOwners(d) {
    $('ownerList').innerHTML = d.owners.length ? '<table class="admin-table"><thead><tr><th>称呼</th><th>手机号</th><th>入驻时间</th><th></th></tr></thead><tbody>' +
      d.owners.map(function (o) {
        return '<tr><td data-label="称呼">' + esc(o.name) + '</td><td data-label="手机号">' + esc(o.phone) + '</td><td data-label="入驻时间">' + esc(S.fmtWhen(o.createdAt)) + '</td>' +
          '<td data-label="操作"><button class="btn small danger" data-owner="' + o.id + '">移除</button></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted small">还没有摊主，用下面的表单邀请入驻。</p>';
  }

  function renderMarkets(d) {
    $('marketList').innerHTML = d.markets.map(function (m) {
      return '<div class="decor-sec mb-10"><b>' + esc(m.name) + '</b> <span class="muted small">' + esc(m.place || '') + '</span>' +
        '<div class="toggle-line mt-8">' +
        '<label><input type="checkbox" data-mk="' + m.id + '" data-mod="booking"' + (m.modules.booking ? ' checked' : '') + '> 开放留货</label>' +
        '<label><input type="checkbox" data-mk="' + m.id + '" data-mod="stamp"' + (m.modules.stamp ? ' checked' : '') + '> 开放集章</label>' +
        '</div></div>';
    }).join('');
  }

  /* 事件 */
  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    S.login($('lgPhone').value.trim(), $('lgPass').value).then(function () {
      $('lgStatus').className = 'gen-status hidden'; boot();
    }).catch(function (err) { $('lgStatus').className = 'gen-status bad'; $('lgStatus').textContent = err.message; });
  });
  $('logoutBtn').addEventListener('click', function () { S.logout().then(boot); });

  $('shopRows').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]'); if (!b) return;
    S.api('/api/admin/shop/' + b.dataset.id + '/' + b.dataset.act, {}).then(function () {
      S.toast(b.dataset.act === 'approve' ? '已复核上线' : '已强制下线'); loadAll();
    }).catch(function (err) { S.toast(err.message, true); });
  });

  $('inviteForm').addEventListener('submit', function (e) {
    e.preventDefault();
    S.api('/api/admin/owners', { name: $('ivName').value.trim(), phone: $('ivPhone').value.trim() }).then(function (o) {
      $('ivResult').innerHTML = '已邀请 <b>' + esc(o.name) + '</b>（账号 ' + esc(o.phone) + '），初始密码：<b>' + esc(o.password) + '</b> —— 请当面告知摊主，仅显示这一次。';
      $('ivName').value = ''; $('ivPhone').value = ''; renderOwnersRefresh();
    }).catch(function (err) { S.toast(err.message, true); });
  });
  function renderOwnersRefresh() { S.api('/api/admin/owners').then(renderOwners); }

  $('ownerList').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-owner]'); if (!b) return;
    if (!window.confirm('移除该摊主账号？其店铺仍保留，由运营方代管。')) return;
    S.api('/api/admin/owners/' + b.dataset.owner, {}).then(function () { S.toast('已移除'); renderOwnersRefresh(); });
  });

  $('marketList').addEventListener('change', function (e) {
    var c = e.target; if (!c.dataset.mk) return;
    var mk = c.dataset.mk, mods = {};
    document.querySelectorAll('input[data-mk="' + mk + '"]').forEach(function (x) { mods[x.dataset.mod] = x.checked; });
    S.api('/api/admin/market/' + mk, { modules: mods }).then(function () { S.toast('市集设置已更新'); })
      .catch(function (err) { S.toast(err.message, true); });
  });

  $('marketForm').addEventListener('submit', function (e) {
    e.preventDefault();
    S.api('/api/admin/markets', { name: $('mkName').value.trim(), place: $('mkPlace').value.trim() }).then(function () {
      S.toast('已新建市集'); $('mkName').value = ''; $('mkPlace').value = '';
      S.api('/api/admin/markets').then(renderMarkets);
    }).catch(function (err) { S.toast(err.message, true); });
  });

  boot();
})();