// 端到端冒烟：真实 Chrome 把全部页面和关键交互走一遍，收集控制台错误并截图。
// 用法：npm run smoke
//   - 自己起一个重构版服务（临时数据目录、关闭云端模型、端口 8840），不会碰项目里的真实数据；
//   - 截图默认存到系统临时目录 santou-next-shots，可用 SHOTS=目录 指定。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = Number(process.env.PORT || 8840);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS || join(tmpdir(), 'santou-next-shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const problems = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? '  — ' + detail : ''}`);
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + '/api/status');
      if (r.ok) return;
    } catch {
      /* 还没起来 */
    }
    await sleep(250);
  }
  throw new Error('服务没有起来');
}

function watch(page, label, { ignore404 = () => false, ignoreConsole = () => false } = {}) {
  page.on('console', (m) => {
    if (m.type() === 'error' && !ignoreConsole(m.text())) problems.push(`[${label}] console.error: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`[${label}] 页面异常: ${e.message}`));
  page.on('requestfailed', (r) => {
    const err = r.failure()?.errorText || '';
    if (!err.includes('ERR_ABORTED')) problems.push(`[${label}] 请求失败: ${r.url()} ${err}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 500) problems.push(`[${label}] ${r.status()} ${r.url()}`);
    else if (r.status() >= 400 && !ignore404(r.url())) problems.push(`[${label}] ${r.status()} ${r.url()}`);
  });
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const hasXss = (page) => page.evaluate(() => window.__xss === 1);

const dataDir = mkdtempSync(join(tmpdir(), 'santou-next-data-'));
mkdirSync(SHOTS, { recursive: true });
const server = spawn('python', ['-B', '-X', 'utf8', 'web-next/tests/serve_isolated.py', '--port', String(PORT), '--data', dataDir], {
  cwd: ROOT,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

let browser;
try {
  await waitForServer();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  watch(page, '开店台');

  /* ───────── 开店台：说三句话 → 核对 → 上线 ───────── */
  await page.goto(BASE + '/');
  await page.waitForSelector('#say-0');
  check('开店台首屏', (await page.locator('h1').first().innerText()) === '说三句话，开好店');
  check('未开始时计时为 00:00', (await page.locator('b.tabular-nums').first().innerText()) === '00:00');
  check('没配云端模型时默认只用规则', !(await page.locator('input[type=checkbox]').first().isChecked()));
  await page.screenshot({ path: join(SHOTS, '01-开店台-说三句话.png') });

  await page.getByRole('button', { name: '新摊主 · 陈阿婆米酒' }).click();
  check('点样例后三句话都填上了', (await page.locator('#say-0').inputValue()).length > 5 && (await page.locator('#say-2').inputValue()).length > 5);
  await sleep(1300);
  check('开始输入后计时在走', (await page.locator('b.tabular-nums').first().innerText()) !== '00:00');

  await page.getByRole('button', { name: '生成我的店铺' }).click();
  await page.waitForSelector('#check-title', { timeout: 20000 });
  check('生成后进入核对店铺', true);
  check('手机预览出现店名', (await page.locator('.phone-frame h1').innerText()).length > 0, await page.locator('.phone-frame h1').innerText());
  await page.screenshot({ path: join(SHOTS, '02-核对店铺.png'), fullPage: true });

  // 红线实时拦截
  const desc = page.locator('#f-products-0-desc');
  const before = await desc.inputValue();
  await desc.fill('全武汉最好吃的手工米酒，甜度刚好');
  await page.waitForSelector('text=1 处要改');
  check('边打字边拦下夸大说法', true);
  check('有红线时不能上线', await page.getByRole('button', { name: '确认上线' }).isDisabled());
  await page.screenshot({ path: join(SHOTS, '03-红线拦截.png') });
  await page.getByRole('button', { name: '删掉这处' }).click();
  await page.waitForSelector('text=通过');
  check('一键删掉后红线通过', (await desc.inputValue()) === '甜度刚好', await desc.inputValue());
  await sleep(1200);
  check('自动保存生效', (await page.locator('text=已保存').count()) > 0);
  void before;

  // XSS：介绍里塞脚本，页面只当文字
  const intro = page.locator('#f-intro');
  await intro.fill('<img src=x onerror="window.__xss=1">');
  await sleep(600);
  check('介绍里的脚本不会执行', !(await hasXss(page)));
  check('预览里按文字显示', (await page.locator('.phone-frame').innerHTML()).includes('&lt;img'));
  await intro.fill('陈阿婆在市集卖甜米酒。');

  // 上线
  const publish = page.getByRole('button', { name: '确认上线' });
  check('没勾确认时不能上线', await publish.isDisabled());
  await page.locator('input[type=checkbox]').last().check();
  check('勾选后可以上线', await publish.isEnabled());
  await publish.click();
  await page.waitForSelector('#done-title', { timeout: 15000 });
  const doneText = await page.locator('#done-title + p').innerText();
  check('上线后显示开店用时', doneText.includes('从说第一句到上线'), doneText);
  const qrLen = await page.locator('canvas[aria-label="店铺二维码"]').evaluate((c) => c.toDataURL().length);
  check('二维码画出来了', qrLen > 1000, `dataURL ${qrLen} 字符`);
  // 回归防线：qrcode 库会往 canvas 写内联宽高，曾把二维码撑到 480px 盖住链接和按钮
  const qrBox = await page.locator('canvas[aria-label="店铺二维码"]').boundingBox();
  check('二维码按 220px 显示，没有被内联尺寸撑大', !!qrBox && Math.abs(qrBox.width - 220) <= 2 && Math.abs(qrBox.height - 220) <= 2, `${Math.round(qrBox?.width ?? 0)}×${Math.round(qrBox?.height ?? 0)}`);
  await page.screenshot({ path: join(SHOTS, '04-已上线.png') });
  const newShopUrl = await page.getByRole('link', { name: '打开店铺页' }).getAttribute('href');
  const newId = newShopUrl.split('/').pop();

  /* ───────── 我的小店 ───────── */
  await page.getByRole('button', { name: /我的小店/ }).click();
  await page.waitForSelector('article');
  const cards = await page.locator('article').count();
  check('我的小店列出全部店铺', cards >= 6, `${cards} 家`);
  await page.screenshot({ path: join(SHOTS, '05-我的小店.png'), fullPage: true });

  /* ───────── 装修：色板、模块显隐、实时预览 ───────── */
  const sampleCard = page.locator('article', { hasText: '老周糖画' }).first();
  await sampleCard.getByRole('button', { name: '装修' }).click();
  await page.waitForSelector('button[aria-label="玫瑰红"]');
  await page.getByRole('button', { name: '玫瑰红' }).click();
  check('换色板后预览跟着变', (await page.locator('.phone-frame [data-palette]').first().getAttribute('data-palette')) === 'rose');
  for (const label of ['留货预订', '熟客集章']) {
    await page.locator('span', { hasText: new RegExp(`^${label}$`) }).locator('xpath=..').getByRole('button', { name: '显示' }).click();
  }
  await page.getByRole('button', { name: '保存装修' }).click();
  await page.waitForSelector('text=装修已保存');
  check('装修保存成功', true);
  await page.screenshot({ path: join(SHOTS, '06-装修.png'), fullPage: true });

  /* ───────── 深色模式 + 大字引导模式 ───────── */
  await page.getByRole('button', { name: /切换深色/ }).first().click();
  check('切到深色', (await page.locator('html').getAttribute('data-theme')) === 'dark');
  await page.screenshot({ path: join(SHOTS, '07-深色-装修.png') });
  await page.getByRole('button', { name: /切换浅色/ }).first().click();
  await page.getByRole('button', { name: '开店' }).click();
  await page.getByRole('button', { name: '再开一家' }).click();
  await page.waitForSelector('#say-0');
  await page.getByRole('button', { name: '大字引导模式' }).click();
  check('大字引导模式一次只问一句', (await page.locator('textarea').count()) === 1);
  await page.screenshot({ path: join(SHOTS, '08-大字引导.png') });
  await page.getByRole('button', { name: '大字引导模式' }).click();

  /* ───────── 草稿预览（未上线） ───────── */
  await page.getByRole('button', { name: '新摊主 · 陈阿婆米酒' }).click();
  await page.getByRole('button', { name: '生成我的店铺' }).click();
  await page.waitForSelector('#check-title', { timeout: 20000 });
  await page.getByRole('button', { name: /我的小店/ }).click();
  await page.waitForSelector('article');
  const draftHref = await page.locator('article', { hasText: '草稿' }).first().getByRole('link', { name: '打开' }).getAttribute('href');
  check('草稿店铺给出预览链接', draftHref.includes('preview=1'), draftHref);

  /* ───────── 顾客店铺页（手机） ───────── */
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN' });
  const mp = await mobile.newPage();
  watch(mp, '店铺页');
  await mp.goto(BASE + '/s/laozhou-tanghua');
  await mp.waitForSelector('h1');
  check('店铺页店名', (await mp.locator('h1').innerText()) === '老周糖画');
  check('店铺页带分享卡片标题', (await mp.locator('meta[property="og:title"]').getAttribute('content')).includes('老周糖画'));
  check('店铺页带结构化数据', (await mp.locator('script[type="application/ld+json"]').count()) === 1);
  check('店铺页没有横向溢出', (await overflow(mp)) <= 1, `溢出 ${await overflow(mp)}px`);
  check('装修后出现留货与集章', (await mp.locator('[data-block="booking"]').count()) === 1 && (await mp.locator('[data-block="stamp"]').count()) === 1);
  await mp.screenshot({ path: join(SHOTS, '09-顾客店铺页.png'), fullPage: true });

  await mp.locator('#ask-q').fill('几点出摊？');
  await mp.getByRole('button', { name: '发送' }).click();
  await mp.waitForFunction(() => {
    const bots = document.querySelectorAll('[data-block="ask"] .bubble-bot');
    return bots.length > 0 && !bots[bots.length - 1].textContent.includes('正在看摊主怎么说的');
  });
  const answer = await mp.locator('[data-block="ask"] .bubble-bot').last().innerText();
  check('店铺智能体按原话回答', answer.length > 4, answer.replace(/\n/g, ' / '));

  await mp.getByLabel('取货时间').fill('周六下午3点');
  await mp.getByLabel('联系方式', { exact: true }).fill('13800000000');
  await mp.getByRole('button', { name: '留一份' }).click();
  await mp.waitForSelector('text=已留货');
  check('留货提交成功', true);
  check('集章码是 4 位数字', /^\d{4}$/.test(await mp.locator('[data-block="stamp"] .tabular-nums').innerText()));

  await mp.getByLabel('订阅联系方式').fill('wx-test');
  await mp.getByRole('button', { name: '订阅出摊' }).click();
  await mp.waitForSelector('text=已订阅');
  check('订阅出摊成功', true);
  const shopQr = await mp.locator('canvas[aria-label="本店二维码"]').evaluate((c) => c.toDataURL().length);
  check('店铺页二维码画出来了', shopQr > 1000);
  const shareQrBox = await mp.locator('canvas[aria-label="本店二维码"]').boundingBox();
  check('店铺页二维码按 116px 显示', !!shareQrBox && Math.abs(shareQrBox.width - 116) <= 2, `${Math.round(shareQrBox?.width ?? 0)}px`);
  // 店招顶栏：市集链接不许被挤成两行
  const heroTop = await mp.evaluate(() => {
    const a = document.querySelector('header a[href="/market"]');
    if (!a) return null;
    const r = a.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(a).lineHeight) || 20;
    return { h: r.height, lh };
  });
  check('店招里的市集链接是单行', !!heroTop && heroTop.h <= heroTop.lh * 1.8, heroTop ? `高 ${Math.round(heroTop.h)}px / 行高 ${Math.round(heroTop.lh)}px` : '没找到');
  await mp.screenshot({ path: join(SHOTS, '10-店铺页-互动后.png'), fullPage: true });

  // 溯源页
  await mp.goto(BASE + '/s/laozhou-tanghua/trace');
  await mp.waitForSelector('h1');
  check('溯源页', (await mp.locator('h1').innerText()).includes('可信溯源'));
  check('溯源页没有横向溢出', (await overflow(mp)) <= 1);
  await mp.screenshot({ path: join(SHOTS, '11-可信溯源.png'), fullPage: true });

  // 草稿预览页（本机免登录）
  await mp.goto(BASE + draftHref);
  await mp.waitForSelector('h1');
  check('草稿预览页标注未上线', (await mp.locator('text=预览 · 未上线').count()) === 1);
  await mp.screenshot({ path: join(SHOTS, '12-草稿预览.png') });
  await mobile.close();

  /* ───────── 市集总览 ───────── */
  await page.goto(BASE + '/market');
  await page.waitForSelector('a[href^="/s/"]');
  const stalls = await page.locator('a[href^="/s/"]').count();
  check('市集总览列出已上线小摊', stalls >= 6, `${stalls} 家`);
  await page.getByRole('button', { name: '营业中' }).click();
  check('按营业中筛选', (await page.locator('a[href^="/s/"]').count()) <= stalls);
  await page.screenshot({ path: join(SHOTS, '13-市集总览.png'), fullPage: true });

  /* ───────── 运营方管理台 ───────── */
  await page.goto(BASE + '/admin');
  await page.waitForSelector('.stat, [class*="grid-cols-[repeat(auto-fit"]');
  await page.waitForSelector('table');
  check('管理台有店铺表', (await page.locator('tbody tr').count()) >= 6);
  await page.getByPlaceholder('摊主称呼，如 老周').fill('测试摊主');
  await page.getByPlaceholder('手机号（登录账号）').fill('13900001111');
  await page.getByRole('button', { name: '邀请入驻' }).click();
  await page.waitForSelector('text=初始密码');
  check('邀请摊主后显示一次性密码', true);
  await page.screenshot({ path: join(SHOTS, '14-管理台.png'), fullPage: true });

  /* ───────── 404（故意请求一个不存在的地址，不算错误） ───────── */
  const p404 = await ctx.newPage();
  watch(p404, '404 页', {
    ignore404: (url) => url.endsWith('/nope'),
    // 浏览器会把「文档 404」记成一条控制台错误，这是这次故意触发的
    ignoreConsole: (text) => text.includes('status of 404'),
  });
  const r404 = await p404.goto(BASE + '/nope');
  await p404.waitForSelector('h1');
  check('404 页', r404.status() === 404 && (await p404.locator('h1').innerText()) === '这一页没有找到');
  await p404.close();

  /* ───────── 开店台在手机宽度下 ───────── */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + '/');
  await page.waitForSelector('#say-0');
  check('开店台在手机宽度下没有横向溢出', (await overflow(page)) <= 1, `溢出 ${await overflow(page)}px`);
  await page.screenshot({ path: join(SHOTS, '15-开店台-手机宽度.png'), fullPage: true });

  check('全程没有控制台错误', problems.length === 0, problems.slice(0, 8).join(' | '));
  void newId;
} catch (e) {
  check('冒烟脚本跑完', false, e.stack || String(e));
} finally {
  await browser?.close().catch(() => {});
  server.kill();
  await sleep(300);
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* 临时目录留给系统清理 */
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n共 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}。截图：${SHOTS}`);
if (failed.length) {
  console.log('服务端输出：\n' + serverLog.slice(-1500));
  process.exit(1);
}
