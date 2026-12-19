// v3 走查：浅色/深色双主题 + 管理台手机适配 + 顾客端 AI 模型标注。
// 用法：先起一个走查实例（python server.py --port 8840），再
//   ADMIN_PASS=运营方密码 node scripts/shots_v3.mjs
// 截图写到 交付资料/截图_v3/，同时把检查结果写进 走查记录_v3.txt。
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { launch, sleep } from './cdp.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:8840';
const ADMIN_PASS = process.env.ADMIN_PASS || '';
const OUT = fileURLToPath(new URL('../交付资料/截图_v3/', import.meta.url));
const LOG = join(OUT, '走查记录_v3.txt');
mkdirSync(OUT, { recursive: true });

const lines = [];
const log = (s) => { lines.push(s); console.log(s); };
const SENT = ['我是老周，在黎黄陂路市集摆糖画摊。', '糖画15元一个，龙须酥10元一盒。', '周末下午两点到晚上九点出摊，微信支付宝都可以。'];

async function api(path, body) {
  const r = await fetch(BASE + path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Santou': '1' },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} → ${r.status} ${JSON.stringify(data).slice(0, 200)}`);
  return data;
}

const browser = await launch({ headless: true });
let failed = 0;
const step = async (name, fn) => {
  try { await fn(); log(`✅ ${name}`); } catch (e) { failed++; log(`❌ ${name}：${e.message}`); }
};

async function open(url, { width = 1440, height = 900, mobile = false, theme = 'light' } = {}) {
  const page = await browser.newPage({ width, height, mobile });
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('santou_theme', ${JSON.stringify(theme)}); } catch (e) {}`,
  });
  await page.goto(url, 900);
  return page;
}

const shot = async (page, name, opts) => { await page.shot(join(OUT, name), opts); };

try {
  // ---------- 1. 造一家真店（AI 整理 + AI 配图），用来验证模型标注 ----------
  let sid = '';
  await step('开店：AI 整理三句话', async () => {
    const t0 = Date.now();
    const d = await api('/api/draft', { sentences: SENT, useAI: true, startedAt: Date.now() - 60000 });
    sid = d.id;
    log(`   店铺 id=${sid}，整理用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒，整理方式=${(d.source || {}).source || '?'}，模型=${(d.source || {}).model || '无'}`);
  });
  await step('配图：AI 生成店招与商品图', async () => {
    const t0 = Date.now();
    const a = await api(`/api/shop/${sid}/art`, {});
    const info = a.art || {};
    log(`   生成 ${info.generated} 张，失败 ${info.failed} 张，模型=${info.model}，用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
  });
  await step('上线', async () => { await api(`/api/shop/${sid}/publish`, { confirm: true }); });
  if (!sid) throw new Error('没拿到店铺 id，后面的截图没意义');

  // ---------- 2. 运营方登录，拿会话 cookie ----------
  let token = '';
  await step('运营方登录', async () => {
    const r = await fetch(BASE + '/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Santou': '1' },
      body: JSON.stringify({ phone: 'admin', password: ADMIN_PASS }),
    });
    const cookie = r.headers.get('set-cookie') || '';
    const m = /santou_sess=([^;]+)/.exec(cookie);
    if (!r.ok || !m) throw new Error(`登录失败 ${r.status}`);
    token = m[1];
  });

  const withAdmin = async (page) => {
    await page.send('Network.enable');
    await page.send('Network.setCookie', { name: 'santou_sess', value: token, url: BASE, path: '/', httpOnly: true });
  };

  // ---------- 3. 主题：默认跟随系统、手动切换 ----------
  await step('主题：默认浅色 + 按钮可切换', async () => {
    const page = await open(BASE + '/market', { theme: 'light' });
    const before = await page.eval('document.documentElement.dataset.theme');
    await page.click('[data-theme-toggle]');
    const after = await page.eval('document.documentElement.dataset.theme');
    const label = await page.eval('document.querySelector("[data-theme-toggle]").textContent');
    if (before !== 'light' || after !== 'dark') throw new Error(`切换不对：${before} → ${after}`);
    log(`   ${before} → ${after}，按钮文案变成「${label}」，已写入 localStorage=${await page.eval('localStorage.getItem("santou_theme")')}`);
    await browser.send('Target.closeTarget', { targetId: page.targetId });
  });

  // ---------- 4. 截图：桌面 ----------
  const desktop = [
    ['01_开店台_浅色_桌面.png', `${BASE}/`, 'light'],
    ['02_开店台_深色_桌面.png', `${BASE}/`, 'dark'],
    ['03_管理台_浅色_桌面.png', `${BASE}/admin`, 'light'],
    ['04_管理台_深色_桌面.png', `${BASE}/admin`, 'dark'],
  ];
  for (const [name, url, theme] of desktop) {
    await step(`截图 ${name}`, async () => {
      const page = await open(url, { theme });
      if (url.endsWith('/admin')) { await withAdmin(page); await page.goto(url, 900); }
      await page.waitFor('document.querySelector("#console") && !document.querySelector("#console").classList.contains("hidden") || document.querySelector("#viewOpen")', 15000);
      await shot(page, name);
      if (page.errors.length) throw new Error(page.errors.join(' | '));
      await browser.send('Target.closeTarget', { targetId: page.targetId });
    });
  }

  // ---------- 5. 截图：手机 ----------
  const mobile = [
    ['05_市集_浅色_手机.png', `${BASE}/market`, 'light', true],
    ['06_市集_深色_手机.png', `${BASE}/market`, 'dark', true],
    ['07_店铺页_浅色_手机.png', `${BASE}/s/${sid}`, 'light', true],
    ['08_店铺页_深色_手机.png', `${BASE}/s/${sid}`, 'dark', true],
    ['09_溯源页_浅色_手机.png', `${BASE}/s/${sid}/trace`, 'light', true],
    ['10_溯源页_深色_手机.png', `${BASE}/s/${sid}/trace`, 'dark', true],
    ['11_管理台_浅色_手机.png', `${BASE}/admin`, 'light', true],
    ['12_管理台_深色_手机.png', `${BASE}/admin`, 'dark', true],
    ['13_开店台_深色_手机.png', `${BASE}/`, 'dark', true],
  ];
  for (const [name, url, theme, full] of mobile) {
    await step(`截图 ${name}`, async () => {
      const page = await open(url, { width: 390, height: 844, mobile: true, theme });
      if (url.endsWith('/admin')) { await withAdmin(page); await page.goto(url, 900); }
      await page.waitFor('document.body && document.body.innerText.length > 20', 15000);
      await shot(page, name, { full });
      if (page.errors.length) throw new Error(page.errors.join(' | '));
      await browser.send('Target.closeTarget', { targetId: page.targetId });
    });
  }

  // ---------- 6. 关键检查 ----------
  await step('检查：顾客端标明了 AI 模型', async () => {
    const page = await open(`${BASE}/s/${sid}`, { width: 390, height: 844, mobile: true });
    const ai = await page.eval('document.getElementById("aiLine") ? document.getElementById("aiLine").textContent : ""');
    const tag = await page.eval('document.getElementById("bannerTag") ? document.getElementById("bannerTag").textContent : ""');
    if (!ai || !/模型|AI/.test(ai)) throw new Error('店铺页没有 AI 说明：' + ai);
    log(`   店铺页：${ai}（配图角标「${tag}」）`);
    await browser.send('Target.closeTarget', { targetId: page.targetId });
  });
  await step('检查：溯源页写明模型名', async () => {
    const page = await open(`${BASE}/s/${sid}/trace`, { width: 390, height: 844, mobile: true });
    const text = await page.eval('document.getElementById("tBody").innerText');
    const has = /deepseek|qwen|模型/.test(text);
    if (!has) throw new Error('溯源页没写模型：' + text.slice(0, 120));
    log('   溯源页：' + text.split('\n').filter((l) => /模型|整理|配图/.test(l)).slice(0, 5).join(' / '));
    await browser.send('Target.closeTarget', { targetId: page.targetId });
  });
  await step('检查：管理台在手机上变成卡片', async () => {
    const page = await open(`${BASE}/admin`, { width: 390, height: 844, mobile: true });
    await withAdmin(page); await page.goto(`${BASE}/admin`, 900);
    await page.waitFor('document.querySelector("#shopRows tr")', 15000);
    const info = await page.eval(`(() => {
      const th = document.querySelector('.admin-table thead');
      const td = document.querySelector('.admin-table td[data-label]');
      const label = td ? getComputedStyle(td, '::before').content : '';
      return { thead: th ? getComputedStyle(th).display : 'none', tdDisplay: td ? getComputedStyle(td).display : '', label };
    })()`);
    if (info.thead !== 'none' || info.tdDisplay !== 'flex') throw new Error('表格没变成卡片：' + JSON.stringify(info));
    log(`   表头 display=${info.thead}，单元格 display=${info.tdDisplay}，字段名标签=${info.label}`);
    await browser.send('Target.closeTarget', { targetId: page.targetId });
  });
} catch (e) {
  failed++;
  log(`❌ 走查中断：${e.message}`);
} finally {
  await browser.close();
  log(`\n合计：失败 ${failed} 步`);
  writeFileSync(LOG, lines.join('\n') + '\n', 'utf8');
  process.exit(failed ? 1 : 0);
}
