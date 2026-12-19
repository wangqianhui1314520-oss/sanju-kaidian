// 录制新版介绍视频：真实 Chrome 走一遍重构版全流程并录屏（1920×1080，带光标与字幕，无声）。
// 用法：npm run demo        （需要本机 Chrome 与 ffmpeg）
//   - 自己起一个重构版服务（临时数据目录、关闭云端模型、端口 8843），不碰项目里的真实数据；
//   - 输出 docs/demo-next.mp4；原始 webm 放在系统临时目录，转码后删除。
//   - 可用 OUT=路径 改输出位置，PORT=端口 改端口。
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = Number(process.env.PORT || 8843);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = resolve(ROOT, process.env.OUT || 'docs/demo-next.mp4');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const log = (msg) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${msg}`);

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

/**
 * 录制用的叠加层：字幕条、鼠标光标、点击涟漪、片头片尾、手机外框。
 * 页面 CSP 是 style-src 'self'，不能用 <style> 和 style 属性，所以全部走 CSSOM（el.style.setProperty）。
 * 只加在最外层页面；手机外框里的 iframe 不重复加。
 */
function overlayInit() {
  if (window !== window.top) return;
  const S = (el, styles) => {
    for (const [k, v] of Object.entries(styles)) el.style.setProperty(k, v);
  };
  const FONT = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';
  const mount = () => {
    if (document.getElementById('__cap')) return;

    const cap = document.createElement('div');
    cap.id = '__cap';
    S(cap, {
      position: 'fixed', left: '50%', bottom: '48px', transform: 'translateX(-50%)', 'z-index': '2147483646',
      'pointer-events': 'none', background: 'rgba(29,20,16,.9)', color: '#fff', font: `600 30px/1.45 ${FONT}`,
      padding: '13px 36px', 'border-radius': '999px', 'box-shadow': '0 10px 34px rgba(0,0,0,.28)',
      'max-width': '84vw', 'text-align': 'center', 'letter-spacing': '.5px', 'white-space': 'nowrap',
      opacity: '0', transition: 'opacity .28s ease',
    });
    document.body.appendChild(cap);

    const cur = document.createElement('div');
    cur.id = '__cur';
    S(cur, { position: 'fixed', left: '0', top: '0', 'z-index': '2147483647', 'pointer-events': 'none', transform: 'translate(-100px,-100px)', 'will-change': 'transform' });
    cur.innerHTML =
      '<svg width="34" height="34" viewBox="0 0 24 24"><path d="M4 2.5l15.5 9.3-6.9 1.4 4.1 7.9-2.9 1.5-4.1-7.9L4 19.5z" fill="#16100c" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cur);

    const card = document.createElement('div');
    card.id = '__card';
    S(card, {
      position: 'fixed', inset: '0', 'z-index': '2147483644', display: 'none', 'align-items': 'center',
      'justify-content': 'center', 'flex-direction': 'column', background: 'linear-gradient(135deg,#fbf3e8 0%,#f6e3cc 100%)',
      color: '#2a1d16', 'font-family': FONT, 'text-align': 'center',
    });
    document.body.appendChild(card);

    const phone = document.createElement('div');
    phone.id = '__phone';
    S(phone, {
      position: 'fixed', inset: '0', 'z-index': '2147483640', display: 'none', 'align-items': 'center',
      'justify-content': 'center', gap: '90px', background: 'rgb(250,241,230)',
      'font-family': FONT, color: '#2a1d16',
    });
    const frame = document.createElement('div');
    S(frame, { width: '410px', height: '864px', 'border-radius': '48px', background: '#16100c', padding: '10px', 'box-shadow': '0 30px 80px rgba(60,30,10,.35)', 'flex-shrink': '0' });
    const ifr = document.createElement('iframe');
    ifr.id = '__phone-iframe';
    S(ifr, { width: '390px', height: '844px', border: '0', 'border-radius': '38px', background: '#fff', display: 'block' });
    frame.appendChild(ifr);
    const side = document.createElement('div');
    side.id = '__phone-side';
    S(side, { 'max-width': '660px' });
    phone.append(frame, side);
    document.body.appendChild(phone);

    const follow = (e) => {
      cur.style.transform = `translate(${e.clientX - 4}px, ${e.clientY - 3}px)`;
    };
    const ripple = (e) => {
      const r = document.createElement('div');
      S(r, {
        position: 'fixed', 'z-index': '2147483645', 'pointer-events': 'none', width: '16px', height: '16px',
        margin: '-8px 0 0 -8px', 'border-radius': '50%', border: '3px solid rgba(194,59,43,.95)',
        left: e.clientX + 'px', top: e.clientY + 'px',
      });
      document.body.appendChild(r);
      r.animate([{ transform: 'scale(1)', opacity: 0.95 }, { transform: 'scale(3.6)', opacity: 0 }], { duration: 520, easing: 'ease-out' }).onfinish = () => r.remove();
    };
    document.addEventListener('mousemove', follow, true);
    document.addEventListener('mousedown', ripple, true);
    // 鼠标进了 iframe 之后，事件不再冒到外层页面，这里补上
    ifr.addEventListener('load', () => {
      const d = ifr.contentDocument;
      if (!d) return;
      d.addEventListener('mousemove', follow, true);
      d.addEventListener('mousedown', ripple, true);
    });

    window.__caption = (t) => {
      if (!t) {
        cap.style.opacity = '0';
        return;
      }
      cap.textContent = t;
      cap.style.opacity = '1';
    };
    window.__card = (o) => {
      card.textContent = '';
      if (!o) {
        card.style.display = 'none';
        return;
      }
      const h = document.createElement('div');
      h.textContent = o.title;
      S(h, { 'font-size': '92px', 'font-weight': '800', 'letter-spacing': '6px' });
      const p = document.createElement('div');
      p.textContent = o.sub;
      S(p, { 'font-size': '38px', 'margin-top': '28px', color: '#8a5a3c' });
      const f = document.createElement('div');
      f.textContent = o.foot;
      S(f, { 'font-size': '26px', 'margin-top': '60px', color: '#a08a78' });
      card.append(h, p, f);
      card.style.display = 'flex';
      card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, fill: 'forwards' });
    };
    window.__phone = (url, title, lines) => {
      side.textContent = '';
      if (!url) {
        phone.style.display = 'none';
        ifr.removeAttribute('src');
        return;
      }
      const h = document.createElement('div');
      h.textContent = title;
      S(h, { 'font-size': '52px', 'font-weight': '800', 'letter-spacing': '2px', 'margin-bottom': '30px' });
      side.appendChild(h);
      for (const t of lines) {
        const li = document.createElement('div');
        li.textContent = '· ' + t;
        S(li, { 'font-size': '32px', 'line-height': '1.5', margin: '14px 0', color: '#5b4032' });
        side.appendChild(li);
      }
      ifr.src = url;
      phone.style.display = 'flex';
      phone.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, fill: 'forwards' });
    };
  };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
}

const dataDir = mkdtempSync(join(tmpdir(), 'santou-demo-data-'));
const videoDir = mkdtempSync(join(tmpdir(), 'santou-demo-video-'));
const server = spawn('python', ['-B', '-X', 'utf8', 'web-next/tests/serve_isolated.py', '--port', String(PORT), '--data', dataDir], {
  cwd: ROOT,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

let browser;
let rawVideo = '';
try {
  await waitForServer();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({
    // 视口必须和录屏尺寸一致：Playwright 的录屏不会按 deviceScaleFactor 放大，尺寸不等时画面只占左上角
    viewport: { width: 1920, height: 1080 },
    locale: 'zh-CN',
    recordVideo: { dir: videoDir, size: { width: 1920, height: 1080 } },
  });
  await ctx.addInitScript(overlayInit);
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('页面异常: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push('console.error: ' + m.text());
  });

  let last = { x: 960, y: 560 };
  const moveTo = async (x, y, ms = 300) => {
    const steps = Math.max(6, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const e = t * (2 - t); // 先快后慢
      await page.mouse.move(last.x + (x - last.x) * e, last.y + (y - last.y) * e);
      await sleep(16);
    }
    last = { x, y };
  };
  const click = async (loc, { dx = 0.5, dy = 0.5, ms = 340 } = {}) => {
    // 自己滚到视口正中再点：页面顶栏和底部确认栏是吸顶/吸底的，Playwright 的 scrollIntoViewIfNeeded
    // 只保证「露出来」，元素可能正好被它们盖住，鼠标就点到别的控件上了
    await loc.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' }));
    await sleep(700);
    const b = await loc.boundingBox();
    if (!b) throw new Error('click: 元素不可见');
    await moveTo(b.x + b.width * dx, b.y + b.height * dy, ms);
    await sleep(140);
    await page.mouse.down();
    await sleep(80);
    await page.mouse.up();
    await sleep(160);
  };
  const type = (text, delay = 80) => page.keyboard.type(text, { delay });
  const scrollTo = async (y, wait = 1000) => {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'smooth' }), y);
    await sleep(wait);
  };
  const scrollToEl = async (selector, offset = 120, wait = 1000) => {
    await page.evaluate(
      ([sel, off]) => {
        const el = document.querySelector(sel);
        if (!el) throw new Error('找不到 ' + sel);
        window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - off, behavior: 'smooth' });
      },
      [selector, offset],
    );
    await sleep(wait);
  };
  const scrollInPhone = async (selector, wait = 1100) => {
    await page.evaluate((sel) => {
      const d = document.querySelector('#__phone iframe').contentDocument;
      const el = d.querySelector(sel);
      if (!el) throw new Error('手机里找不到 ' + sel);
      d.defaultView.scrollTo({ top: el.getBoundingClientRect().top + d.defaultView.scrollY - 14, behavior: 'smooth' });
    }, selector);
    await sleep(wait);
  };
  const caption = async (text) => {
    log('字幕：' + (text || '（收起）'));
    await page.evaluate((t) => window.__caption(t), text);
  };

  /* ───────── 片头 ───────── */
  await page.goto(BASE + '/');
  await page.waitForSelector('#say-0');
  await page.evaluate(() => window.__card({ title: '三句开店', sub: '说三句话，开好店', foot: '前端重构版 · React 19 + TypeScript + Vite + Tailwind v4' }));
  await sleep(2900);
  await page.evaluate(() => window.__card(null));
  await sleep(500);

  /* ───────── ① 说三句话 ───────── */
  await caption('① 摊主说三句话：你是谁、卖什么、何时出摊');
  await sleep(2100);
  await click(page.getByRole('button', { name: '新摊主 · 陈阿婆米酒' }));
  await sleep(1700);

  /* ───────── ② 生成 ───────── */
  await caption('② 点「生成我的店铺」，自动整理成店铺页');
  await sleep(900);
  await click(page.getByRole('button', { name: '生成我的店铺' }));
  await page.waitForSelector('#check-title', { timeout: 20000 });
  await sleep(1700);

  /* ───────── ③ 核对 ───────── */
  await caption('③ 核对店铺：每件商品都对得上原话，右侧手机预览实时成形');
  await sleep(1900);
  await scrollTo(620);
  await scrollTo(1250);

  /* ───────── ④ 红线 ───────── */
  await caption('④ 红线：夸大说法实时拦截');
  await click(page.locator('#f-products-0-desc'), { dx: 0.06 });
  await page.keyboard.press('Home');
  await type('全武汉最好吃的', 95);
  if (!(await page.locator('#f-products-0-desc').inputValue()).includes('全武汉')) {
    // 兜底：焦点没进输入框时直接填
    log('输入框没拿到焦点，改用 fill');
    await page.locator('#f-products-0-desc').fill('全武汉最好吃的米酒是糯米酿的、没加糖');
  }
  await page.waitForSelector('text=删掉这处', { timeout: 6000 });
  await sleep(600);
  await scrollToEl('#check-title', 120);
  await sleep(2100);
  await click(page.getByRole('button', { name: '删掉这处' }));
  await page.waitForSelector('text=通过', { timeout: 6000 });
  await sleep(1900);

  /* ───────── ⑤ 上线 ───────── */
  await caption('⑤ 确认「内容都是我说的」，上线');
  await click(page.locator('input[type=checkbox]').last());
  await sleep(700);
  await click(page.getByRole('button', { name: '确认上线' }));
  await page.waitForSelector('#done-title', { timeout: 15000 });
  await sleep(3300);

  /* ───────── ⑥ 我的小店 ───────── */
  await caption('⑥ 我的小店：看店、提问、留货、集章');
  await click(page.getByRole('button', { name: /我的小店/ }));
  await page.waitForSelector('article');
  await scrollTo(0, 500);
  const cardBox = await page.locator('article').first().boundingBox();
  if (cardBox) await moveTo(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height * 0.45, 520);
  await sleep(2500);

  /* ───────── ⑦ 装修 ───────── */
  await caption('⑦ 装修：色板、字体、圆角、模块顺序，手机预览立刻跟着变');
  await click(page.locator('article', { hasText: '老周糖画' }).first().getByRole('button', { name: '装修' }));
  await page.waitForSelector('button[aria-label="玫瑰红"]');
  await sleep(1300);
  await click(page.getByRole('button', { name: '玫瑰红' }));
  await sleep(1300);
  await click(page.getByRole('button', { name: '手写', exact: true }));
  await sleep(1300);
  await click(page.getByRole('button', { name: '方正', exact: true }));
  await sleep(1200);
  await scrollTo(520);
  await sleep(1500);
  // 打开「留货预订」「熟客集章」两个模块并保存，后面顾客页要用
  for (const label of ['留货预订', '熟客集章']) {
    await click(page.locator('span', { hasText: new RegExp(`^${label}$`) }).locator('xpath=..').getByRole('button', { name: '显示' }));
    await sleep(500);
  }
  await click(page.getByRole('button', { name: '保存装修' }));
  await page.waitForSelector('text=装修已保存', { timeout: 8000 });
  await sleep(1500);
  await click(page.getByRole('button', { name: /切换深色/ }).first());
  await sleep(2700);
  await click(page.getByRole('button', { name: /切换浅色/ }).first());
  await sleep(900);

  /* ───────── ⑧ 顾客手机看店 ───────── */
  await caption('');
  await page.evaluate(
    (url) => window.__phone(url, '顾客扫码进店', ['营业状态与出摊时间', '在售商品，标清 AI 示意图', '问店铺智能体：只答摊主说过的', '留货预订 · 熟客集章']),
    BASE + '/s/laozhou-tanghua',
  );
  const fr = page.frameLocator('#__phone iframe');
  await fr.locator('h1').waitFor({ timeout: 15000 });
  await sleep(2700);
  await click(fr.getByRole('button', { name: '糖画多少钱一个？', exact: true }));
  for (let i = 0; i < 60; i++) {
    const bots = fr.locator('[data-block="ask"] .bubble-bot');
    if ((await bots.count()) > 0 && !(await bots.last().innerText()).includes('正在看摊主怎么说的')) break;
    await sleep(150);
  }
  await sleep(2500);
  await scrollInPhone('[data-block="booking"]');
  await click(fr.getByLabel('取货时间'));
  await type('周六下午3点', 75);
  await click(fr.getByLabel('联系方式', { exact: true }));
  await type('13800000000', 60);
  await click(fr.getByRole('button', { name: '留一份' }));
  await fr.getByText('已留货').first().waitFor({ timeout: 8000 });
  await sleep(1900);
  await scrollInPhone('[data-block="stamp"]');
  await sleep(2300);
  await page.evaluate(() => window.__phone(null));
  await sleep(500);

  /* ───────── ⑨ 市集 ───────── */
  await caption('⑨ 市集总览：按品类和营业状态筛选');
  await page.goto(BASE + '/market');
  await page.waitForSelector('a[href^="/s/"]');
  await sleep(2500);
  await click(page.getByRole('button', { name: '营业中' }));
  await sleep(1900);

  /* ───────── ⑩ 管理台 ───────── */
  await caption('⑩ 运营方管理台：经营统计、店铺管理、邀请摊主');
  await page.goto(BASE + '/admin');
  await page.waitForSelector('tbody tr');
  await sleep(2500);
  await scrollTo(430);
  await sleep(1500);
  await scrollTo(0, 600);

  /* ───────── 片尾 ───────── */
  await caption('');
  await page.evaluate(() =>
    window.__card({ title: '三句开店 · 前端重构版', sub: '说三句话，开好店，每项都对得上原话', foot: 'github.com/wangqianhui1314520-oss/sanju-kaidian' }),
  );
  await sleep(3600);

  const video = page.video();
  await ctx.close();
  rawVideo = await video.path();
  if (problems.length) console.log('页面报错：\n' + problems.join('\n'));
} catch (e) {
  console.error('录制中断：' + (e.stack || e));
  console.error('服务端输出：\n' + serverLog.slice(-1500));
  process.exitCode = 1;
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

if (rawVideo) {
  mkdirSync(dirname(OUT), { recursive: true });
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', rawVideo, '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', OUT], {
    stdio: 'inherit',
  });
  if (r.status !== 0) {
    console.error('ffmpeg 转码失败');
    process.exit(1);
  }
  try {
    rmSync(videoDir, { recursive: true, force: true });
  } catch {
    /* 留给系统清理 */
  }
  log('已输出：' + OUT);
}
