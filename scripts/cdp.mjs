// 极简 Chrome DevTools 协议客户端：无第三方依赖（Node 22+ 自带 WebSocket）。
// 用于自动走查页面、收集控制台报错和截图。
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BROWSERS = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];

export async function launch({ headless = true, extraArgs = [] } = {}) {
  const exe = BROWSERS.find((p) => p && existsSync(p));
  if (!exe) throw new Error('没有找到 Chrome 或 Edge');
  const dir = mkdtempSync(join(tmpdir(), 'santou-cdp-'));
  const args = [`--user-data-dir=${dir}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--hide-scrollbars', '--lang=zh-CN', '--force-color-profile=srgb', ...extraArgs, 'about:blank'];
  if (headless) args.unshift('--headless=new');
  const proc = spawn(exe, args, { stdio: 'ignore' });
  const portFile = join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i++) await sleep(100);
  await sleep(200);
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map(), listeners = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    } else if (msg.method) {
      listeners.forEach((fn) => fn(msg));
    }
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const browser = {
    send,
    async newPage({ width = 1440, height = 900, mobile = false, scale = 1 } = {}) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const page = makePage(send, listeners, sessionId, targetId);
      await page.send('Page.enable');
      await page.send('Runtime.enable');
      await page.send('Log.enable');
      await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
      if (mobile) {
        await page.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
        await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      }
      return page;
    },
    async close() {
      try { await send('Browser.close'); } catch { /* 已关闭 */ }
      ws.close();
      await sleep(400);
      try { proc.kill(); } catch { /* 忽略 */ }
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* 临时目录稍后由系统清理 */ }
    },
  };
  return browser;
}

function makePage(send, listeners, sessionId, targetId) {
  const errors = [];
  listeners.push((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') errors.push('异常: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push('日志: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  });
  const page = {
    errors, targetId,
    send: (m, p) => send(m, p, sessionId),
    async goto(url, wait = 600) {
      const loaded = new Promise((res) => {
        const fn = (msg) => { if (msg.sessionId === sessionId && msg.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(fn), 1); res(); } };
        listeners.push(fn);
      });
      await page.send('Page.navigate', { url });
      await Promise.race([loaded, sleep(15000)]);
      await sleep(wait);
    },
    async eval(expr) {
      const r = await page.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('页面脚本出错: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    },
    async waitFor(expr, timeout = 60000, every = 250) {
      const t = Date.now();
      while (Date.now() - t < timeout) {
        if (await page.eval(`!!(${expr})`)) return true;
        await sleep(every);
      }
      throw new Error('等待超时: ' + expr);
    },
    async click(selector) {
      await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('找不到 ${selector}'); el.scrollIntoView({block:'center'}); el.click(); })()`);
    },
    async type(selector, text) {
      await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    },
    async shot(file, { full = false, clip = null } = {}) {
      const params = { format: 'png', captureBeyondViewport: full };
      if (full) {
        const m = await page.send('Page.getLayoutMetrics');
        const w = Math.ceil(m.cssContentSize.width), h = Math.ceil(m.cssContentSize.height);
        params.clip = { x: 0, y: 0, width: w, height: h, scale: 1 };
      } else if (clip) {
        params.clip = { ...clip, scale: 1 };
      }
      const { data } = await page.send('Page.captureScreenshot', params);
      writeFileSync(file, Buffer.from(data, 'base64'));
    },
    async axTree() {
      const { nodes } = await page.send('Accessibility.getFullAXTree');
      return nodes;
    },
  };
  return page;
}

export { sleep };
