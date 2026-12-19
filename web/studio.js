/* 摊主开店台：说三句话 → 核对 → 上线 */
(function () {
  'use strict';
  const S = window.Santou, esc = S.esc;
  const $ = (id) => document.getElementById(id);
  const DAYS = '一二三四五六日';
  const SAMPLE_NAMES = { 'laozhou-tanghua': '老周糖画', 'zhuanjiao-coffee': '转角手冲', 'xiaoman-hanxiu': '小满汉绣',
    'afang-duorou': '阿芳多肉', 'laojie-postcard': '老街明信片' };
  const state = { status: null, shop: null, startedAt: null, timerId: null, saveTimer: null, editing: false };

  /* ---------- 顶部与切换 ---------- */
  function loadStatus() {
    return S.api('/api/status').then((st) => {
      state.status = st;
      const chip = $('aiChip');
      if (st.ai.configured) {
        chip.className = 'ai-chip ok';
        $('aiText').textContent = '云端 AI · ' + st.ai.model;
      } else {
        chip.className = 'ai-chip off';
        $('aiText').textContent = st.ai.disabled ? '已关闭云端 AI · 只用规则' : '未配置云端 AI · 只用规则';
        $('useAI').checked = false;
      }
    });
  }
  document.querySelectorAll('.tab[data-view]').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
  function showView(v) {
    document.querySelectorAll('.tab[data-view]').forEach((t) => t.classList.toggle('on', t.dataset.view === v));
    $('viewOpen').classList.toggle('hidden', v !== 'open');
    $('viewMine').classList.toggle('hidden', v !== 'mine');
    $('viewDecor').classList.toggle('hidden', v !== 'decor');
    if (v === 'mine') loadMine();
  }

  /* ---------- 开店计时 ---------- */
  function tick() { $('timerVal').textContent = S.clock(Date.now() - state.startedAt); }
  function startTimer() {
    if (state.startedAt || state.editing) return;
    state.startedAt = Date.now();
    $('timer').className = 'timer';
    state.timerId = setInterval(tick, 500);
    tick();
  }
  function stopTimer(seconds) {
    clearInterval(state.timerId);
    state.timerId = null;
    if (seconds != null) {
      $('timerVal').textContent = S.clock(seconds * 1000);
      $('timer').className = 'timer ok';
    }
  }
  function resetTimer(text) {
    clearInterval(state.timerId);
    state.timerId = null;
    state.startedAt = null;
    $('timerVal').textContent = text || '00:00';
    $('timer').className = 'timer idle';
  }
  ['s0', 's1', 's2'].forEach((id) => $(id).addEventListener('input', startTimer));

  /* ---------- 样例（登录后才取，避免访客触发 403） ---------- */
  function loadDemo() {
    return S.api('/api/demo').then((d) => {
      const items = [{ label: '新摊主 · 陈阿婆米酒', s: d.demo.sentences, cls: 'new' }]
        .concat(d.samples.map((x) => ({ label: SAMPLE_NAMES[x.id] || x.id, s: x.sentences })));
      $('sampleChips').innerHTML = items.map((it, i) =>
        `<button type="button" class="chip ${it.cls || ''}" data-i="${i}">${esc(it.label)}</button>`).join('');
      $('sampleChips').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        items[+b.dataset.i].s.forEach((t, k) => { $('s' + k).value = t; });
        startTimer();
      });
    }).catch(() => {});
  }

  /* ---------- 语音输入（Edge / Chrome） ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  if (SR && window.isSecureContext) {
    document.querySelectorAll('.mic').forEach((b) => {
      b.innerHTML = S.ICON.mic;
      b.classList.remove('hidden');
      b.addEventListener('click', () => listen(b));
    });
  }
  function listen(btn) {
    if (rec) { rec.stop(); return; }
    const ta = $(btn.dataset.for);
    const base = ta.value.replace(/\s+$/, '');
    rec = new SR();
    rec.lang = 'zh-CN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let t = '';
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      ta.value = base + t;
    };
    rec.onend = rec.onerror = () => { btn.classList.remove('rec'); rec = null; };
    btn.classList.add('rec');
    startTimer();
    try { rec.start(); } catch (err) { btn.classList.remove('rec'); rec = null; }
  }

  /* ---------- 步骤 ---------- */
  function setStep(step) {
    const order = ['say', 'check', 'done'], k = order.indexOf(step);
    document.querySelectorAll('#steps li').forEach((li, i) => { li.className = i < k ? 'done' : i === k ? 'on' : ''; });
    $('stepSay').classList.toggle('hidden', step !== 'say');
    $('stepCheck').classList.toggle('hidden', step !== 'check');
    $('stepDone').classList.toggle('hidden', step !== 'done');
  }
  function setStatus(el, html, bad) {
    el.innerHTML = html;
    el.className = 'gen-status' + (bad ? ' bad' : '');
  }

  /* ---------- 生成草稿 ---------- */
  $('btnGen').addEventListener('click', () => {
    const sentences = ['s0', 's1', 's2'].map((id) => $(id).value.trim());
    if (!sentences.some(Boolean)) { S.toast('先说一句话吧', true); $('s0').focus(); return; }
    startTimer();
    const useAI = $('useAI').checked;
    setStatus($('genStatus'), '<span class="spinner"></span>' +
      (useAI ? 'AI 正在读你的三句话、整理店铺（约 5–10 秒）…' : '正在按规则整理…'));
    $('btnGen').disabled = true;
    S.api('/api/draft', { sentences, startedAt: state.startedAt, useAI }).then((shop) => {
      $('genStatus').className = 'gen-status hidden';
      state.editing = false;
      openCheck(shop);
    }).catch((e) => setStatus($('genStatus'), esc(e.message), true))
      .then(() => { $('btnGen').disabled = false; });
  });

  /* ---------- 导入资料：任何格式的文件 → AI 分析开店 ---------- */
  const IMPORT_MAX = 8;
  function readAsBase64(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const s = String(fr.result || '');
        resolve(s.indexOf(',') >= 0 ? s.slice(s.indexOf(',') + 1) : s);
      };
      fr.onerror = () => reject(new Error('读不了这个文件：' + file.name));
      fr.readAsDataURL(file);
    });
  }
  function importFiles(fileList) {
    const files = Array.from(fileList || []).slice(0, IMPORT_MAX);
    if (!files.length) return;
    startTimer();
    const useAI = $('useAI').checked;
    setStatus($('importStatus'), '<span class="spinner"></span>' +
      (useAI ? '正在读文件、让 AI 从资料里整理店铺（约 10–20 秒）…' : '正在按规则读文件、整理店铺…'));
    $('importDrop').classList.add('busy');
    Promise.all(files.map((f) => readAsBase64(f).then((data) => ({ name: f.name, data }))))
      .then((payload) => S.api('/api/import', { files: payload, useAI, startedAt: state.startedAt }))
      .then((shop) => {
        $('importStatus').className = 'gen-status hidden';
        $('importDrop').classList.remove('busy');
        const ss = shop.sentences || [];
        ['s0', 's1', 's2'].forEach((id, i) => { $(id).value = ss[i] || ''; });
        state.editing = false;
        openCheck(shop);
        const imp = shop.import || {};
        S.toast('已从「' + (imp.files || []).map((x) => x.name).join('、') + '」整理出店铺草稿，请核对');
        if (imp.skipped && imp.skipped.length) {
          S.toast('有 ' + imp.skipped.length + ' 个文件没读出来：' + imp.skipped.map((x) => x.name).join('、'), true);
        }
      })
      .catch((e) => {
        $('importDrop').classList.remove('busy');
        setStatus($('importStatus'), esc(e.message), true);
      });
  }
  $('importDrop').addEventListener('click', () => $('importFiles').click());
  $('importDrop').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('importFiles').click(); }
  });
  $('importFiles').addEventListener('change', (e) => { importFiles(e.target.files); e.target.value = ''; });
  ['dragenter', 'dragover'].forEach((ev) => $('importDrop').addEventListener(ev, (e) => {
    e.preventDefault(); $('importDrop').classList.add('over');
  }));
  ['dragleave', 'drop'].forEach((ev) => $('importDrop').addEventListener(ev, (e) => {
    e.preventDefault(); $('importDrop').classList.remove('over');
  }));
  $('importDrop').addEventListener('drop', (e) => { importFiles(e.dataTransfer && e.dataTransfer.files); });

  function openCheck(shop) {
    state.shop = shop;
    setStep('check');
    renderSrc();
    renderRedline();
    renderForm();
    $('confirm').checked = false;
    $('artStatus').className = 'gen-status hidden';
    $('btnPublish').textContent = shop.status === 'online' ? '保存并更新店铺' : '确认上线';
    updatePublish();
    showPreview(shop.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderSrc() {
    const src = state.shop.source || {}, tag = $('srcTag');
    if (src.source === 'ai') {
      tag.className = 'src';
      tag.textContent = (src.import ? 'AI 读文件整理 · ' : 'AI 整理 · ') + src.model + ' · ' + ((src.ms || 0) / 1000).toFixed(1) + ' 秒';
    } else {
      tag.className = 'src rule';
      tag.textContent = src.aiError ? `云端模型${src.aiError}，已用规则整理` : (src.import ? '规则整理（读文件）' : '规则整理');
    }
    const files = (src.files || []).map((f) => f.name).join('、');
    tag.title = files ? '导入的文件：' + files : '';
  }

  function liveWarnings(s) {
    const w = [];
    (s.products || []).forEach((p) => { if (p.price == null) w.push(`「${p.name}」还没价格，在下面填上`); });
    if (!(s.products || []).length) w.push('还没有商品。第二句可以说：“糖画15元一个，龙须酥10元一盒”');
    if (!(s.hours || []).length) w.push('还不知道何时出摊，在下面加一段时间');
    return w;
  }

  function renderRedline() {
    const s = state.shop, blocks = s.blocks || [];
    const fixed = (s.issues || []).filter((i) => i.level === 'fixed');
    const items = blocks.map((b) => `<li class="block">${esc(b.text)}</li>`)
      .concat(fixed.map((i) => `<li>已自动处理：${esc(i.text)}</li>`))
      .concat(liveWarnings(s).map((t) => `<li class="warn">${esc(t)}</li>`));
    const box = $('redline');
    box.className = 'redline' + (blocks.length ? ' blocked' : '');
    box.innerHTML = `<div class="rl-head">${S.ICON.shield}红线自检 · 商品描述不夸大` +
      (blocks.length ? `<span class="chip bad">${blocks.length} 处要改</span>` : '<span class="chip ok">通过</span>') + '</div>' +
      `<ul>${items.length ? items.join('') : '<li>没发现夸大，商品和价格都对得上原话。</li>'}</ul>` +
      '<p class="rl-foot">商品名和价格已逐项核对原话；「最、第一、绝对、100%、秒杀」不会出现在店铺页。</p>';
  }

  /* ---------- 表单 ---------- */
  function segHtml(g) {
    const days = g.days && g.days.length ? g.days : [1, 2, 3, 4, 5, 6, 7];
    return '<div class="seg"><div class="days">' + [1, 2, 3, 4, 5, 6, 7].map((d) => {
      const on = days.indexOf(d) >= 0;
      return `<button type="button" class="day${on ? ' on' : ''}" data-day="${d}" aria-pressed="${on}" aria-label="周${DAYS[d - 1]}">${DAYS[d - 1]}</button>`;
    }).join('') + '</div>' +
      `<input type="time" class="seg-start" value="${esc(g.start)}" aria-label="开始时间"> 到 ` +
      `<input type="time" class="seg-end" value="${esc(g.end)}" aria-label="结束时间">` +
      '<button type="button" class="link-btn danger seg-del">删除</button></div>';
  }
  function prodHtml(p) {
    const thumb = p.image
      ? `<img src="${S.img(p.image)}" alt="">` + (p.imageAI ? '<span class="ai-tag">AI 示意</span>' : '')
      : esc(p.emoji || '🛍️');
    return `<div class="prod" data-image="${esc(p.image || '')}" data-ai="${p.imageAI ? 1 : 0}">` +
      `<div class="thumb">${thumb}</div><div class="pf">` +
      `<div class="pf-row"><input class="p-name" maxlength="16" value="${esc(p.name)}" aria-label="商品名" placeholder="商品名">` +
      `<span class="yen">¥</span><input class="p-price" type="number" min="0" step="0.5" value="${p.price == null ? '' : p.price}" aria-label="价格" placeholder="价格">` +
      `<span class="yen">/</span><input class="p-unit" maxlength="2" value="${esc(p.unit || '')}" aria-label="单位" placeholder="单位">` +
      `<label class="mini"><input type="checkbox" class="p-qi"${p.priceNote === '起' ? ' checked' : ''}>起</label></div>` +
      `<div class="pf-row"><input class="p-desc" maxlength="40" value="${esc(p.desc || '')}" placeholder="描述（选填）：做法、规格、用时" aria-label="描述">` +
      `<input class="p-deal" maxlength="30" value="${esc(p.deal || '')}" placeholder="优惠（选填）" aria-label="优惠"></div>` +
      (p.quote ? `<div class="quote">原话：<b>“${esc(p.quote)}”</b></div>` : (p.name ? '<div class="quote none">原话里没有这件，是你后来加的</div>' : '')) +
      '</div><div class="p-acts"><label class="btn small file-btn">实拍<input type="file" accept="image/*" class="p-photo"></label>' +
      '<button type="button" class="btn small p-art">AI 画</button><button type="button" class="btn small danger p-del">删除</button></div></div>';
  }
  const noteHtml = (n) => `<div class="note-row"><input class="n-text" maxlength="30" value="${esc(n)}" aria-label="须知"><button type="button" class="link-btn danger n-del">删除</button></div>`;
  const faqHtml = (f) => `<div class="faq-row" data-by="${esc(f.by || '')}"><input class="fq" maxlength="30" value="${esc(f.q)}" aria-label="问题" placeholder="问题">` +
    `<input class="fa" maxlength="90" value="${esc(f.a)}" aria-label="回答" placeholder="回答">${f.by === 'owner' ? '<span class="owner-tag">摊主补充</span>' : ''}` +
    '<button type="button" class="link-btn danger f-del">删除</button></div>';

  function renderForm() {
    const s = state.shop, st = state.status || { categories: [], payments: [] };
    const cats = st.categories.map((c) => `<option${c === s.category ? ' selected' : ''}>${esc(c)}</option>`).join('');
    const pays = st.payments.map((p) => `<button type="button" class="tg${(s.payment || []).indexOf(p) >= 0 ? ' on' : ''}" data-pay="${esc(p)}" aria-pressed="${(s.payment || []).indexOf(p) >= 0}">${esc(p)}</button>`).join('');
    $('form').innerHTML =
      '<div class="row two">' +
      `<label class="field"><span>店名${s.shopNameSuggested ? '<em class="suggested">AI 建议的名字，可以改</em>' : ''}</span><input id="f_shopName" maxlength="16" value="${esc(s.shopName)}"></label>` +
      `<label class="field"><span>摊主称呼</span><input id="f_owner" maxlength="8" value="${esc(s.owner)}"></label></div>` +
      '<div class="row three">' +
      `<label class="field"><span>类别</span><select id="f_category">${cats}</select></label>` +
      `<label class="field"><span>摊位号（选填）</span><input id="f_stallNo" maxlength="4" inputmode="numeric" value="${esc(s.stallNo || '')}" placeholder="如 12"></label>` +
      `<div class="field"><span>付款方式</span><div class="toggles" id="f_payment">${pays}</div></div></div>` +
      `<label class="field"><span>一句话介绍</span><textarea id="f_intro" rows="2" maxlength="80">${esc(s.intro)}</textarea></label>` +
      `<div class="field"><span class="label">出摊时间</span><div id="f_hours">${(s.hours || []).map(segHtml).join('')}</div><button type="button" class="link-btn" id="addSeg">+ 加一段时间</button></div>` +
      `<div class="field"><span class="label">商品 · 每件下面是它对应的原话</span><div class="prods" id="f_products">${(s.products || []).map(prodHtml).join('')}</div><button type="button" class="link-btn" id="addProd">+ 加一件商品</button></div>` +
      `<div class="field"><span class="label">须知</span><div id="f_notes">${(s.notes || []).map(noteHtml).join('')}</div><button type="button" class="link-btn" id="addNote">+ 加一条</button></div>` +
      `<details class="faq"><summary>常见问答 ${(s.faq || []).length} 条（店铺智能体会优先参考）</summary><div id="f_faq">${(s.faq || []).map(faqHtml).join('')}</div><button type="button" class="link-btn" id="addFaq">+ 加一条问答</button></details>`;
  }

  function collect() {
    const f = $('form'), all = (sel) => Array.from(f.querySelectorAll(sel));
    return {
      shopName: $('f_shopName').value, owner: $('f_owner').value, category: $('f_category').value,
      stallNo: $('f_stallNo').value, intro: $('f_intro').value,
      payment: all('#f_payment .tg.on').map((b) => b.dataset.pay),
      hours: all('#f_hours .seg').map((g) => ({
        days: Array.from(g.querySelectorAll('.day.on')).map((b) => +b.dataset.day),
        start: g.querySelector('.seg-start').value, end: g.querySelector('.seg-end').value })),
      products: all('#f_products .prod').map((r) => {
        const v = r.querySelector('.p-price').value;
        return { name: r.querySelector('.p-name').value, price: v === '' ? null : +v,
          unit: r.querySelector('.p-unit').value, priceNote: r.querySelector('.p-qi').checked ? '起' : '',
          desc: r.querySelector('.p-desc').value, deal: r.querySelector('.p-deal').value,
          image: r.dataset.image || null, imageAI: r.dataset.ai === '1' };
      }),
      notes: all('#f_notes .n-text').map((i) => i.value),
      faq: all('#f_faq .faq-row').map((r) => ({ q: r.querySelector('.fq').value, a: r.querySelector('.fa').value, by: r.dataset.by || undefined })),
    };
  }

  function scheduleSave() {
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveNow, 700);
  }
  function saveNow() {
    clearTimeout(state.saveTimer);
    if (!state.shop || $('stepCheck').classList.contains('hidden')) return Promise.resolve(state.shop);
    return S.api(`/api/shop/${state.shop.id}/save`, collect()).then((shop) => {
      state.shop = shop;
      renderRedline();
      updatePublish();
      reloadPreview();
      return shop;
    }).catch((e) => { S.toast(e.message, true); throw e; });
  }
  function updatePublish() {
    const s = state.shop;
    $('btnPublish').disabled = !$('confirm').checked || (s.blocks || []).length > 0 || !(s.products || []).length;
  }
  $('confirm').addEventListener('change', updatePublish);

  function rowIndex(row) {
    const named = Array.from($('f_products').querySelectorAll('.prod')).filter((r) => r.querySelector('.p-name').value.trim());
    return named.indexOf(row);
  }

  $('form').addEventListener('input', (e) => { if (!e.target.classList.contains('p-photo')) scheduleSave(); });
  $('form').addEventListener('change', (e) => {
    if (e.target.classList.contains('p-photo')) {
      const file = e.target.files && e.target.files[0];
      if (file) photo(e.target.closest('.prod'), file);
      e.target.value = '';
    } else scheduleSave();
  });
  $('form').addEventListener('click', (e) => {
    const t = e.target;
    if (t.classList.contains('tg') || t.classList.contains('day')) {
      t.classList.toggle('on');
      t.setAttribute('aria-pressed', t.classList.contains('on'));
      scheduleSave();
    } else if (t.id === 'addSeg') {
      $('f_hours').insertAdjacentHTML('beforeend', segHtml({ days: null, start: '10:00', end: '18:00' }));
      scheduleSave();
    } else if (t.classList.contains('seg-del')) {
      t.closest('.seg').remove(); scheduleSave();
    } else if (t.id === 'addProd') {
      $('f_products').insertAdjacentHTML('beforeend', prodHtml({ name: '', price: null, unit: '', emoji: '🛍️' }));
      $('f_products').lastElementChild.querySelector('.p-name').focus();
    } else if (t.classList.contains('p-del')) {
      t.closest('.prod').remove(); scheduleSave();
    } else if (t.classList.contains('p-art')) {
      const i = rowIndex(t.closest('.prod'));
      if (i < 0) { S.toast('先填商品名', true); return; }
      art([i], false);
    } else if (t.id === 'addNote') {
      $('f_notes').insertAdjacentHTML('beforeend', noteHtml(''));
      $('f_notes').lastElementChild.querySelector('input').focus();
    } else if (t.classList.contains('n-del')) {
      t.closest('.note-row').remove(); scheduleSave();
    } else if (t.id === 'addFaq') {
      $('f_faq').insertAdjacentHTML('beforeend', faqHtml({ q: '', a: '', by: 'owner' }));
      $('f_faq').lastElementChild.querySelector('input').focus();
    } else if (t.classList.contains('f-del')) {
      t.closest('.faq-row').remove(); scheduleSave();
    }
  });

  /* ---------- 配图与实拍 ---------- */
  $('btnArt').addEventListener('click', () => art(null, true));
  function art(targets, banner) {
    return saveNow().then(() => {
      const n = (targets ? targets.length : state.shop.products.length) + (banner ? 1 : 0);
      setStatus($('artStatus'), `<span class="spinner"></span>AI 正在画 ${n} 张图（${banner ? '店招和' : ''}商品示意图），大约 15–30 秒…`);
      $('btnArt').disabled = true;
      return S.api(`/api/shop/${state.shop.id}/art`, targets ? { targets, banner } : { banner }).then((shop) => {
        state.shop = shop;
        renderForm();
        renderRedline();
        reloadPreview();
        const a = shop.art || {};
        const fail = a.failed && a.failed.length ? `，${a.failed.length} 张没画成（${a.failed[0].error}）` : '';
        setStatus($('artStatus'), `画好了 ${a.generated} 张${fail} · ${a.model || ''} · ${Math.round((a.ms || 0) / 1000)} 秒。图上会标「AI 示意图」，以实物为准。`, !a.generated);
      }).catch((e) => setStatus($('artStatus'), esc(e.message), true))
        .then(() => { $('btnArt').disabled = false; });
    }).catch(() => {});
  }
  function downscale(file, max) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        res(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => rej(new Error('这张图片打不开'));
      img.src = URL.createObjectURL(file);
    });
  }
  function photo(row, file) {
    const i = rowIndex(row);
    if (i < 0) { S.toast('先填商品名', true); return; }
    downscale(file, 1000)
      .then((dataUrl) => saveNow().then(() => S.api(`/api/shop/${state.shop.id}/photo`, { index: i, dataUrl })))
      .then((shop) => { state.shop = shop; renderForm(); reloadPreview(); S.toast('实拍照片已换上'); })
      .catch((e) => S.toast(e.message, true));
  }

  /* ---------- 上线 ---------- */
  $('btnPublish').addEventListener('click', () => {
    $('btnPublish').disabled = true;
    saveNow().then(() => S.api(`/api/shop/${state.shop.id}/publish`, { confirm: true })).then((shop) => {
      state.shop = shop;
      showDone();
    }).catch((e) => {
      if (e.data && e.data.blocks) { state.shop.blocks = e.data.blocks; renderRedline(); }
      S.toast(e.message, true);
      updatePublish();
    });
  });
  function showDone() {
    const s = state.shop, t = s.timing;
    setStep('done');
    if (t && !state.editing) {
      stopTimer(t.seconds);
      $('doneTime').innerHTML = `从说第一句到上线：<b>${S.fmtSec(t.seconds)}</b>` + (t.seconds <= 600 ? '　✓ 在 10 分钟以内' : '');
    } else {
      stopTimer();
      $('doneTime').textContent = '店铺页已更新，顾客扫码就能看到最新内容。';
    }
    S.drawQR($('doneQR'), s.shareUrl, 480);
    $('doneUrl').value = s.shareUrl;
    $('btnOpenShop').href = '/s/' + s.id;
    const local = /^http:\/\/(127\.|localhost)/.test(s.shareUrl);
    $('lanHint').classList.toggle('hidden', !local);
    $('lanHint').textContent = '二维码现在只能在这台电脑打开。手机扫码：关掉本窗口，双击「启动三句开店（手机可访问）.cmd」，手机连同一个 Wi-Fi。';
    reloadPreview();
    refreshCount();
  }
  $('btnCopy').addEventListener('click', () => S.copy($('doneUrl').value));
  $('btnPoster').addEventListener('click', () => {
    const s = state.shop;
    S.poster(s, s.shareUrl).then((b) => S.download(b, '摊位码_' + s.shopName + '.png'));
  });
  $('btnAgain').addEventListener('click', () => {
    ['s0', 's1', 's2'].forEach((id) => { $(id).value = ''; });
    $('importStatus').className = 'gen-status hidden';
    $('importDrop').classList.remove('busy');
    state.shop = null;
    state.editing = false;
    resetTimer();
    setStep('say');
    $('preview').classList.add('hidden');
    $('preview').removeAttribute('src');
    $('phoneEmpty').classList.remove('hidden');
    $('s0').focus();
  });

  /* ---------- 手机预览 ---------- */
  function showPreview(id) {
    const f = $('preview');
    f.src = '/s/' + id + '?preview=1';
    f.classList.remove('hidden');
    $('phoneEmpty').classList.add('hidden');
  }
  function reloadPreview() {
    const f = $('preview');
    if (!f.classList.contains('hidden') && f.contentWindow) f.contentWindow.postMessage('reload', location.origin);
  }

  /* ---------- 我的小店 ---------- */
  function refreshCount() {
    return S.api('/api/mine').then((d) => { $('mineCount').textContent = d.shops.length || ''; return d; });
  }
  function mineCard(s) {
    const pic = s.banner ? `<img src="${S.img(s.banner)}" alt="">` : esc(((s.products || [])[0] || {}).emoji || '🛍️');
    const label = { online: '在线', draft: '草稿', offline: '已下线' }[s.status] || s.status;
    const uq = (s.unanswered || []).map((u) =>
      `<div class="uq" data-q="${esc(u.q)}"><p>顾客问：${esc(u.q)}</p><div><input placeholder="补一句回答（只写真实情况）" maxlength="90" aria-label="补充回答">` +
      `<button class="btn small" data-act="answer" data-id="${s.id}" type="button">补充</button></div></div>`).join('');
    const recent = (s.recent || []).map((r) => `<li>问：${esc(r.q)}<br><span>答：${esc(r.a)}</span></li>`).join('');
    const insight = (s.insight || []).length ? `<div class="m-qs"><h4>顾客最想知道（未答聚类）</h4><div class="seg-btns">${s.insight.map((c) => `<span class="chip brick">${esc(c.label)} ${c.count}</span>`).join('')}</div></div>` : '';
    const rlabel = { pending: '待确认', confirmed: '已确认', done: '已完成', cancelled: '已取消' };
    const resv = (s.reservations || []).filter((r) => r.status === 'pending' || r.status === 'confirmed').map((r) =>
      `<div class="resv"><div class="r-main"><b>${esc(r.product)} ×${r.qty}</b> <span class="muted small">${esc(r.pickup)} · ${esc(r.contact)}</span></div>` +
      `<span class="r-state ${r.status}">${rlabel[r.status]}</span>` +
      (r.status === 'pending' ? `<button class="btn small" data-act="resv" data-id="${s.id}" data-rid="${r.id}" data-ra="confirm">确认</button>` : '') +
      (r.status === 'confirmed' ? `<button class="btn small" data-act="resv" data-id="${s.id}" data-rid="${r.id}" data-ra="done">完成</button>` : '') +
      `<button class="btn small danger" data-act="resv" data-id="${s.id}" data-rid="${r.id}" data-ra="cancel">取消</button></div>`).join('');
    const resvSec = resv ? `<div class="m-qs"><h4>留货单（到场付款）</h4><div class="resv-list">${resv}</div></div>` : '';
    const stampSec = `<div class="m-qs"><h4>熟客集章确认</h4><div class="inline-form"><input class="stamp-input" maxlength="6" placeholder="顾客出示的集章码"><button class="btn small" data-act="stampconfirm" data-id="${s.id}">盖章</button></div></div>`;
    return `<article class="m-card theme-${esc(s.theme)}">` +
      `<div class="m-top">${pic}<span class="m-state ${esc(s.status)}">${label}</span>${s.sample ? '<span class="m-sample">虚构样例</span>' : ''}</div>` +
      `<div class="m-body"><h3>${esc(s.shopName)}</h3><p class="muted small">${esc([s.owner, s.category, s.hoursText].filter(Boolean).join(' · '))}</p>` +
      `<div class="m-stats"><span>浏览 <b>${s.stats.views}</b></span><span>提问 <b>${s.stats.questions}</b></span><span>没答上 <b>${(s.unanswered || []).length}</b></span>` +
      (s.timing ? `<span>开店用时 <b>${S.fmtSec(s.timing.seconds)}</b></span>` : '') + '</div>' +
      `<div class="m-acts"><a class="btn small" href="/s/${s.id}${s.status === 'online' ? '' : '?preview=1'}" target="_blank" rel="noopener">打开</a>` +
      `<button class="btn small" data-act="edit" data-id="${s.id}" type="button">编辑</button>` +
      `<button class="btn small" data-act="decor" data-id="${s.id}" type="button">装修</button>` +
      `<button class="btn small" data-act="poster" data-id="${s.id}" type="button">摊位码</button>` +
      (s.status === 'online' ? `<button class="btn small" data-act="offline" data-id="${s.id}" type="button">下线</button>`
        : `<button class="btn small" data-act="online" data-id="${s.id}" type="button">上线</button>`) +
      `<button class="btn small danger" data-act="delete" data-id="${s.id}" type="button">删除</button></div>` +
      insight + resvSec + stampSec +
      (uq ? `<div class="m-qs"><h4>顾客问过、店铺没答上的问题</h4>${uq}</div>` : '') +
      (recent ? `<details class="m-recent"><summary>最近的问答 ${(s.recent || []).length} 条</summary><ul>${recent}</ul></details>` : '') +
      '</div></article>';
  }
  function loadMine() {
    return refreshCount().then((d) => {
      $('mineGrid').innerHTML = d.shops.map(mineCard).join('') || '<p class="muted">还没有店铺，先去开一家吧。</p>';
    });
  }
  $('mineGrid').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const id = b.dataset.id, act = b.dataset.act;
    if (act === 'edit') {
      S.api(`/api/shop/${id}?preview=1`).then((shop) => {
        state.editing = true;
        resetTimer('--:--');
        showView('open');
        openCheck(shop);
      });
    } else if (act === 'poster') {
      S.api(`/api/shop/${id}?preview=1`).then((s) => S.poster(s, s.shareUrl).then((blob) => S.download(blob, '摊位码_' + s.shopName + '.png')));
    } else if (act === 'offline') {
      S.api(`/api/shop/${id}/offline`, {}).then(() => { S.toast('已下线，顾客暂时看不到'); loadMine(); });
    } else if (act === 'online') {
      S.api(`/api/shop/${id}/publish`, { confirm: true }).then(() => { S.toast('已重新上线'); loadMine(); })
        .catch((err) => S.toast(err.message, true));
    } else if (act === 'delete') {
      if (window.confirm('删除后店铺页和图片都会清掉，确定删除吗？')) {
        S.api(`/api/shop/${id}/delete`, {}).then(() => { S.toast('已删除'); loadMine(); });
      }
    } else if (act === 'answer') {
      const box = b.closest('.uq'), a = box.querySelector('input').value.trim();
      if (!a) { S.toast('先写一句回答', true); return; }
      S.api(`/api/shop/${id}/faq`, { q: box.dataset.q, a }).then(() => {
        S.toast('已补充，店铺智能体以后会这样答');
        loadMine();
      }).catch((err) => S.toast(err.message, true));
    } else if (act === 'decor') {
      openDecor(id);
    } else if (act === 'resv') {
      S.api(`/api/shop/${id}/reservemanage`, { rid: b.dataset.rid, action: b.dataset.ra })
        .then(() => { S.toast('留货单已更新'); loadMine(); }).catch((err) => S.toast(err.message, true));
    } else if (act === 'stampconfirm') {
      const card = b.closest('.m-card'), inp = card.querySelector('.stamp-input'), code = inp.value.trim();
      if (!code) { S.toast('先填顾客出示的集章码', true); return; }
      S.api(`/api/shop/${id}/stampconfirm`, { code })
        .then((r) => { S.toast(`已盖章 ${r.count}/${r.reward}`); inp.value = ''; }).catch((err) => S.toast(err.message, true));
    }
  });

  /* ---------- 装修：主题 / 模块顺序 / 补充知识 ---------- */
  const PALETTES = ['amber', 'teal', 'green', 'indigo', 'rose', 'slate'];
  const PAL_COLOR = { amber: '#d4500f', teal: '#0d7a87', green: '#2f8a3e', indigo: '#3b55c9', rose: '#c2285e', slate: '#4f5b66' };
  const FONT_LABEL = { sans: '标准', hand: '手写', serif: '衬线' };
  function openDecor(id) {
    S.api(`/api/shop/${id}?preview=1`).then((shop) => { state.decor = shop; showView('decor'); renderDecor(); })
      .catch((err) => S.toast(err.message, true));
  }
  function layoutItem(b) {
    const txt = b.type === 'text' ? `<textarea class="li-text" maxlength="120" placeholder="写一段想对顾客说的话（过红线）">${esc(b.text || '')}</textarea>` : '';
    return `<div class="layout-item${b.off ? ' off' : ''}" data-type="${b.type}"><span class="li-name">${S.BLOCK_LABEL[b.type] || b.type}</span>${txt}` +
      `<button class="btn small" data-lact="up" type="button" aria-label="上移">↑</button>` +
      `<button class="btn small" data-lact="down" type="button" aria-label="下移">↓</button>` +
      `<button class="btn small" data-lact="toggle" type="button">${b.off ? '显示' : '隐藏'}</button></div>`;
  }
  function knRow(k) {
    return `<div class="kn-row"><input class="kn-q" maxlength="40" value="${esc(k.q || '')}" placeholder="问题">` +
      `<input class="kn-a" maxlength="120" value="${esc(k.a || '')}" placeholder="回答（只写真实情况）">` +
      `<button class="link-btn danger kn-del" type="button">删除</button></div>`;
  }
  function renderDecor() {
    const s = state.decor; if (!s) return;
    const tov = s.themeOverride || {};
    const pal = tov.palette || s.theme;
    const items = (s.layout || []).slice();
    ['hero', 'facts', 'products', 'ask', 'share', 'said', 'text', 'booking', 'stamp'].forEach((t) => {
      if (!items.some((b) => b.type === t)) items.push({ type: t, off: true });
    });
    $('decorBody').innerHTML = '<div class="decor-grid">' +
      `<div class="decor-sec"><h3>${esc(s.shopName)} · 主题色</h3><div class="swatches">${PALETTES.map((p) => `<button class="swatch${p === pal ? ' on' : ''}" data-pal="${p}" aria-label="${p}"></button>`).join('')}</div>` +
      `<div class="seg-btns mt-12"><span class="muted small">字体</span>${['sans', 'hand', 'serif'].map((f) => `<button class="chip${(tov.font || 'sans') === f ? ' on' : ''}" data-font="${f}">${FONT_LABEL[f]}</button>`).join('')}</div></div>` +
      `<div class="decor-sec"><h3>页面模块（上下移调顺序，点开关显隐）</h3><div class="layout-list" id="layoutList">${items.map(layoutItem).join('')}</div></div>` +
      `<div class="decor-sec"><h3>补充知识（店铺智能体会参考，仍过红线）</h3><div id="knList">${(s.knowledge || []).map(knRow).join('')}</div><button class="link-btn" id="addKn" type="button">+ 加一条知识</button></div>` +
      `<div class="publish"><button class="btn primary big" id="saveDecor" type="button">保存装修</button> <a class="btn" href="/s/${s.id}?preview=1" target="_blank" rel="noopener">预览店铺</a></div>` +
      '</div>';
    $('decorBody').querySelectorAll('.swatch').forEach((el) => { el.style.background = PAL_COLOR[el.dataset.pal]; });
  }
  function collectLayout() {
    return Array.from($('layoutList').querySelectorAll('.layout-item')).filter((el) => !el.classList.contains('off')).map((el) => {
      const t = el.dataset.type, b = { type: t };
      if (t === 'text') b.text = el.querySelector('.li-text').value.trim();
      return b;
    });
  }
  function saveDecor() {
    const s = state.decor;
    const knowledge = Array.from($('knList').querySelectorAll('.kn-row'))
      .map((r) => ({ q: r.querySelector('.kn-q').value.trim(), a: r.querySelector('.kn-a').value.trim() }))
      .filter((k) => k.q && k.a);
    S.api(`/api/shop/${s.id}/layout`, { layout: collectLayout(), themeOverride: s.themeOverride || {} })
      .then(() => S.api(`/api/shop/${s.id}/knowledge`, { knowledge }))
      .then(() => S.toast('装修已保存，店铺页已更新'))
      .catch((err) => S.toast(err.message, true));
  }
  $('decorBody').addEventListener('click', (e) => {
    const t = e.target;
    if (t.dataset.pal) {
      state.decor.themeOverride = state.decor.themeOverride || {}; state.decor.themeOverride.palette = t.dataset.pal;
      $('decorBody').querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x.dataset.pal === t.dataset.pal));
    } else if (t.dataset.font) {
      state.decor.themeOverride = state.decor.themeOverride || {}; state.decor.themeOverride.font = t.dataset.font;
      t.parentElement.querySelectorAll('[data-font]').forEach((x) => x.classList.toggle('on', x === t));
    } else if (t.dataset.lact) {
      const item = t.closest('.layout-item');
      if (t.dataset.lact === 'up' && item.previousElementSibling) item.parentNode.insertBefore(item, item.previousElementSibling);
      else if (t.dataset.lact === 'down' && item.nextElementSibling) item.parentNode.insertBefore(item.nextElementSibling, item);
      else if (t.dataset.lact === 'toggle') { item.classList.toggle('off'); t.textContent = item.classList.contains('off') ? '显示' : '隐藏'; }
    } else if (t.id === 'addKn') { $('knList').insertAdjacentHTML('beforeend', knRow({})); }
    else if (t.classList.contains('kn-del')) { t.closest('.kn-row').remove(); }
    else if (t.id === 'saveDecor') { saveDecor(); }
  });

  /* ---------- 远程登录门槛 + 启动 ---------- */
  function boot() {
    S.me().then((me) => {
      const tabs = document.querySelector('.topbar .tabs');
      if (me.role === 'guest') {
        $('loginBox').classList.remove('hidden');
        ['viewOpen', 'viewMine', 'viewDecor'].forEach((v) => $(v).classList.add('hidden'));
        if (tabs) tabs.classList.add('hidden');
        return;
      }
      $('loginBox').classList.add('hidden');
      if (tabs) tabs.classList.remove('hidden');
      if (me.role !== 'local') {
        $('whoChip').classList.remove('hidden');
        $('whoChip').textContent = me.name + (me.role === 'admin' ? ' · 运营方' : ' · 摊主');
      }
      loadDemo();
      loadStatus().then(() => { refreshCount(); if (location.hash === '#mine') showView('mine'); });
    });
  }
  $('loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    S.login($('lgPhone').value.trim(), $('lgPass').value)
      .then(() => { $('lgStatus').className = 'gen-status hidden'; boot(); })
      .catch((err) => { $('lgStatus').className = 'gen-status bad'; $('lgStatus').textContent = err.message; });
  });
  window.addEventListener('hashchange', () => showView(location.hash === '#mine' ? 'mine' : 'open'));
  boot();
})();
